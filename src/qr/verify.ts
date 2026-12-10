import jsQR from "jsqr";
import { decodePngPixels } from "./png";
import { hexToRgb, type Pixels } from "./render";

// Export-time verification, pure JavaScript (runs in the app Worker). Each
// check reads the FILE's own bytes back and decodes them with a real QR
// reader. CI repeats the check with independent renderers (verify-node.ts).

/** Transparent pixels count as white, as on a white page. */
export function decodePixels(px: Pixels): string | null {
  const out = new Uint8ClampedArray(px.data.length);
  for (let i = 0; i < px.data.length; i += 4) {
    const a = px.data[i + 3]! / 255;
    out[i] = px.data[i]! * a + 255 * (1 - a);
    out[i + 1] = px.data[i + 1]! * a + 255 * (1 - a);
    out[i + 2] = px.data[i + 2]! * a + 255 * (1 - a);
    out[i + 3] = 255;
  }
  return jsQR(out, px.width, px.height)?.data ?? null;
}

export async function decodePng(png: Uint8Array): Promise<string | null> {
  return decodePixels(await decodePngPixels(png));
}

/** Rasterises the SVG subset toSvg writes (one optional background rect, one path of module runs). */
export function decodeSvg(svg: string): string | null {
  const total = Number(/viewBox="0 0 (\d+) \1"/.exec(svg)?.[1]);
  const fg = /<path fill="(#[0-9a-f]{6})"/i.exec(svg)?.[1];
  if (!total || !fg) return null;
  const bg = /<rect [^>]*fill="(#[0-9a-f]{6})"/i.exec(svg)?.[1] ?? "#ffffff";
  const s = 8, width = total * s;
  const data = new Uint8Array(width * width * 4);
  const fill = (x0: number, y0: number, w: number, c: [number, number, number]) => {
    for (let y = y0 * s; y < (y0 + 1) * s; y++) for (let x = x0 * s; x < (x0 + w) * s; x++) {
      const i = (y * width + x) * 4;
      data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2]; data[i + 3] = 255;
    }
  };
  const bgRgb = hexToRgb(bg);
  for (let y = 0; y < total; y++) fill(0, y, total, bgRgb);
  const fgRgb = hexToRgb(fg);
  for (const m of svg.matchAll(/M(\d+) (\d+)h(\d+)v1h-\3z/g)) fill(Number(m[1]), Number(m[2]), Number(m[3]), fgRgb);
  return decodePixels({ data, width, height: width });
}

export class QrDecodeError extends Error {}

export function mustEqual(format: string, got: string | null, expected: string): void {
  if (got !== expected) throw new QrDecodeError(`${format} export decoded to ${JSON.stringify(got)}, expected ${JSON.stringify(expected)}`);
}
