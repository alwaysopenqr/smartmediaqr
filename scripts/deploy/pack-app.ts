// Packs the built app Worker with its client files inside the script, for
// deploys from places that cannot use Cloudflare's separate asset upload.
// Reads dist/server and dist/client, writes dist/deploy. Staging only.
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

const root = process.cwd();
const out = join(root, "dist/deploy");
rmSync(out, { recursive: true, force: true });
cpSync(join(root, "dist/server"), out, { recursive: true });

const TYPES: Record<string, string> = {
  js: "text/javascript; charset=utf-8", css: "text/css; charset=utf-8", svg: "image/svg+xml",
  json: "application/json", txt: "text/plain; charset=utf-8", html: "text/html; charset=utf-8",
};
const files: string[] = [];
const walk = (dir: string) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (!name.startsWith(".")) files.push(p);
  }
};
const client = join(root, "dist/client");
walk(client);

const imports: string[] = [], entries: string[] = [];
files.forEach((file, i) => {
  const rel = relative(client, file).split("\\").join("/");
  const ext = rel.slice(rel.lastIndexOf(".") + 1);
  if (!TYPES[ext]) throw new Error(`No content type for ${rel}; add one before deploying.`);
  mkdirSync(join(out, "client", rel, ".."), { recursive: true });
  writeFileSync(join(out, "client", `${rel}.txt`), readFileSync(file));
  imports.push(`import f${i} from "./client/${rel}.txt";`);
  entries.push(`  ${JSON.stringify("/" + rel)}: [f${i}, ${JSON.stringify(TYPES[ext])}],`);
});

writeFileSync(join(out, "entry.js"), `${imports.join("\n")}
import app from "./index.js";
const FILES = {
${entries.join("\n")}
};
export default {
  fetch(request, env, ctx) {
    const hit = (request.method === "GET" || request.method === "HEAD") && FILES[new URL(request.url).pathname];
    if (!hit) return app.fetch(request, env, ctx);
    const immutable = new URL(request.url).pathname.startsWith("/assets/");
    return new Response(request.method === "HEAD" ? null : hit[0], { headers: {
      "content-type": hit[1],
      "cache-control": immutable ? "public, max-age=31536000, immutable" : "public, max-age=300",
      "x-content-type-options": "nosniff",
    } });
  },
};
`);

const config = JSON.parse(readFileSync(join(out, "wrangler.json"), "utf8"));
delete config.assets;
delete config.configPath;
delete config.userConfigPath;
config.main = "entry.js";
config.no_bundle = true;
config.rules = [{ type: "Text", globs: ["client/**/*.txt"], fallthrough: false }, ...(config.rules ?? [])];
writeFileSync(join(out, "wrangler.json"), JSON.stringify(config));
console.log(`Packed ${files.length} client files into dist/deploy.`);
