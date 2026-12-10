/**
 * Registers a demo live channel on staging and prints its overlay URL.
 *   bun scripts/live-demo.ts <https scan base url> <outFile>
 * Writes the channel id and write key to <outFile> (keep it out of the repo);
 * the overlay URL carries only the read key.
 */
import { execFileSync } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";

const [base = "", out = ""] = process.argv.slice(2);
if (!/^https:\/\//.test(base) || !out) { console.error("usage: bun scripts/live-demo.ts <https scan base url> <outFile>"); process.exit(2); }
const kv = (key: string, value: unknown) => execFileSync("bunx", ["wrangler", "kv", "key", "put", key, JSON.stringify(value), "--binding", "CODES", "--remote", "-c", "wrangler.scan.jsonc"], { stdio: ["ignore", "pipe", "pipe"] });
const channelId = randomUUID(), readKey = randomBytes(16).toString("hex"), writeKey = randomBytes(30).toString("base64url");
kv(`lc:${channelId}`, { writeHash: createHash("sha256").update(writeKey).digest("hex"), readKey });
kv(`lr:${readKey}`, { channelId });
writeFileSync(out, JSON.stringify({ channelId, writeKey, readKey, base }), { mode: 0o600 });
console.log(`overlay: ${base}/live/o/${readKey}`);
