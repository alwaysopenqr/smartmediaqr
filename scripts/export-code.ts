/** bun scripts/export-code.ts <url> <tv|print|ooh|other> [outDir] : writes verified files. */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { exportPlacementCode } from "../src/qr/export";
import type { MediaProfile } from "../src/qr/matrix";
import { decodeFileNode } from "../src/qr/verify-node";

const [url, profile = "print", out = "exports"] = process.argv.slice(2);
if (!url) { console.error("usage: bun scripts/export-code.ts <url> <tv|print|ooh|other> [outDir]"); process.exit(2); }
mkdirSync(out, { recursive: true });
for (const f of await exportPlacementCode(url, profile as MediaProfile, new URL(url).pathname.slice(1) || "code")) {
  if (decodeFileNode(f.name, f.body) !== url) throw new Error(`${f.name} does not decode`);
  writeFileSync(join(out, f.name), f.body);
  console.log(`verified ${join(out, f.name)}`);
}
