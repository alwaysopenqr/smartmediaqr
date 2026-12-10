/**
 * Publish a moment fixture to the staging code store:
 *   bun scripts/publish-moment.ts dumplings
 * Writes the published snapshot `m:{id}` and each entry code `p:{code}`.
 * A code that already points anywhere else is refused: published codes are
 * never rewritten or recycled.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { validateMoment } from "../src/moments/validate";
import type { Moment, MomentEntry } from "../src/moments/types";

const FIXTURES: Record<string, () => Promise<{ moment: Moment; entries: Record<string, MomentEntry> }>> = {
  dumplings: async () => { const f = await import("../fixtures/dumplings"); return { moment: f.DUMPLING_MOMENT, entries: f.DUMPLING_ENTRIES }; },
};
const name = process.argv[2] ?? "";
if (!FIXTURES[name]) { console.error(`usage: bun scripts/publish-moment.ts <${Object.keys(FIXTURES).join("|")}>`); process.exit(2); }
const { moment, entries } = await FIXTURES[name]!();
const errors = validateMoment(moment);
if (errors.length) { console.error(`not published:\n- ${errors.join("\n- ")}`); process.exit(1); }

const kv = (...args: string[]) => execFileSync("bunx", ["wrangler", "kv", "key", ...args, "--binding", "CODES", "--remote", "-c", "wrangler.scan.jsonc"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const read = (key: string): unknown => { try { return JSON.parse(kv("get", key)); } catch { return null; } };
const dir = mkdtempSync(join(tmpdir(), "smqr-pub-"));
const put = (key: string, value: unknown) => { const f = join(dir, "v.json"); writeFileSync(f, JSON.stringify(value)); kv("put", key, "--path", f); };

for (const [code, entry] of Object.entries(entries)) {
  const existing = read(`p:${code}`) as (MomentEntry & { kind: string }) | null;
  if (existing && (existing.kind !== "moment" || existing.momentId !== entry.momentId || existing.entryId !== entry.entryId)) {
    console.error(`not published: code ${code} already points somewhere else and is never reused`); process.exit(1);
  }
}
put(`m:${moment.id}`, moment);
for (const [code, entry] of Object.entries(entries)) { put(`p:${code}`, { ...entry, version: moment.version }); console.log(`entry ${code} (${entry.entry})`); }
console.log(`published moment ${moment.id} v${moment.version}`);
