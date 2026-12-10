/**
 * Publishes a demo timeline to the staging scan store from the fixtures.
 *   bun scripts/publish-timeline.ts <https scan base url> <timeline id> <duration sec> <fixture@start-end>... [--valid-until=ISO]
 */
import { execFileSync } from "node:child_process";
import { FIXTURES } from "../fixtures";
import { overlayCard } from "../src/overlay/card";
import { validateTimeline, type Timeline } from "../src/player/timeline";

const args = process.argv.slice(2);
const until = args.find((a) => a.startsWith("--valid-until="))?.split("=")[1];
const [base = "", id = "", duration = "", ...picks] = args.filter((a) => !a.startsWith("--"));
if (!/^https:\/\//.test(base) || !id || !picks.length) { console.error("usage: bun scripts/publish-timeline.ts <https scan base url> <timeline id> <duration sec> <fixture@start-end>... [--valid-until=ISO]"); process.exit(2); }
const timeline: Timeline = {
  id, version: Math.floor(Date.now() / 1000), title: "Demo reel", durationSec: Number(duration), ...(until ? { validUntil: until } : {}),
  moments: picks.map((p) => {
    const [name, range] = p.split("@"); const [a, b] = (range ?? "").split("-").map(Number);
    const f = FIXTURES[name!]; if (!f) throw new Error(`unknown fixture ${name}`);
    const code = Object.entries(f.entries).find(([, e]) => e.entry === "video")![0];
    const card = overlayCard({ url: `${base}/${code}`, label: f.moment.label.slice(0, 22), hint: f.cardHint });
    return { id: f.moment.id, startSec: a!, endSec: b!, code, label: f.moment.label, svg: card.svg, width: card.width, height: card.height };
  }),
};
const errors = validateTimeline(timeline);
if (errors.length) { console.error(errors.join("\n")); process.exit(1); }
execFileSync("bunx", ["wrangler", "kv", "key", "put", `t:${id}`, JSON.stringify(timeline), "--binding", "CODES", "--remote", "-c", "wrangler.scan.jsonc"], { stdio: ["ignore", "pipe", "pipe"] });
console.log(`published t:${id} v${timeline.version}: ${base}/live/player/${id}`);
