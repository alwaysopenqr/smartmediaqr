import QRCode from "qrcode";

/** Where the code will be seen. Decides error correction (brief §4.2). */
export type MediaProfile = "tv" | "print" | "ooh" | "other";
export type EcLevel = "L" | "M" | "Q" | "H";

export interface QrMatrix {
  size: number;
  /** Row-major, true = dark module. */
  dark: boolean[];
  ec: EcLevel;
  version: number;
  text: string;
}

/**
 * TV keeps modules large (few seconds on screen), so lower correction.
 * Print and OOH get damaged, creased and weathered, so higher correction.
 * A centre logo always needs H.
 */
export function chooseEc(profile: MediaProfile, logo = false): EcLevel {
  if (logo) return "H";
  if (profile === "tv") return "L";
  if (profile === "print" || profile === "ooh") return "Q";
  return "M";
}

export function buildMatrix(text: string, profile: MediaProfile, opts: { ec?: EcLevel; logo?: boolean } = {}): QrMatrix {
  if (!text) throw new Error("QR text is empty");
  const ec = opts.ec ?? chooseEc(profile, opts.logo);
  const qr = QRCode.create(text, { errorCorrectionLevel: ec });
  const size = qr.modules.size;
  const dark = Array.from(qr.modules.data, (v) => !!v);
  return { size, dark, ec, version: qr.version, text };
}

/** Horizontal runs of dark modules: fewer vector shapes in every export. */
export function darkRuns(m: QrMatrix): { x: number; y: number; w: number }[] {
  const runs: { x: number; y: number; w: number }[] = [];
  for (let y = 0; y < m.size; y++) {
    let x = 0;
    while (x < m.size) {
      if (!m.dark[y * m.size + x]) { x++; continue; }
      let w = 1;
      while (x + w < m.size && m.dark[y * m.size + x + w]) w++;
      runs.push({ x, y, w });
      x += w;
    }
  }
  return runs;
}
