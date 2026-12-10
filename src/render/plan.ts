/**
 * Rendered-video export, the part with no I/O: from what a creator's own
 * file is (size, length, streams) and the overlay pack's manifest, decide the
 * exact ffmpeg run, or refuse with a reason. The picture is never rescaled,
 * the audio and captions are copied untouched, and only the small card is
 * drawn, inside each moment's own time range.
 */
export interface SourceProbe { width: number; height: number; durationSec: number; fps: number; audioStreams: number; subtitleStreams: number }
export interface ManifestFrame { file: string; x: number; y: number; width: number; height: number }
export interface ManifestMoment {
  id: string; version: number; label: string;
  video: { url: string };
  show: { startSec: number; endSec: number };
  qr: { modules: number; pixelsPerModule: number };
  frames: Record<string, ManifestFrame>;
}
export interface Manifest { moments: ManifestMoment[] }

export const RENDER = {
  /** Visually close to the source; the code is read back from this output before it counts. */
  crf: 18, preset: "medium",
  maxDurationSec: 3 * 3600,
  /** Below this a phone cannot read the code off a TV once the file is compressed again by a platform. */
  minModulePx: 3,
  maxAttempts: 3,
  /** Bump when the encode settings change, so an old output is not reused for a new recipe. */
  recipe: 1,
} as const;

const FRAME = { "16:9": { w: 1920, h: 1080 }, "9:16": { w: 1080, h: 1920 } } as const;
export type FrameName = keyof typeof FRAME;

export interface PlannedOverlay { momentId: string; url: string; file: string; startSec: number; endSec: number; modulePx: number }
export interface RenderPlan {
  frame: FrameName;
  /** One scale for every overlay: the frame design fitted inside the source, anchored bottom-right. */
  scale: number; width: number; height: number; x: number; y: number;
  overlays: PlannedOverlay[];
  /** Times to read the output at: each code just inside both edges and mid-range, and no code between ranges. */
  checks: { atSec: number; expect: string | null }[];
}

export function planRender(src: SourceProbe, manifest: Manifest): { plan: RenderPlan } | { problems: string[] } {
  const problems: string[] = [];
  if (!(src.width > 0 && src.height > 0)) problems.push("The file has no video picture.");
  if (!(src.durationSec > 0)) problems.push("The file's length could not be read.");
  if (src.durationSec > RENDER.maxDurationSec) problems.push("The file is longer than 3 hours.");
  const moments = [...(manifest.moments ?? [])].sort((a, b) => a.show.startSec - b.show.startSec);
  if (!moments.length) problems.push("The manifest has no moments.");
  if (problems.length) return { problems };

  const frame: FrameName = src.width >= src.height ? "16:9" : "9:16";
  const design = FRAME[frame];
  const scale = Math.min(src.width / design.w, src.height / design.h);
  // Even numbers: H.264 4:2:0 cannot place half a chroma sample.
  const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
  const width = even(design.w * scale), height = even(design.h * scale);

  const overlays: PlannedOverlay[] = [];
  moments.forEach((m, i) => {
    const f = m.frames?.[frame];
    const { startSec, endSec } = m.show ?? {};
    const name = m.label || m.id;
    if (!f?.file) { problems.push(`"${name}" has no ${frame} overlay in the pack.`); return; }
    if (!(startSec >= 0 && endSec > startSec)) { problems.push(`"${name}" has no valid time range.`); return; }
    if (endSec > src.durationSec + 0.001) problems.push(`"${name}" runs to ${endSec} s, past the end of the file (${src.durationSec.toFixed(1)} s).`);
    const prev = moments[i - 1];
    if (prev && startSec < prev.show.endSec) problems.push(`"${name}" overlaps "${prev.label || prev.id}": one code on screen at a time.`);
    const modulePx = m.qr.pixelsPerModule * scale;
    if (modulePx < RENDER.minModulePx) problems.push(`"${name}": the code would be ${modulePx.toFixed(1)} px per square at ${src.width}×${src.height}, too small to scan. Use a source at least ${Math.ceil((design.w * RENDER.minModulePx) / m.qr.pixelsPerModule)} px ${frame === "16:9" ? "wide" : "on its short side"}.`);
    overlays.push({ momentId: m.id, url: m.video.url, file: f.file, startSec, endSec, modulePx });
  });
  if (problems.length) return { problems };

  const inset = (o: PlannedOverlay) => Math.min(0.2, (o.endSec - o.startSec) / 4);
  const checks: RenderPlan["checks"] = [];
  overlays.forEach((o, i) => {
    for (const t of [o.startSec + inset(o), (o.startSec + o.endSec) / 2, o.endSec - inset(o)]) checks.push({ atSec: t, expect: o.url });
    const before = i === 0 ? 0 : overlays[i - 1]!.endSec;
    if (o.startSec - before >= 1) checks.push({ atSec: (before + o.startSec) / 2, expect: null });
  });
  const last = overlays[overlays.length - 1]!;
  if (src.durationSec - last.endSec >= 1) checks.push({ atSec: (last.endSec + src.durationSec) / 2, expect: null });

  return { plan: { frame, scale, width, height, x: src.width - width, y: src.height - height, overlays, checks } };
}

