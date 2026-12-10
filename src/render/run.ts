/**
 * Rendered-video export, the part that touches files (Node + ffmpeg; local
 * tool, never in a Worker). One job per source + moments + recipe: reused
 * when done, retried a bounded number of times, cancellable, and counted as
 * done only after the code is read back out of the compressed file itself.
 */
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { PNG } from "pngjs";
import { decodePixels } from "../qr/verify";
import { RENDER, ffmpegArgs, jobInput, nextStep, planRender, type JobState, type Manifest, type RenderPlan, type SourceProbe } from "./plan";

export const hasFfmpeg = () => spawnSync("ffmpeg", ["-version"]).status === 0 && spawnSync("ffprobe", ["-version"]).status === 0;

const sha256File = (path: string) => new Promise<string>((ok, bad) => {
  const h = createHash("sha256");
  createReadStream(path).on("data", (d) => h.update(d)).on("end", () => ok(h.digest("hex"))).on("error", bad);
});

export function probe(path: string): SourceProbe {
  const r = spawnSync("ffprobe", ["-v", "error", "-print_format", "json", "-show_streams", "-show_format", path], { encoding: "utf8" });
  if (r.status !== 0) throw new Error("This file could not be read as a video.");
  const j = JSON.parse(r.stdout) as { streams: { codec_type: string; width?: number; height?: number; avg_frame_rate?: string; disposition?: { attached_pic?: number } }[]; format: { duration?: string } };
  const v = j.streams.find((s) => s.codec_type === "video" && !s.disposition?.attached_pic);
  const [a, b] = (v?.avg_frame_rate ?? "0/1").split("/").map(Number);
  return {
    width: v?.width ?? 0, height: v?.height ?? 0, durationSec: Number(j.format.duration ?? 0), fps: b ? a! / b : 0,
    audioStreams: j.streams.filter((s) => s.codec_type === "audio").length,
    subtitleStreams: j.streams.filter((s) => s.codec_type === "subtitle").length,
  };
}

/** One frame of a video file, decoded as a QR code (or null when no code is on screen). */
export function readCodeAt(video: string, atSec: number, scratch: string): string | null {
  const png = join(scratch, `.frame-${process.pid}.png`);
  const r = spawnSync("ffmpeg", ["-y", "-loglevel", "error", "-nostdin", "-ss", atSec.toFixed(3), "-i", video, "-frames:v", "1", png]);
  if (r.status !== 0 || !existsSync(png)) return null;
  try {
    const img = PNG.sync.read(readFileSync(png));
    // A busy picture can make the reader report a "code" with nothing in it. That is not a code on screen.
    return decodePixels({ data: new Uint8Array(img.data), width: img.width, height: img.height }) || null;
  } finally { rmSync(png, { force: true }); }
}

/** The finished file against the source and the plan. Returns what is wrong; empty means it may be handed over. */
export function verifyOutput(source: SourceProbe, plan: RenderPlan, output: string, scratch: string): string[] {
  const wrong: string[] = [];
  const out = probe(output);
  if (out.width !== source.width || out.height !== source.height) wrong.push(`picture is ${out.width}×${out.height}, source is ${source.width}×${source.height}`);
  if (Math.abs(out.durationSec - source.durationSec) > Math.max(0.1, 2 / (source.fps || 25))) wrong.push(`length is ${out.durationSec.toFixed(2)} s, source is ${source.durationSec.toFixed(2)} s`);
  if (out.audioStreams !== source.audioStreams) wrong.push(`audio tracks: ${out.audioStreams}, source has ${source.audioStreams}`);
  if (out.subtitleStreams !== source.subtitleStreams) wrong.push(`caption tracks: ${out.subtitleStreams}, source has ${source.subtitleStreams}`);
  if (source.fps && Math.abs(out.fps - source.fps) > 0.01) wrong.push(`frame rate is ${out.fps.toFixed(3)}, source is ${source.fps.toFixed(3)}`);
  for (const c of plan.checks) {
    const got = readCodeAt(output, c.atSec, scratch);
    if (got !== c.expect) wrong.push(c.expect ? `at ${c.atSec.toFixed(1)} s the code does not read as ${c.expect} (read ${JSON.stringify(got)})` : `at ${c.atSec.toFixed(1)} s a code is on screen outside every moment (read ${JSON.stringify(got)})`);
  }
  return wrong;
}

export interface RenderRequest { source: string; manifestPath: string; outDir: string; signal?: AbortSignal; log?: (line: string) => void }
export type RenderResult =
  | { status: "done"; reused: boolean; output: string; key: string; attempts: number; checks: number }
  | { status: "refused"; problems: string[] }
  | { status: "failed"; key: string; attempts: number; error: string }
  | { status: "cancelled"; key: string };

