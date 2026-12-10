import { PDFDocument, cmyk, rgb } from "pdf-lib";
import { darkRuns, type QrMatrix } from "./matrix";
import { encodePng } from "./png";

// Pure JavaScript only: this file runs in the app Worker as well as in Node.

export const QUIET_ZONE = 4; // modules, the QR standard's minimum

export interface Colors { fg: string; bg: string | null }
export const PRINT_COLORS: Colors = { fg: "#000000", bg: "#ffffff" };
/** Broadcast-safe: no pure black or white (8-bit video levels 16 to 235). */
export const BROADCAST_COLORS: Colors = { fg: "#101010", bg: "#ebebeb" };

export function toSvg(m: QrMatrix, colors: Colors = PRINT_COLORS): string {
  const total = m.size + QUIET_ZONE * 2;
  const d = darkRuns(m).map((r) => `M${r.x + QUIET_ZONE} ${r.y + QUIET_ZONE}h${r.w}v1h-${r.w}z`).join("");
  const bg = colors.bg ? `<rect width="${total}" height="${total}" fill="${colors.bg}"/>` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges">${bg}<path fill="${colors.fg}" d="${d}"/></svg>`;
}

export function hexToRgb(hex: string): [number, number, number] {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) throw new Error(`colour must be #rrggbb, got ${hex}`);
  const n = parseInt(m[1]!, 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
}

export interface Pixels { data: Uint8Array; width: number; height: number }

/** RGBA pixels at a whole number of pixels per module, so edges stay sharp. A null background is transparent. */
export function toPixels(m: QrMatrix, opts: { minWidth?: number; colors?: Colors } = {}): Pixels {
  const colors = opts.colors ?? PRINT_COLORS;
  const total = m.size + QUIET_ZONE * 2;
  const s = Math.max(1, Math.ceil((opts.minWidth ?? 1024) / total));
  const width = total * s;
  const data = new Uint8Array(width * width * 4);
  if (colors.bg) {
    const [r, g, b] = hexToRgb(colors.bg);
    for (let i = 0; i < data.length; i += 4) { data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = 255; }
  }
  const [r, g, b] = hexToRgb(colors.fg);
  for (const run of darkRuns(m)) {
    for (let y = (run.y + QUIET_ZONE) * s; y < (run.y + QUIET_ZONE + 1) * s; y++) {
      for (let x = (run.x + QUIET_ZONE) * s; x < (run.x + run.w + QUIET_ZONE) * s; x++) {
        const i = (y * width + x) * 4;
        data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = 255;
      }
    }
  }
  return { data, width, height: width };
}

export async function toPng(m: QrMatrix, opts: { minWidth?: number; colors?: Colors } = {}): Promise<Uint8Array> {
  return encodePng(toPixels(m, opts));
}

/** Vector PDF. CMYK by default: 100% K only, the way printers want a code. */
/**
 * Encapsulated PostScript: vector, 100% black (K) on white, for layout tools
 * and sign shops that ask for EPS. Plain ASCII, one rectangle per run of dark
 * squares, bounding box around the code with its full margin.
 */
export function toEps(m: QrMatrix, opts: { widthPt?: number } = {}): string {
  const total = m.size + QUIET_ZONE * 2, width = opts.widthPt ?? 288, s = width / total;
  const n = (x: number) => String(Math.round(x * 1000) / 1000);
  const runs = darkRuns(m).map((r) => `${r.x + QUIET_ZONE} ${total - (r.y + QUIET_ZONE + 1)} ${r.w} r`).join("\n");
  return [
    "%!PS-Adobe-3.0 EPSF-3.0", `%%BoundingBox: 0 0 ${Math.ceil(width)} ${Math.ceil(width)}`, `%%HiResBoundingBox: 0 0 ${n(width)} ${n(width)}`,
    "%%Title: SmartMediaQR code", "%%Creator: SmartMediaQR", "%%LanguageLevel: 2", "%%DocumentProcessColors: Black", "%%EndComments",
    "gsave", "0 0 0 0 setcmykcolor", `0 0 ${n(width)} ${n(width)} rectfill`, "0 0 0 1 setcmykcolor", `${n(s)} ${n(s)} scale`,
    "/r { 1 rectfill } bind def", runs, "grestore", "%%EOF", "",
  ].join("\n");
}

export async function toPdf(m: QrMatrix, opts: { widthPt?: number; colorSpace?: "cmyk" | "rgb" } = {}): Promise<Uint8Array> {
  const total = m.size + QUIET_ZONE * 2;
  const width = opts.widthPt ?? 288; // 4 inches
  const s = width / total;
  const doc = await PDFDocument.create();
  doc.setTitle("SmartMediaQR code");
  const page = doc.addPage([width, width]);
  const useCmyk = (opts.colorSpace ?? "cmyk") === "cmyk";
  page.drawRectangle({ x: 0, y: 0, width, height: width, color: useCmyk ? cmyk(0, 0, 0, 0) : rgb(1, 1, 1) });
  const ink = useCmyk ? cmyk(0, 0, 0, 1) : rgb(0, 0, 0);
  for (const r of darkRuns(m)) {
    page.drawRectangle({ x: (r.x + QUIET_ZONE) * s, y: width - (r.y + QUIET_ZONE + 1) * s, width: r.w * s, height: s, color: ink });
  }
  return doc.save();
}
