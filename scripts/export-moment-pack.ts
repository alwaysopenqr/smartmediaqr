/**
 * Export the video pack for one or more moment fixtures (local tool, Node + ffmpeg):
 *   bun scripts/export-moment-pack.ts <scan base url> <outDir> <fixture[@start-end]>...
 *   bun scripts/export-moment-pack.ts https://scan.example out dumplings@2-7 diy@9-14
 * Writes, per moment, the card and transparent full-frame overlays (16:9 and
 * 9:16); then one timing manifest, the description text and, when ffmpeg is
 * present, a sample MP4 per frame size with each overlay shown in its own
 * range. `@start-end` sets the range inside the sample clip (seconds); the
 * manifest always carries the moment's real time range. Every image is
 * decoded. The MP4 is decoded from its own compressed frames: each code
 * inside its range, and no code between ranges.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Resvg } from "@resvg/resvg-js";
import { PNG } from "pngjs";
import { FIXTURES } from "../fixtures";
import { FRAME_SIZE, descriptionText, overlayCard, overlayFrame, type Frame } from "../src/overlay/card";
import { decodePixels } from "../src/qr/verify";

const [base = "", out = "", ...picks] = process.argv.slice(2);
const chosen = picks.map((p) => { const [name, range] = p.split("@"); const [a, b] = (range ?? "").split("-").map(Number); return { name: name!, clip: range ? { start: a!, end: b! } : null }; });
if (!/^https:\/\//.test(base) || !out || !chosen.length || chosen.some((c) => !FIXTURES[c.name] || (c.clip && !(c.clip.end > c.clip.start)))) {
  console.error(`usage: bun scripts/export-moment-pack.ts <https scan base url> <outDir> <${Object.keys(FIXTURES).join("|")}[@start-end]>...`); process.exit(2);
}
const FRAMES: Frame[] = ["16:9", "9:16"];
mkdirSync(out, { recursive: true });
const render = (svg: string) => new Resvg(svg, { font: { loadSystemFonts: true } }).render();
const decodePngFile = (path: string, bg?: [number, number, number]) => {
  const img = PNG.sync.read(readFileSync(path));
  const data = new Uint8Array(img.data);
  if (bg) for (let i = 0; i < data.length; i += 4) { const a = data[i + 3]! / 255; for (let c = 0; c < 3; c++) data[i + c] = data[i + c]! * a + bg[c]! * (1 - a); data[i + 3] = 255; }
  return decodePixels({ data, width: img.width, height: img.height });
};
const must = (what: string, got: string | null, want: string) => { if (got !== want) throw new Error(`${what} does not decode to ${want} (got ${JSON.stringify(got)})`); console.log(`decodes: ${what}`); };

let cursor = 2;
const items = chosen.map(({ name, clip }) => {
  const { moment, entries, cardHint } = FIXTURES[name]!;
  const code = (kind: "video" | "description") => Object.entries(entries).find(([, e]) => e.entry === kind)![0];
  const videoUrl = `${base.replace(/\/$/, "")}/${code("video")}`, linkUrl = `${base.replace(/\/$/, "")}/${code("description")}`;
  const spec = { url: videoUrl, label: moment.subject.canonical, hint: cardHint };
  const card = overlayCard(spec);
  const cardSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${card.width}" height="${card.height}" viewBox="0 0 ${card.width} ${card.height}">${card.svg}</svg>`;
  writeFileSync(join(out, `${name}-card.svg`), cardSvg);
  writeFileSync(join(out, `${name}-card.png`), render(cardSvg).asPng());
  must(`${name}-card.png`, decodePngFile(join(out, `${name}-card.png`)), videoUrl);
  const frames: Record<string, { file: string; x: number; y: number; width: number; height: number }> = {};
  for (const frame of FRAMES) {
    const f = overlayFrame(spec, frame);
    const file = `${name}-overlay-${frame.replace(":", "x")}.png`;
    writeFileSync(join(out, file), render(f.svg).asPng());
    // A transparent overlay has to read over white, dark and mid-grey pictures.
    for (const bg of [[255, 255, 255], [12, 12, 12], [120, 110, 100]] as [number, number, number][]) must(`${file} over rgb(${bg})`, decodePngFile(join(out, file), bg), videoUrl);
    frames[frame] = { file, x: f.at.x, y: f.at.y, width: f.card.width, height: f.card.height };
  }
  const sample = clip ?? { start: cursor, end: cursor + 5 };
  cursor = sample.end + 2;
  return { name, moment, videoUrl, linkUrl, card, frames, sample };
});
items.sort((a, b) => a.sample.start - b.sample.start);
for (let i = 1; i < items.length; i++) if (items[i]!.sample.start < items[i - 1]!.sample.end) throw new Error("sample ranges overlap: one code on screen at a time");

writeFileSync(join(out, "manifest.json"), JSON.stringify({
  note: "Place each overlay for the frame size on the timeline from show.startSec to show.endSec. Overlays are full-frame and transparent; do not scale them.",
  moments: items.map((i) => ({
    id: i.moment.id, version: i.moment.version, label: i.moment.label,
    video: { url: i.videoUrl, entry: "video" }, description: { url: i.linkUrl, entry: "description" },
    show: { startSec: i.moment.timeRange.startSec, endSec: i.moment.timeRange.endSec },
    qr: { modules: i.card.qr.modules, pixelsPerModule: i.card.qr.size / (i.card.qr.modules + 8), quietZoneModules: 4, colours: "black on white" },
    frames: i.frames,
  })),
}, null, 2));
writeFileSync(join(out, "description.txt"), descriptionText(items.map((i) => ({ label: i.moment.label, startSec: i.moment.timeRange.startSec, url: i.linkUrl }))) + "\n");
console.log(`wrote ${out}/manifest.json and description.txt`);

if (spawnSync("ffmpeg", ["-version"]).status !== 0) { console.log("ffmpeg not found: skipped the sample MP4"); process.exit(0); }
const length = items[items.length - 1]!.sample.end + 3;
for (const frame of FRAMES) {
  const { w, h } = FRAME_SIZE[frame];
  const mp4 = join(out, `sample-${frame.replace(":", "x")}.mp4`);
  const inputs = items.flatMap((i) => ["-loop", "1", "-i", join(out, i.frames[frame]!.file)]);
  const chain = items.map((i, n) => `[${n === 0 ? "0:v" : `v${n}`}][${n + 2}:v]overlay=0:0:enable='between(t,${i.sample.start},${i.sample.end})'[v${n + 1}]`).join(";");
  execFileSync("ffmpeg", ["-y", "-loglevel", "error",
    "-f", "lavfi", "-i", `testsrc2=size=${w}x${h}:rate=30:duration=${length}`,
    "-f", "lavfi", "-i", `sine=frequency=440:duration=${length}`, ...inputs,
    "-filter_complex", chain, "-map", `[v${items.length}]`, "-map", "1:a",
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "30", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "96k", "-t", String(length), "-movflags", "+faststart", mp4]);
  const grab = (t: number) => { const png = join(out, ".frame.png"); execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-ss", String(t), "-i", mp4, "-frames:v", "1", png]); return decodePngFile(png); };
  const quiet = [items[0]!.sample.start - 1, ...items.slice(1).map((i, n) => (items[n]!.sample.end + i.sample.start) / 2), length - 1];
  for (const i of items) {
    // Just inside each edge and in the middle: the switch happens at the right time.
    for (const t of [i.sample.start + 0.2, (i.sample.start + i.sample.end) / 2, i.sample.end - 0.2]) must(`${mp4} at ${t} s → ${i.name}`, grab(t), i.videoUrl);
  }
  for (const t of quiet) if (grab(t) !== null) throw new Error(`${mp4}: a code is visible at ${t} s, outside every range`);
  console.log(`no code at ${quiet.join(", ")} s: ${mp4}`);
}