function encode(args: string[], signal?: AbortSignal): Promise<{ ok: boolean; cancelled: boolean; error: string }> {
  return new Promise((done) => {
    if (signal?.aborted) return done({ ok: false, cancelled: true, error: "" });
    const child = spawn("ffmpeg", args, { stdio: ["ignore", "ignore", "pipe"] });
    let err = "", cancelled = false;
    const stop = () => { cancelled = true; child.kill("SIGTERM"); };
    signal?.addEventListener("abort", stop, { once: true });
    child.stderr.on("data", (d) => { err = (err + String(d)).slice(-2000); });
    child.on("error", (e) => { signal?.removeEventListener("abort", stop); done({ ok: false, cancelled, error: String(e) }); });
    child.on("close", (code) => { signal?.removeEventListener("abort", stop); done({ ok: code === 0 && !cancelled, cancelled, error: err.trim() }); });
  });
}

export async function renderClip(req: RenderRequest): Promise<RenderResult> {
  const log = req.log ?? (() => {});
  const manifest = JSON.parse(readFileSync(req.manifestPath, "utf8")) as Manifest;
  const overlayDir = dirname(req.manifestPath);
  const source = probe(req.source);
  const planned = planRender(source, manifest);
  if ("problems" in planned) return { status: "refused", problems: planned.problems };
  const { plan } = planned;
  const missing = plan.overlays.filter((o) => !/^[\w.-]+\.png$/.test(o.file) || !existsSync(join(overlayDir, o.file)));
  if (missing.length) return { status: "refused", problems: missing.map((o) => `Overlay file ${o.file} is not next to the manifest.`) };

  const overlayHashes = await Promise.all(plan.overlays.map((o) => sha256File(join(overlayDir, o.file))));
  const key = createHash("sha256").update(jobInput(await sha256File(req.source), plan, overlayHashes)).digest("hex").slice(0, 20);
  const jobs = join(req.outDir, ".jobs");
  mkdirSync(jobs, { recursive: true });
  const statePath = join(jobs, `${key}.json`), partial = join(jobs, `${key}.partial.mp4`), output = join(req.outDir, `with-codes-${key}.mp4`);
  const read = (): JobState | null => { try { return JSON.parse(readFileSync(statePath, "utf8")) as JobState; } catch { return null; } };
  const write = (s: Omit<JobState, "key" | "updatedAt">) => writeFileSync(statePath, JSON.stringify({ key, ...s, updatedAt: new Date().toISOString() }, null, 2));

  let prior = read();
  const step = nextStep(prior, existsSync(output));
  if (step === "reuse") { log(`already rendered: ${output}`); return { status: "done", reused: true, output, key, attempts: prior!.attempts, checks: prior!.checks ?? 0 }; }
  if (step === "give_up") return { status: "failed", key, attempts: prior!.attempts, error: `${prior!.error ?? "failed"} (tried ${prior!.attempts} times; delete ${statePath} to try again)` };

  // A cancelled or interrupted job starts its count again; a failed one carries its attempts forward.
  let attempts = prior?.status === "failed" ? prior.attempts : 0;
  let error = "";
  while (attempts < RENDER.maxAttempts) {
    attempts++;
    write({ status: "running", attempts });
    log(`rendering (try ${attempts} of ${RENDER.maxAttempts}): ${plan.overlays.length} moment${plan.overlays.length === 1 ? "" : "s"} on ${source.width}×${source.height}, ${source.durationSec.toFixed(1)} s`);
    rmSync(partial, { force: true });
    const enc = await encode(ffmpegArgs(source, plan, { source: req.source, overlayDir, out: partial }), req.signal);
    if (enc.cancelled) { rmSync(partial, { force: true }); write({ status: "cancelled", attempts }); return { status: "cancelled", key }; }
    if (enc.ok) {
      const wrong = verifyOutput(source, plan, partial, jobs);
      if (!wrong.length) {
        renameSync(partial, output);
        write({ status: "done", attempts, output, outputSha256: await sha256File(output), checks: plan.checks.length });
        return { status: "done", reused: false, output, key, attempts, checks: plan.checks.length };
      }
      error = `the rendered file failed its checks: ${wrong.join("; ")}`;
    } else error = enc.error || "ffmpeg stopped";
    rmSync(partial, { force: true });
    write({ status: "failed", attempts, error });
    log(`try ${attempts} failed: ${error}`);
    prior = read();
  }
  return { status: "failed", key, attempts, error };
}