/** The whole ffmpeg argument list. Inputs: 0 is the source, 1..n are the overlay PNGs. */
export function ffmpegArgs(src: SourceProbe, plan: RenderPlan, paths: { source: string; overlayDir: string; out: string }): string[] {
  const n = plan.overlays.length;
  const join = (dir: string, f: string) => `${dir.replace(/\/$/, "")}/${f}`;
  const chain = plan.overlays.map((o, i) =>
    `[${i + 1}:v]scale=${plan.width}:${plan.height}:flags=lanczos[o${i}];[${i === 0 ? "0:v" : `v${i}`}][o${i}]overlay=${plan.x}:${plan.y}:enable='between(t,${o.startSec},${o.endSec})'[v${i + 1}]`).join(";");
  return [
    "-y", "-loglevel", "error", "-nostdin",
    "-i", paths.source,
    ...plan.overlays.flatMap((o) => ["-i", join(paths.overlayDir, o.file)]),
    "-filter_complex", chain,
    "-map", `[v${n}]`,
    // Sound and captions are copied bit for bit, so sync cannot drift.
    ...(src.audioStreams ? ["-map", "0:a", "-c:a", "copy"] : []),
    ...(src.subtitleStreams ? ["-map", "0:s", "-c:s", "copy"] : []),
    "-map_metadata", "0", "-map_chapters", "0",
    "-c:v", "libx264", "-preset", RENDER.preset, "-crf", String(RENDER.crf), "-pix_fmt", "yuv420p",
    "-fps_mode", "passthrough", "-movflags", "+faststart", "-f", "mp4", paths.out,
  ];
}

/** The same source, the same moments and the same recipe are one job, however often it is asked for. */
export function jobInput(sourceSha256: string, plan: RenderPlan, overlaySha256: string[]): string {
  return JSON.stringify({ r: RENDER.recipe, crf: RENDER.crf, preset: RENDER.preset, s: sourceSha256, f: plan.frame, w: plan.width, h: plan.height, x: plan.x, y: plan.y,
    o: plan.overlays.map((o, i) => [o.momentId, o.url, o.startSec, o.endSec, overlaySha256[i]]) });
}

export type JobStatus = "running" | "done" | "failed" | "cancelled";
export interface JobState { key: string; status: JobStatus; attempts: number; output?: string; outputSha256?: string; error?: string; checks?: number; updatedAt: string }

/** What a request does given what is already on record. A finished job is never run twice; a failed one gets a bounded number of tries. */
export function nextStep(prior: JobState | null, outputStillThere: boolean): "reuse" | "run" | "give_up" {
  if (prior?.status === "done" && outputStillThere) return "reuse";
  if (prior?.status === "failed" && prior.attempts >= RENDER.maxAttempts) return "give_up";
  return "run";
}
