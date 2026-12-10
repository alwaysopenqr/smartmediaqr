// A one-page spec sheet for the printer, station or billboard operator:
// the code itself (vector), what it is, and how to place it.
import { PDFDocument, StandardFonts, cmyk, type PDFFont, type PDFPage } from "pdf-lib";
import { EXPORT_KINDS, type ExportedFile } from "./export";
import { buildMatrix, darkRuns, type MediaProfile } from "./matrix";
import { QUIET_ZONE, toPixels } from "./render";
import { density, formatLength, RULES } from "./scannability";
import { decodePixels, mustEqual } from "./verify";

export interface SpecInput { url: string; media: MediaProfile; mediaLabel: string; name: string; campaign: string; details: { label: string; value: string }[]; date: string; slug?: string }

const INK = cmyk(0, 0, 0, 1), GREY = cmyk(0, 0, 0, 0.55), RULE = cmyk(0, 0, 0, 0.15);
/** The built-in PDF fonts cover Latin-1 only; anything else becomes "?" so the file always builds. */
const latin = (s: string) => s.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, "-").replace(/[^\x20-\x7E\xA0-\xFF]/g, "?");

function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const out: string[] = []; let line = "";
  for (const word of latin(text).split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) <= width || !line) line = next; else { out.push(line); line = word; }
  }
  if (line) out.push(line);
  // A single unbroken run wider than the column (a long link) is cut to fit.
  return out.flatMap((l) => { const parts: string[] = []; let rest = l; while (font.widthOfTextAtSize(rest, size) > width && rest.length > 1) { let n = rest.length; while (n > 1 && font.widthOfTextAtSize(rest.slice(0, n), size) > width) n--; parts.push(rest.slice(0, n)); rest = rest.slice(n); } parts.push(rest); return parts; });
}

/** What to tell the people placing the code, by medium. Starting rules, as the sheet says. */
export function placementGuidance(media: MediaProfile, modules: number): string[] {
  const d = density(modules), pct = (x: number) => `${Math.round(x * 100)}%`;
  const reach = (mm: number, sys: "us" | "metric") => formatLength((mm / d) * RULES.distanceDivisor, sys);
  if (media === "tv") return [
    `Size: the code square, white margin included, at least ${pct(RULES.screenPass * d)} of the picture height. Under ${pct(RULES.screenWarn * d)} is likely too small to read from a couch.`,
    `Time: on screen for ${RULES.secondsPass} seconds or more. ${RULES.secondsWarn} seconds is the least to try.`,
    "Position: inside the title-safe area, clear of captions, tickers and logos.",
    "Background: keep the code on its solid white card. Hold the shot while it is up; avoid cuts and motion behind it.",
    "Colour: use the broadcast-safe file where pure black and white would clip.",
  ];
  const sizes = media === "ooh" ? [609.6, 1219.2, 2438.4] : [25.4, 50.8, 101.6];
  return [
    `Minimum width: ${formatLength(RULES.minPrintMm, "metric")} (${formatLength(RULES.minPrintMm, "us")}), white margin included, whatever the distance.`,
    ...sizes.map((mm) => `At ${formatLength(mm, "us")} (${formatLength(mm, "metric")}) wide: comfortable scanning out to about ${reach(mm, "us")} (${reach(mm, "metric")}).`),
    "Colour: 100% black (K) on white or a very light stock. Do not invert, tint or place over a photo.",
    media === "ooh" ? "Place it low on the face and toward the side people walk or queue; a code only seen at speed will not be scanned." : "Keep it off folds, the gutter and trim; leave the white margin clear of art.",
  ];
}

