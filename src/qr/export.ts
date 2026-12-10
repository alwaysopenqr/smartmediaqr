import { buildMatrix, type MediaProfile } from "./matrix";
import { BROADCAST_COLORS, PRINT_COLORS, toEps, toPdf, toPixels, toPng, toSvg, type Colors } from "./render";
import { decodePixels, decodePng, decodeSvg, mustEqual } from "./verify";

export interface ExportedFile { name: string; type: string; body: string | Uint8Array }
export type ExportKind = "svg" | "png" | "pdf" | "eps" | "png-transparent" | "png-broadcast" | "svg-broadcast";

export const EXPORT_KINDS: Record<MediaProfile, ExportKind[]> = {
  tv: ["png-transparent", "png-broadcast", "svg-broadcast"],
  print: ["svg", "pdf", "eps", "png"],
  ooh: ["svg", "pdf", "eps", "png"],
  other: ["svg", "pdf", "eps", "png"],
};

const TV_TRANSPARENT: Colors = { fg: "#101010", bg: null };

/**
 * One export, decoded before it is returned. SVG and PNG are read back from
 * the file's own bytes. A PDF cannot be rasterised in a Worker, so its check
 * at export time is on the same matrix drawn as pixels; CI decodes the real
 * PDF with poppler.
 */
export async function exportOne(url: string, profile: MediaProfile, kind: ExportKind, slug = "code"): Promise<ExportedFile> {
  const m = buildMatrix(url, profile);
  switch (kind) {
    case "svg": case "svg-broadcast": {
      const body = toSvg(m, kind === "svg" ? PRINT_COLORS : BROADCAST_COLORS);
      mustEqual("svg", decodeSvg(body), url);
      return { name: `${slug}${kind === "svg" ? "" : "-broadcast-safe"}.svg`, type: "image/svg+xml", body };
    }
    case "png": case "png-transparent": case "png-broadcast": {
      const colors = kind === "png" ? PRINT_COLORS : kind === "png-transparent" ? TV_TRANSPARENT : BROADCAST_COLORS;
      const body = await toPng(m, { minWidth: kind === "png" ? 2048 : 1080, colors });
      mustEqual("png", await decodePng(body), url);
      const suffix = kind === "png" ? "" : kind === "png-transparent" ? "-transparent" : "-broadcast-safe";
      return { name: `${slug}${suffix}.png`, type: "image/png", body };
    }
    case "eps": {
      // Like the PDF, an EPS cannot be rasterised in a Worker: checked here on the same matrix as pixels, and in CI from the real file with Ghostscript.
      mustEqual("eps", decodePixels(toPixels(m, { minWidth: 400 })), url);
      return { name: `${slug}-cmyk.eps`, type: "application/postscript", body: toEps(m) };
    }
    case "pdf": {
      mustEqual("pdf", decodePixels(toPixels(m, { minWidth: 400 })), url);
      return { name: `${slug}-cmyk.pdf`, type: "application/pdf", body: await toPdf(m, { colorSpace: "cmyk" }) };
    }
  }
}

/** Every file for one placement's code. */
export async function exportPlacementCode(url: string, profile: MediaProfile, slug = "code"): Promise<ExportedFile[]> {
  return Promise.all(EXPORT_KINDS[profile].map((k) => exportOne(url, profile, k, slug)));
}
