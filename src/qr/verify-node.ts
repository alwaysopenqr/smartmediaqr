import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Resvg } from "@resvg/resvg-js";
import { PNG } from "pngjs";
import { decodePixels } from "./verify";

// Independent renderers for CI and the command line (Node only): a real SVG
// renderer, a second PNG reader, and poppler for PDF.

export function decodePngNode(png: Uint8Array): string | null {
  const img = PNG.sync.read(Buffer.from(png));
  return decodePixels({ data: new Uint8Array(img.data), width: img.width, height: img.height });
}

export function decodeSvgNode(svg: string): string | null {
  const r = new Resvg(svg, { fitTo: { mode: "width", value: 600 } }).render();
  return decodePixels({ data: new Uint8Array(r.pixels), width: r.width, height: r.height });
}

export function decodePdfNode(pdf: Uint8Array): string | null {
  const dir = mkdtempSync(join(tmpdir(), "smqr-"));
  try {
    writeFileSync(join(dir, "in.pdf"), pdf);
    execFileSync("pdftoppm", ["-png", "-r", "150", "-singlefile", join(dir, "in.pdf"), join(dir, "out")]);
    return decodePngNode(readFileSync(join(dir, "out.png")));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export function decodeFileNode(name: string, body: string | Uint8Array): string | null {
  if (name.endsWith(".svg")) return decodeSvgNode(body as string);
  if (name.endsWith(".png")) return decodePngNode(body as Uint8Array);
  if (name.endsWith(".pdf")) return decodePdfNode(body as Uint8Array);
  throw new Error(`no decoder for ${name}`);
}
