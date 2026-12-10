import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Resvg } from "@resvg/resvg-js";
import { describe, expect, it } from "vitest";
import { overlayCard, overlayFrame } from "../overlay/card";
import { RENDER, ffmpegArgs, jobInput, nextStep, planRender, type Manifest, type SourceProbe } from "./plan";
import { hasFfmpeg, probe, readCodeAt, renderClip } from "./run";

const A = "https://scan.example/XLBtv1", B = "https://scan.example/DIYtv1";
const moment = (id: string, url: string, startSec: number, endSec: number): Manifest["moments"][number] => {
  const card = overlayCard({ url, label: id });
  return { id, version: 1, label: id, video: { url }, show: { startSec, endSec }, qr: { modules: card.qr.modules, pixelsPerModule: card.qr.size / (card.qr.modules + 8) },
    frames: { "16:9": { file: `${id}-16x9.png`, x: 0, y: 0, width: 1, height: 1 }, "9:16": { file: `${id}-9x16.png`, x: 0, y: 0, width: 1, height: 1 } } };
};
const HD: SourceProbe = { width: 1920, height: 1080, durationSec: 60, fps: 30, audioStreams: 1, subtitleStreams: 0 };
const two: Manifest = { moments: [moment("b", B, 30, 40), moment("a", A, 5, 15)] };

describe("render plan", () => {
  it("keeps the picture size, orders moments by time and checks inside and between ranges", () => {
    const r = planRender(HD, two);
    if (!("plan" in r)) throw new Error(r.problems.join());
    expect(r.plan).toMatchObject({ frame: "16:9", scale: 1, width: 1920, height: 1080, x: 0, y: 0 });
    expect(r.plan.overlays.map((o) => o.momentId)).toEqual(["a", "b"]);
    expect(r.plan.checks.filter((c) => c.expect === A).map((c) => c.atSec)).toEqual([5.2, 10, 14.8]);
    expect(r.plan.checks.filter((c) => c.expect === null).map((c) => c.atSec)).toEqual([2.5, 22.5, 50]);
  });

  it("picks the vertical design for a vertical file and anchors bottom-right when the shape is not exact", () => {
    const v = planRender({ ...HD, width: 1080, height: 1920 }, two);
    expect("plan" in v && v.plan.frame).toBe("9:16");
    const odd = planRender({ ...HD, width: 1920, height: 1200 }, two);
    if (!("plan" in odd)) throw new Error("refused");
    expect(odd.plan).toMatchObject({ width: 1920, height: 1080, x: 0, y: 120 });
  });

  it("refuses overlaps, ranges past the end and sources too small to scan, in plain words", () => {
    const overlap = planRender(HD, { moments: [moment("a", A, 5, 15), moment("b", B, 10, 20)] });
    expect("problems" in overlap && overlap.problems.join()).toContain("one code on screen at a time");
    const late = planRender({ ...HD, durationSec: 35 }, two);
    expect("problems" in late && late.problems.join()).toContain("past the end of the file");
    const tiny = planRender({ ...HD, width: 320, height: 180 }, two);
    expect("problems" in tiny && tiny.problems.join()).toContain("too small to scan");
    expect("problems" in planRender(HD, { moments: [] })).toBe(true);
  });

  it("copies sound and captions and never rescales the source picture", () => {
    const r = planRender({ ...HD, subtitleStreams: 1 }, two);
    if (!("plan" in r)) throw new Error("refused");
    const args = ffmpegArgs({ ...HD, subtitleStreams: 1 }, r.plan, { source: "in.mp4", overlayDir: "pack", out: "out.mp4" });
    const s = args.join(" ");
    expect(s).toContain("-map 0:a -c:a copy");
    expect(s).toContain("-map 0:s -c:s copy");
    expect(s).toContain("enable='between(t,5,15)'");
    expect(s).not.toMatch(/\[0:v\]scale/);
    const silent = ffmpegArgs({ ...HD, audioStreams: 0 }, r.plan, { source: "in.mp4", overlayDir: "pack", out: "out.mp4" }).join(" ");
    expect(silent).not.toContain("0:a");
  });

  it("the same request is the same job; a changed range, file or overlay is a new one", () => {
    const p = (m: Manifest) => { const r = planRender(HD, m); if (!("plan" in r)) throw new Error("refused"); return r.plan; };
    const base = jobInput("s1", p(two), ["o1", "o2"]);
    expect(jobInput("s1", p({ moments: [...two.moments].reverse() }), ["o1", "o2"])).toBe(base);
    expect(jobInput("s2", p(two), ["o1", "o2"])).not.toBe(base);
    expect(jobInput("s1", p(two), ["o1", "o3"])).not.toBe(base);
    expect(jobInput("s1", p({ moments: [moment("b", B, 30, 41), moment("a", A, 5, 15)] }), ["o1", "o2"])).not.toBe(base);
  });

  it("a finished job is reused, a failed one is retried only up to the limit", () => {
    const s = (status: any, attempts: number) => ({ key: "k", status, attempts, updatedAt: "" });
    expect(nextStep(null, false)).toBe("run");
    expect(nextStep(s("done", 1), true)).toBe("reuse");
    expect(nextStep(s("done", 1), false)).toBe("run");
    expect(nextStep(s("failed", RENDER.maxAttempts - 1), false)).toBe("run");
    expect(nextStep(s("failed", RENDER.maxAttempts), false)).toBe("give_up");
    expect(nextStep(s("cancelled", 1), false)).toBe("run");
    expect(nextStep(s("running", 1), false)).toBe("run");
  });
});

