import { buildMatrix, darkRuns } from "../qr/matrix";
import { QUIET_ZONE } from "../qr/render";

// The on-video graphic: a small horizontal card, a short label beside a
// black-on-white QR with its full quiet zone, no branding. Pure SVG, so the
// same asset serves video export, the live overlay and owned players.

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export interface CardSpec { url: string; label: string; hint?: string; modulePx?: number }
export interface Card { svg: string; width: number; height: number; qr: { x: number; y: number; size: number; modules: number } }

/** The card alone, at a whole number of pixels per QR module so edges survive video compression. */
export function overlayCard(spec: CardSpec): Card {
  const m = buildMatrix(spec.url, "tv");
  const px = spec.modulePx ?? 6;
  const qrSize = (m.size + QUIET_ZONE * 2) * px;
  const pad = 2 * px;
  const label = spec.label.trim().slice(0, 22);
  const hint = (spec.hint ?? "Scan for this near you").trim().slice(0, 26);
  const textW = Math.max(190, Math.round(Math.max(label.length * 17.5, hint.length * 10.5)) + 16);
  const width = pad + textW + qrSize + pad, height = qrSize + pad * 2;
  const qx = pad + textW, qy = pad;
  const d = darkRuns(m).map((r) => `M${qx + (r.x + QUIET_ZONE) * px} ${qy + (r.y + QUIET_ZONE) * px}h${r.w * px}v${px}h-${r.w * px}z`).join("");
  const svg = `<g><rect width="${width}" height="${height}" rx="${3 * px}" fill="#ffffff"/>` +
    `<text x="${pad + 14}" y="${height / 2 - 4}" font-family="Inter, 'DejaVu Sans', Arial, sans-serif" font-weight="700" font-size="30" fill="#000000">${esc(label)}</text>` +
    `<text x="${pad + 14}" y="${height / 2 + 26}" font-family="Inter, 'DejaVu Sans', Arial, sans-serif" font-weight="500" font-size="19" fill="#333333">${esc(hint)}</text>` +
    `<path fill="#000000" shape-rendering="crispEdges" d="${d}"/></g>`;
  return { svg, width, height, qr: { x: qx, y: qy, size: qrSize, modules: m.size } };
}

export type Frame = "16:9" | "9:16";
export const FRAME_SIZE: Record<Frame, { w: number; h: number }> = { "16:9": { w: 1920, h: 1080 }, "9:16": { w: 1080, h: 1920 } };

/**
 * Where the card sits. 16:9: bottom right, inside the 5% action-safe margin.
 * 9:16: vertical players put buttons down the right edge and a caption block
 * along the bottom, so the safe area ends 14% from the right and 24% from the
 * bottom; the card sits in that area's bottom-right corner.
 */
export function cardPosition(frame: Frame, card: { width: number; height: number }): { x: number; y: number } {
  const { w, h } = FRAME_SIZE[frame];
  const right = frame === "16:9" ? 0.05 : 0.14, bottom = frame === "16:9" ? 0.05 : 0.24;
  return { x: Math.round(w * (1 - right) - card.width), y: Math.round(h * (1 - bottom) - card.height) };
}

/** A full-frame transparent overlay: drop it on the timeline for the moment's time range. */
export function overlayFrame(spec: CardSpec, frame: Frame): { svg: string; card: Card; at: { x: number; y: number } } {
  const card = overlayCard(spec);
  const at = cardPosition(frame, card);
  const { w, h } = FRAME_SIZE[frame];
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><g transform="translate(${at.x} ${at.y})">${card.svg}</g></svg>`, card, at };
}

const stamp = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, "0")}`;

/** Chapter lines for the video description, each with its own link (counted apart from the on-video QR). */
export function descriptionText(moments: { label: string; startSec: number; url: string }[]): string {
  return moments.slice().sort((a, b) => a.startSec - b.startSec).map((m) => `${stamp(m.startSec)} ${m.label}: ${m.url}`).join("\n");
}
