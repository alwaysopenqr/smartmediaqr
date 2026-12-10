import { Resvg } from "@resvg/resvg-js";
import { PDFDocument, cmyk, rgb } from "pdf-lib";
import { darkRuns, type QrMatrix } from "./matrix";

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

/** PNG at a whole number of pixels per module, so edges stay sharp. */
export function toPng(m: QrMatrix, opts: { minWidth?: number; colors?: Colors } = {}): Uint8Array {
  const total = m.size + QUIET_ZONE * 2;
  const perModule = Math.max(1, Math.ceil((opts.minWidth ?? 1024) / total));
  const svg = toSvg(m, opts.colors ?? PRINT_COLORS);
  return new Resvg(svg, { fitTo: { mode: "width", value: total * perModule } }).render().asPng();
}

/** Vector PDF. CMYK by default: 100% K only, the way printers want a code. */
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
    page.drawRectangle({
      x: (r.x + QUIET_ZONE) * s,
      y: width - (r.y + QUIET_ZONE + 1) * s,
      width: r.w * s,
      height: s,
      color: ink,
    });
  }
  return doc.save();
}