describe.skipIf(!hasFfmpeg())("rendered export on a real file", () => {
  const dir = mkdtempSync(join(tmpdir(), "smqr-render-"));
  const pack = join(dir, "pack"), out = join(dir, "out");
  execFileSync("mkdir", ["-p", pack, out]);
  const png = (svg: string) => new Resvg(svg, { font: { loadSystemFonts: true } }).render().asPng();
  const m = { moments: [moment("a", A, 2, 5), moment("b", B, 7, 10)] } satisfies Manifest;
  for (const [mo, url] of [[m.moments[0]!, A], [m.moments[1]!, B]] as const) {
    writeFileSync(join(pack, mo.frames["16:9"]!.file), png(overlayFrame({ url, label: mo.id }, "16:9").svg));
    writeFileSync(join(pack, mo.frames["9:16"]!.file), png(overlayFrame({ url, label: mo.id }, "9:16").svg));
  }
  writeFileSync(join(pack, "manifest.json"), JSON.stringify(m));
  const make = (name: string, size: string, seconds = 12) => {
    const f = join(dir, name);
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "lavfi", "-i", `testsrc2=size=${size}:rate=30:duration=${seconds}`, "-f", "lavfi", "-i", `sine=frequency=440:duration=${seconds}`,
      "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", f]);
    return f;
  };
  const audioMd5 = (f: string) => execFileSync("ffmpeg", ["-loglevel", "error", "-i", f, "-map", "0:a", "-c", "copy", "-f", "md5", "-"], { encoding: "utf8" }).trim();

  it("renders 720p, reads each code from the compressed file in its range, keeps size, length and sound, and reuses the job", async () => {
    const src = make("wide.mp4", "1280x720");
    const r = await renderClip({ source: src, manifestPath: join(pack, "manifest.json"), outDir: out });
    if (r.status !== "done") throw new Error(JSON.stringify(r));
    expect(r.reused).toBe(false);
    expect(r.checks).toBe(9);
    const a = probe(src), b = probe(r.output);
    expect([b.width, b.height, b.audioStreams]).toEqual([1280, 720, 1]);
    expect(Math.abs(b.durationSec - a.durationSec)).toBeLessThan(0.1);
    expect(audioMd5(r.output)).toBe(audioMd5(src));
    expect(readCodeAt(r.output, 3.5, dir)).toBe(A);
    expect(readCodeAt(r.output, 8.5, dir)).toBe(B);
    expect(readCodeAt(r.output, 6, dir)).toBeNull();
    const again = await renderClip({ source: src, manifestPath: join(pack, "manifest.json"), outDir: out });
    expect(again).toMatchObject({ status: "done", reused: true, output: r.output });
  }, 120_000);

  it("renders a vertical file with the vertical design", async () => {
    const src = make("tall.mp4", "720x1280");
    const r = await renderClip({ source: src, manifestPath: join(pack, "manifest.json"), outDir: out });
    if (r.status !== "done") throw new Error(JSON.stringify(r));
    expect([probe(r.output).width, probe(r.output).height]).toEqual([720, 1280]);
    expect(readCodeAt(r.output, 3.5, dir)).toBe(A);
  }, 120_000);

  it("a cancelled job leaves no file behind and can be run again", async () => {
    const src = make("long.mp4", "1920x1080", 14);
    const o = join(dir, "out-cancel");
    const stop = new AbortController();
    setTimeout(() => stop.abort(), 150);
    const r = await renderClip({ source: src, manifestPath: join(pack, "manifest.json"), outDir: o, signal: stop.signal });
    expect(r.status).toBe("cancelled");
    expect(readdirSync(o).filter((f) => f.endsWith(".mp4"))).toEqual([]);
    expect(readdirSync(join(o, ".jobs")).filter((f) => f.endsWith(".mp4"))).toEqual([]);
    const state = JSON.parse(readFileSync(join(o, ".jobs", readdirSync(join(o, ".jobs"))[0]!), "utf8"));
    expect(state.status).toBe("cancelled");
  }, 120_000);

  it("a failing encode stops after three tries and says so", async () => {
    const src = make("short.mp4", "1280x720");
    const bad = join(dir, "pack-bad");
    execFileSync("mkdir", ["-p", bad]);
    writeFileSync(join(bad, "manifest.json"), JSON.stringify(m));
    for (const mo of m.moments) for (const f of Object.values(mo.frames)) writeFileSync(join(bad, f.file), "not a png");
    const o = join(dir, "out-bad");
    const r = await renderClip({ source: src, manifestPath: join(bad, "manifest.json"), outDir: o });
    expect(r).toMatchObject({ status: "failed", attempts: 3 });
    const again = await renderClip({ source: src, manifestPath: join(bad, "manifest.json"), outDir: o });
    expect(again.status).toBe("failed");
    expect(again.status === "failed" && again.error).toContain("tried 3 times");
    expect(existsSync(o) && readdirSync(o).filter((f) => f.endsWith(".mp4"))).toEqual([]);
  }, 120_000);
});
