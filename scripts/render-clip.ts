/**
 * Burn the on-video codes into a creator's own file (local tool, Node + ffmpeg):
 *   bun scripts/render-clip.ts <source video> <pack>/manifest.json <outDir>
 * The source is a file the creator owns and chose; nothing is downloaded or
 * uploaded. The picture size, frame rate, sound and captions are kept. The
 * job is reused if already done, retried at most three times, and stops
 * cleanly on Ctrl-C. It counts as done only when every code reads back from
 * the compressed output inside its range, and none reads outside.
 */
import { hasFfmpeg, renderClip } from "../src/render/run";

const [source = "", manifestPath = "", outDir = ""] = process.argv.slice(2);
if (!source || !manifestPath || !outDir) { console.error("usage: bun scripts/render-clip.ts <source video> <pack>/manifest.json <outDir>"); process.exit(2); }
if (!hasFfmpeg()) { console.error("ffmpeg and ffprobe are needed for a rendered export."); process.exit(2); }
const stop = new AbortController();
process.on("SIGINT", () => { console.log("\ncancelling…"); stop.abort(); });
const r = await renderClip({ source, manifestPath, outDir, signal: stop.signal, log: console.log });
if (r.status === "done") console.log(`${r.reused ? "reused" : "done"}: ${r.output}\n${r.checks} frames read back from the compressed file, job ${r.key}, ${r.attempts} tr${r.attempts === 1 ? "y" : "ies"}`);
else if (r.status === "refused") console.error(`not rendered:\n- ${r.problems.join("\n- ")}`);
else if (r.status === "cancelled") console.log("cancelled; nothing was left behind");
else console.error(`failed after ${r.attempts} tries: ${r.error}`);
process.exit(r.status === "done" ? 0 : r.status === "cancelled" ? 130 : 1);
