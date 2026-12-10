import { buildMatrix, type MediaProfile } from "./matrix";
import { BROADCAST_COLORS, PRINT_COLORS, toPdf, toPng, toSvg } from "./render";
import { assertDecodes } from "./verify";

export interface ExportedFile { name: string; type: string; body: string | Uint8Array }

/**
 * Every file for one placement's code, each decoded before it is returned.
 * Print and OOH: vector SVG and CMYK PDF plus a PNG proof.
 * TV: transparent PNG and a broadcast-safe PNG and SVG.
 */
export async function exportPlacementCode(url: string, profile: MediaProfile, slug = "code"): Promise<ExportedFile[]> {
  const m = buildMatrix(url, profile);
  const files: ExportedFile[] = [];
  const add = (suffix: string, format: "svg" | "png" | "pdf", body: string | Uint8Array) => {
    assertDecodes(format, body, url);
    const type = format === "svg" ? "image/svg+xml" : format === "png" ? "image/png" : "application/pdf";
    files.push({ name: `${slug}${suffix}.${format}`, type, body });
  };
  if (profile === "tv") {
    add("-transparent", "png", toPng(m, { minWidth: 1080, colors: { fg: "#101010", bg: null } }));
    add("-broadcast-safe", "png", toPng(m, { minWidth: 1080, colors: BROADCAST_COLORS }));
    add("-broadcast-safe", "svg", toSvg(m, BROADCAST_COLORS));
  } else {
    add("", "svg", toSvg(m, PRINT_COLORS));
    add("-cmyk", "pdf", await toPdf(m, { colorSpace: "cmyk" }));
    add("", "png", toPng(m, { minWidth: 2048 }));
  }
  return files;
}
