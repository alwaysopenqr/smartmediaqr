// A live channel: what is on screen right now during a live production.
// Pure logic, shared by the scan Worker's Durable Object, the operator view
// and the tests. Nothing here can show a code without a command that names
// the sequence number it was based on, and nothing stays up past its timeout.

export interface LiveState {
  /** Bumped by every accepted command. A command based on an older number is refused. */
  seq: number;
  visible: boolean;
  /** The short code on the card, for the operator's display and the log. */
  code: string;
  label: string;
  /** The card graphic: the same SVG the video export uses. */
  svg: string;
  width: number;
  height: number;
  shownAt: number;
  /** A shown card hides itself at this time unless the operator extends it. */
  expiresAt: number;
  updatedAt: number;
}

export type LiveCommand =
  | { type: "show"; expectSeq: number; code: string; label: string; svg: string; width: number; height: number; ttlSec?: number }
  | { type: "hide"; expectSeq: number }
  | { type: "extend"; expectSeq: number; ttlSec?: number };

export const LIVE = { defaultTtlSec: 120, maxTtlSec: 900, minTtlSec: 5, maxSvgBytes: 60_000, pollMs: 1000, staleMs: 5000 };

export const EMPTY: LiveState = { seq: 0, visible: false, code: "", label: "", svg: "", width: 0, height: 0, shownAt: 0, expiresAt: 0, updatedAt: 0 };

/** Only what the card generator produces: rectangles, text and paths inside one group. No scripts, links or handlers. */
const CARD_SVG = /^<g>(?:<rect [^<>]*\/>|<text [^<>]*>[^<>]*<\/text>|<path [^<>]*\/>){1,6}<\/g>$/;
export function safeCardSvg(svg: unknown): svg is string {
  return typeof svg === "string" && svg.length <= LIVE.maxSvgBytes && CARD_SVG.test(svg) && !/\bon\w+\s*=|href|url\(|javascript:|<!|&#/i.test(svg);
}

const ttl = (sec: unknown) => Math.min(LIVE.maxTtlSec, Math.max(LIVE.minTtlSec, Number.isFinite(sec) ? Math.floor(sec as number) : LIVE.defaultTtlSec));

export type Applied = { ok: true; state: LiveState } | { ok: false; reason: "conflict" | "invalid"; message: string; state: LiveState };

export function applyCommand(state: LiveState, input: unknown, now: number): Applied {
  const cmd = (input ?? {}) as Partial<LiveCommand> & Record<string, unknown>;
  const bad = (message: string): Applied => ({ ok: false, reason: "invalid", message, state });
  if (!Number.isInteger(cmd.expectSeq)) return bad("Say which sequence number this command is based on.");
  // Someone else acted first (a second operator, or a retry that already landed): refuse and return what is true now.
  if (cmd.expectSeq !== state.seq) return { ok: false, reason: "conflict", message: "The channel changed since this screen last loaded.", state };
  const next = { ...state, seq: state.seq + 1, updatedAt: now };
  if (cmd.type === "hide") return { ok: true, state: { ...next, visible: false, expiresAt: 0 } };
  if (cmd.type === "extend") {
    if (!isVisible(state, now)) return bad("Nothing is on screen to extend.");
    return { ok: true, state: { ...next, expiresAt: now + ttl(cmd.ttlSec) * 1000 } };
  }
  if (cmd.type === "show") {
    if (typeof cmd.code !== "string" || !/^[A-Za-z0-9]{4,12}$/.test(cmd.code)) return bad("That is not a code.");
    if (!safeCardSvg(cmd.svg)) return bad("The card graphic is not in the expected form.");
    const w = Number(cmd.width), h = Number(cmd.height);
    if (!(w >= 100 && w <= 1200 && h >= 100 && h <= 800)) return bad("The card size is out of range.");
    return { ok: true, state: { ...next, visible: true, code: cmd.code, label: String(cmd.label ?? "").slice(0, 80), svg: cmd.svg, width: w, height: h, shownAt: now, expiresAt: now + ttl(cmd.ttlSec) * 1000 } };
  }
  return bad("Unknown command.");
}

export const isVisible = (s: LiveState, now: number) => s.visible && now < s.expiresAt;

/** What the read-only overlay gets. No write authority and nothing but the card. */
export interface PublicLive { seq: number; visible: boolean; svg?: string; width?: number; height?: number; expiresInMs: number }
export function publicState(s: LiveState, now: number): PublicLive {
  const visible = isVisible(s, now);
  return visible ? { seq: s.seq, visible, svg: s.svg, width: s.width, height: s.height, expiresInMs: s.expiresAt - now } : { seq: s.seq, visible: false, expiresInMs: 0 };
}

/** What the operator sees. */
export function operatorState(s: LiveState, now: number) {
  const visible = isVisible(s, now);
  return { seq: s.seq, visible, timedOut: s.visible && !visible, code: s.code, label: s.label, expiresInMs: visible ? s.expiresAt - now : 0, updatedAt: s.updatedAt };
}
