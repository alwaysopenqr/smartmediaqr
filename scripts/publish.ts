/**
 * Phase 1 publish: point a code at a page file or an external URL.
 *   bun scripts/publish.ts <code> --url https://example.com/offer
 *   bun scripts/publish.ts <code> --page ./offer.html
 *   bun scripts/publish.ts default --page ./evergreen.html
 * Live within the scan Worker's KV cache window (30 s). The dashboard
 * replaces this script in Phase 2.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const [code, flag, value] = process.argv.slice(2);
if (!code || !value || (flag !== "--url" && flag !== "--page")) {
  console.error("usage: bun scripts/publish.ts <code|default> --url <https url> | --page <file.html>");
  process.exit(2);
}
if (code !== "default" && !/^[A-Za-z0-9]{4,12}$/.test(code)) throw new Error("code must be 4 to 12 letters or digits");
let record: Record<string, unknown>;
if (flag === "--url") {
  const u = new URL(value);
  if (u.protocol !== "https:") throw new Error("destination must be https");
  record = { kind: "url", url: u.toString(), version: Date.now() };
} else {
  record = { kind: "page", html: readFileSync(value, "utf8"), version: Date.now() };
}
const key = code === "default" ? "default" : `p:${code}`;
execFileSync("bunx", ["wrangler", "kv", "key", "put", key, JSON.stringify(record), "--binding", "CODES", "--remote", "-c", "wrangler.scan.jsonc"], { stdio: "inherit" });
console.log(`published ${key} (${record.kind})`);
