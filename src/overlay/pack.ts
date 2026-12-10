import type { MomentRow } from "../lib/moment-domain";
import { FRAME_SIZE, cardPosition, descriptionText, overlayCard, overlayFrame, type CardSpec, type Frame } from "./card";

const FRAMES: Frame[] = ["16:9", "9:16"];
export const slugOf = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "moment";

/** The card holds 22 characters: a longer label is cut at a word, never mid-word. */
export function shortLabel(label: string, max = 22): string {
  const t = label.trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max + 1);
  return (cut.lastIndexOf(" ") > 8 ? cut.slice(0, cut.lastIndexOf(" ")) : t.slice(0, max)).trim();
}

/** The on-video card for a moment: its label and the video entry's own link. */
export function cardSpecFor(scanBase: string, row: Pick<MomentRow, "draft" | "video_code">): CardSpec {
  return { url: `${scanBase}/${row.video_code}`, label: row.draft.cardLabel || shortLabel(row.draft.label), hint: row.draft.cardHint };
}

/** Everything an editor needs for one video: where each overlay goes, when, and the description lines. */
export function exportPack(scanBase: string, rows: MomentRow[]) {
  const ordered = rows.slice().sort((a, b) => a.draft.startSec - b.draft.startSec);
  // A link-only moment has no on-video card: it is in the description lines and not in the overlay manifest.
  const moments = ordered.filter((row) => !row.draft.linkOnly).map((row) => {
    const card = overlayCard(cardSpecFor(scanBase, row));
    const slug = `${slugOf(row.draft.label)}-${row.video_code}`;
    return {
      id: row.id, version: row.published_version, published: row.published_version > 0, label: row.draft.label,
      video: { url: `${scanBase}/${row.video_code}`, entry: "video" }, description: { url: `${scanBase}/${row.description_code}`, entry: "description" },
      show: { startSec: row.draft.startSec, endSec: row.draft.endSec },
      qr: { modules: card.qr.modules, pixelsPerModule: card.qr.size / (card.qr.modules + 8), quietZoneModules: 4, colours: "black on white" },
      frames: Object.fromEntries(FRAMES.map((f) => [f, { file: `${slug}-overlay-${f.replace(":", "x")}.png`, ...cardPosition(f, card), width: card.width, height: card.height, frame: FRAME_SIZE[f] }])),
    };
  });
  return {
    manifest: {
      note: "Place each overlay for the frame size on the timeline from show.startSec to show.endSec. Overlays are full-frame and transparent; do not scale them.",
      moments,
    },
    description: descriptionText(ordered.map((r) => ({ label: r.draft.label, startSec: r.draft.startSec, url: `${scanBase}/${r.description_code}` }))),
  };
}

export function cardSvg(spec: CardSpec): { svg: string; width: number; height: number } {
  const c = overlayCard(spec);
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${c.width}" height="${c.height}" viewBox="0 0 ${c.width} ${c.height}">${c.svg}</svg>`, width: c.width, height: c.height };
}
export const frameSvg = (spec: CardSpec, frame: Frame) => overlayFrame(spec, frame).svg;
