/**
 * Export the video pack for a moment fixture (local tool, Node + ffmpeg):
 *   bun scripts/export-moment-pack.ts dumplings <scan base url> [outDir]
 * Writes the card, transparent full-frame overlays (16:9 and 9:16), a timing
 * manifest, the description text and, when ffmpeg is present, a short sample
 * MP4. Every image is decoded; the MP4 is decoded from its own compressed
 * frames, inside the time range and outside it.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Resvg } from "@resvg/resvg-js";
import { PNG } from "pngjs";
import { FRAME_SIZE, descriptionText, overlayCard, overlayFrame, type Frame } from "../src/overlay/card";
import { decodePixels } from "../src/qr/verify";

const [name = "", base = "", out = "exports/moment-pack"] = process.argv.slice(2);
if (name !== "dumplings" || !/^https:\/\//.test(base)) { console.error("usage: bun scripts/export-moment-pack.ts dumplings <https scan base url> [outDir]"); process.exit(2); }
const { DUMPLING_MOMENT: moment, DUMPLING_ENTRIES: entries } = await import("../fixtures/dumplings");
const code = (kind: "video" | "description") => Object.entries(entries).find(([, e]) => e.entry === kind)![0];
const videoUrl = `${base.replace(/\/$/, "")}/${code("video")}`, linkUrl = `${base.replace(/\/$/, "")}/${code("description")}`;
const spec = { url: videoUrl, label: moment.subject.canonical, hint: "Scan to find it near you" };
mkdirSync(out, { recursive: true });

const render = (svg: string) => new Resvg(svg, { font: { loadSystemFonts: true } }).render();
const decodePngFile = (path: string, bg?: [number, number, number]) => {
  const img = PNG.sync.read(readFileSync(path));
  const data = new Uint8Array(img.data);
  if (bg) for (let i = 0; i < data.length; i += 4) { const a = data[i + 3]! / 255; for (let c = 0; c < 3; c++) data[i + c] = data[i + c]! * a + bg[c]! * (1 - a); data[i + 3] = 255; }
  return decodePixels({ data, width: img.width, height: img.height });
};
const must = (what: string, got: string | null) => { if (got !== videoUrl) throw new Error(`${what} does not decode (got ${JSON.stringify(got)})`); console.log(`decodes: ${what}`); };

const card = overlayCard(spec);
writeFileSync(join(out, "card.svg"), `<svg xmlns="http://www.w3.org/2000/svg" width="${card.width}" height="${card.height}" viewBox="0 0 ${card.width} ${card.height}">${card.svg}</svg>`);
writeFileSync(join(out, "card.png"), render(readFileSync(join(out, "card.svg"), "utf8")).asPng());
must("card.png", decodePngFile(join(out, "card.png")));

const frames: Record<string, { file: string; x: number; y: number; width: number; height: number }> = {};
for (const frame of ["16:9", "9:16"] as Frame[]) {
  const f = overlayFrame(spec, frame);
  const file = `overlay-${frame.replace(":", "x")}.png`;
  writeFileSync(join(out, file), render(f.svg).asPng());
  // Transparent overlay over white, and over a dark and a mid-grey picture.
  for (const bg of [[255, 255, 255], [12, 12, 12], [120, 110, 100]] as [number, number, number][]) must(`${file} over rgb(${bg})`, decodePngFile(join(out, file), bg));
  frames[frame] = { file, x: f.at.x, y: f.at.y, width: f.card.width, height: f.card.height };
}

const manifest = {
  moment: { id: moment.id, version: moment.version, label: moment.label },
  video: { url: videoUrl, entry: "video" }, description: { url: linkUrl, entry: "description" },
  show: { startSec: moment.timeRange.startSec, endSec: moment.timeRange.endSec },
  qr: { modules: card.qr.modules, pixelsPerModule: card.qr.size / (card.qr.modules + 8), quietZoneModules: 4, colours: "black on white" },
  frames,
  note: "Place the overlay for the frame size on the timeline from startSec to endSec. Overlays are full-frame and transparent; do not scale them.",
};
writeFileSync(join(out, "manifest.json"), JSON.stringify(manifest, null, 2));
writeFileSync(join(out, "description.txt"), descriptionText([{ label: moment.label, startSec: moment.timeRange.startSec, url: linkUrl }]) + "\n");
console.log(`wrote ${out}/manifest.json and description.txt`);

// A short sample clip: a moving test picture with a tone, the overlay shown from 4 s to 10 s of 14 s.
if (spawnSync("ffmpeg", ["-version"]).status !== 0) { console.log("ffmpeg not found: skipped the sample MP4"); process.exit(0); }
for (const frame of ["16:9", "9:16"] as Frame[]) {
  const { w, h } = FRAME_SIZE[frame];
  const mp4 = join(out, `sample-${frame.replace(":", "x")}.mp4`);
  execFileSync("ffmpeg", ["-y", "-loglevel", "error",
    "-f", "lavfi", "-i", `testsrc2=size=${w}x${h}:rate=30:duration=14`,
    "-f", "lavfi", "-i", "sine=frequency=440:duration=14",
    "-loop", "1", "-i", join(out, frames[frame]!.file),
    "-filter_complex", "[0:v][2:v]overlay=0:0:enable='between(t,4,10)':shortest=1[v]",
    "-map", "[v]", "-map", "1:a", "-c:v", "libx264", "-preset", "veryfast", "-crf", "30", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "96k", "-t", "14", "-movflags", "+faststart", mp4]);
  const grab = (t: number) => { const png = join(out, `.frame-${t}.png`); execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-ss", String(t), "-i", mp4, "-frames:v", "1", png]); return decodePngFile(png); };
  must(`${mp4} at 7 s (compressed frame, inside the range)`, grab(7));
  for (const t of [2, 12]) if (grab(t) !== null) throw new Error(`${mp4}: a code is visible at ${t} s, outside the range`);
  console.log(`no code at 2 s and 12 s: ${mp4}`);
}
