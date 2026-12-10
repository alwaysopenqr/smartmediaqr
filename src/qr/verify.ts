import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Resvg } from "@resvg/resvg-js";
import jsQR from "jsqr";
import { PNG } from "pngjs";

/** Decode RGBA pixels with a real QR reader. Transparent pixels count as white. */
function decodeRgba(data: Uint8Array | Buffer, width: number, height: number): string | null {
  const px = new Uint8ClampedArray(data.length);
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3]! / 255;
    px[i] = data[i]! * a + 255 * (1 - a);
    px[i + 1] = data[i + 1]! * a + 255 * (1 - a);
    px[i + 2] = data[i + 2]! * a + 255 * (1 - a);
    px[i + 3] = 255;
  }
  return jsQR(px, width, height)?.data ?? null;
}

export function decodePng(png: Uint8Array): string | null {
  const img = PNG.sync.read(Buffer.from(png));
  return decodeRgba(img.data, img.width, img.height);
}

export function decodeSvg(svg: string): string | null {
  const r = new Resvg(svg, { fitTo: { mode: "width", value: 600 } }).render();
  return decodeRgba(r.pixels, r.width, r.height);
}

/** Rasterises the PDF with poppler's pdftoppm, then decodes the picture. */
export function decodePdf(pdf: Uint8Array): string | null {
  const dir = mkdtempSync(join(tmpdir(), "smqr-"));
  try {
    writeFileSync(join(dir, "in.pdf"), pdf);
    execFileSync("pdftoppm", ["-png", "-r", "150", "-singlefile", join(dir, "in.pdf"), join(dir, "out")]);
    return decodePng(readFileSync(join(dir, "out.png")));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export class QrDecodeError extends Error {}

/** A file that does not decode to exactly its text never ships. */
export function assertDecodes(format: "svg" | "png" | "pdf", file: string | Uint8Array, expected: string): void {
  const got = format === "svg" ? decodeSvg(file as string) : format === "png" ? decodePng(file as Uint8Array) : decodePdf(file as Uint8Array);
  if (got !== expected) throw new QrDecodeError(`${format} export decoded to ${JSON.stringify(got)}, expected ${JSON.stringify(expected)}`);
}