export async function specSheet(input: SpecInput): Promise<ExportedFile> {
  const m = buildMatrix(input.url, input.media);
  mustEqual("spec sheet", decodePixels(toPixels(m, { minWidth: 400 })), input.url);
  const doc = await PDFDocument.create();
  doc.setTitle(latin(`${input.name} - code spec sheet`)); doc.setCreator("SmartMediaQR");
  const regular = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const W = 612, H = 792, M = 54, page: PDFPage = doc.addPage([W, H]);
  let y = H - M;
  const text = (s: string, x: number, size: number, font = regular, color = INK) => page.drawText(latin(s), { x, y, size, font, color });
  const para = (s: string, x: number, width: number, size = 10, font = regular, color = INK, lead = 1.4) => { for (const l of wrap(s, font, size, width)) { text(l, x, size, font, color); y -= size * lead; } };
  const heading = (s: string) => { y -= 10; page.drawLine({ start: { x: M, y: y + 12 }, end: { x: W - M, y: y + 12 }, thickness: 0.5, color: RULE }); y -= 4; text(s.toUpperCase(), M, 8, bold, GREY); y -= 16; };

  text("CODE SPEC SHEET", M, 8, bold, GREY); text(input.date, W - M - regular.widthOfTextAtSize(input.date, 8), 8, regular, GREY); y -= 26;
  para(input.name, M, W - 2 * M, 20, bold, INK, 1.2);
  para(`${input.mediaLabel} placement - ${input.campaign}`, M, W - 2 * M, 10, regular, GREY); y -= 8;

  // The code, vector, 3 inches wide with its full margin.
  const side = 216, total = m.size + QUIET_ZONE * 2, s = side / total, top = y, qx = M;
  page.drawRectangle({ x: qx, y: top - side, width: side, height: side, color: cmyk(0, 0, 0, 0), borderColor: RULE, borderWidth: 0.5 });
  for (const r of darkRuns(m)) page.drawRectangle({ x: qx + (r.x + QUIET_ZONE) * s, y: top - (r.y + QUIET_ZONE + 1) * s, width: r.w * s, height: s, color: INK });
  const cx = M + side + 24, cw = W - M - cx;
  y = top - 10; text("SCAN LINK", cx, 8, bold, GREY); y -= 14; para(input.url, cx, cw, 11, bold); y -= 6;
  text("THE CODE", cx, 8, bold, GREY); y -= 14;
  for (const l of [`${m.size} x ${m.size} squares, error correction ${m.ec}`, `White margin: ${QUIET_ZONE} squares on every side (shown inside the frame)`, "Shown here at 3 in (7.6 cm); scale it from the vector file", "Black on white. Do not stretch, recolour, invert or crop"]) para(l, cx, cw, 10);
  y -= 6; text("FILES", cx, 8, bold, GREY); y -= 14;
  para(EXPORT_KINDS[input.media].map((k) => k.replace("png-", "PNG ").replace("svg-", "SVG ").replace(/^(svg|pdf|eps|png)$/, (x) => x.toUpperCase())).join(", ") + ". Download them from the placement's page; each is decoded before download.", cx, cw, 10);
  y = Math.min(y, top - side) - 8;

  if (input.details.length) { heading("Placement"); for (const d of input.details) { const label = `${d.label}: `; text(label, M, 10, regular, GREY); const lx = M + regular.widthOfTextAtSize(latin(label), 10); para(d.value, lx, W - M - lx, 10); } }
  heading("Size and placement");
  for (const g of placementGuidance(input.media, m.size)) { text("-", M, 10); para(g, M + 12, W - 2 * M - 12, 10); y -= 2; }
  y -= 4; para("These sizes are starting rules of thumb, not measured results. Scan a proof at final size, from the real distance or off a real screen, with more than one phone before it runs.", M, W - 2 * M, 10, bold);
  heading("After it runs");
  para("Where this code leads can be changed at any time without changing the code. Never reuse this code for a different placement: each placement has its own so that scans can be told apart.", M, W - 2 * M, 10);
  return { name: `${input.slug ?? "code"}-spec-sheet.pdf`, type: "application/pdf", body: await doc.save() };
}
