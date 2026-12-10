import { safeCardSvg } from "../live/state";

// A timeline: which card an owned player (our web player, a kiosk, a sign)
// shows at each point of a video. The player reads its own playback clock;
// a printed or burned-in code cannot know the time, a player we control can.

export interface TimelineMoment { id: string; startSec: number; endSec: number; code: string; label: string; svg: string; width: number; height: number }
export interface Timeline {
  id: string;
  version: number;
  title: string;
  durationSec: number;
  /** After this the timeline is out of date and the player shows no card. */
  validUntil?: string;
  moments: TimelineMoment[];
}

/**
 * The moment to show at a playback time, or null. Self-contained on purpose:
 * the demo player embeds this exact function, so the page and the tests run
 * the same code. Ranges include their start and exclude their end; where two
 * overlap, the one that started later wins; an expired or malformed timeline
 * shows nothing.
 */
export function activeAt(timeline: Timeline | null | undefined, tSec: number, nowMs: number): TimelineMoment | null {
  if (!timeline || !Array.isArray(timeline.moments) || typeof tSec !== "number" || !(tSec >= 0)) return null;
  if (timeline.validUntil) {
    var until = Date.parse(timeline.validUntil);
    if (!(until > nowMs)) return null;
  }
  var best: TimelineMoment | null = null;
  for (var i = 0; i < timeline.moments.length; i++) {
    var m = timeline.moments[i]!;
    if (!m || !(m.endSec > m.startSec)) continue;
    if (tSec >= m.startSec && tSec < m.endSec && (!best || m.startSec >= best.startSec)) best = m;
  }
  return best;
}

export function validateTimeline(t: Timeline): string[] {
  const errors: string[] = [];
  if (!/^[A-Za-z0-9_-]{4,64}$/.test(t.id ?? "")) errors.push("id must be 4 to 64 letters, digits, - or _");
  if (!Number.isInteger(t.version) || t.version < 1) errors.push("version must be a positive whole number");
  if (typeof t.title !== "string" || !t.title || t.title.length > 80) errors.push("title must be 1 to 80 characters");
  if (!(t.durationSec > 0 && t.durationSec <= 6 * 3600)) errors.push("duration must be between 0 and 6 hours");
  if (t.validUntil != null && Number.isNaN(Date.parse(t.validUntil))) errors.push("validUntil is not a date");
  if (!Array.isArray(t.moments) || t.moments.length > 60) errors.push("at most 60 moments");
  for (const m of t.moments ?? []) {
    const where = `moment ${m.id}`;
    if (!/^[A-Za-z0-9_-]{4,64}$/.test(m.id ?? "")) errors.push(`${where}: id is invalid`);
    if (!(m.startSec >= 0 && m.endSec > m.startSec && m.endSec <= t.durationSec)) errors.push(`${where}: its time range must sit inside the video`);
    if (!/^[A-Za-z0-9]{4,12}$/.test(m.code ?? "")) errors.push(`${where}: code is invalid`);
    if (!safeCardSvg(m.svg)) errors.push(`${where}: the card graphic is not in the expected form`);
    if (!(m.width >= 100 && m.width <= 1200 && m.height >= 100 && m.height <= 800)) errors.push(`${where}: card size out of range`);
  }
  return errors;
}
