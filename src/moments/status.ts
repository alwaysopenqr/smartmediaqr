import type { Deal, DealState, WeeklyHours } from "./types";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** Weekday and minutes after midnight in a time zone. */
export function localClock(at: Date, timeZone: string): { day: number; minutes: number } {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "long", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(at);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return { day: DAYS.indexOf(get("weekday")), minutes: Number(get("hour")) * 60 + Number(get("minute")) };
}

const toMin = (hhmm: string) => { const [h, m] = hhmm.split(":").map(Number); return (h ?? 0) * 60 + (m ?? 0); };
export function clockLabel(minutes: number): string {
  const h = Math.floor(minutes / 60) % 24, m = minutes % 60;
  return `${h % 12 === 0 ? 12 : h % 12}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h < 12 ? "AM" : "PM"}`;
}

export type OpenStatus =
  | { state: "open"; closesAt: string }
  | { state: "closed"; opens?: string } // opens: "5 PM today", "11 AM tomorrow", "11 AM Tuesday"
  | { state: "unknown" };

/** Open or closed right now, from verified weekly hours. No hours means unknown, never a guess. */
export function openStatus(hours: WeeklyHours | undefined, timeZone: string, at: Date): OpenStatus {
  if (!hours) return { state: "unknown" };
  let clock: { day: number; minutes: number };
  try { clock = localClock(at, timeZone); } catch { return { state: "unknown" }; }
  const today = hours[clock.day as 0] ?? [];
  for (const [open, close] of today) {
    if (clock.minutes >= toMin(open) && clock.minutes < toMin(close)) return { state: "open", closesAt: clockLabel(toMin(close)) };
  }
  for (let ahead = 0; ahead < 8; ahead++) {
    const day = (clock.day + ahead) % 7;
    const next = (hours[day as 0] ?? []).map(([o]) => toMin(o)).filter((o) => ahead > 0 || o > clock.minutes).sort((a, b) => a - b)[0];
    if (next !== undefined) {
      const when = ahead === 0 ? "today" : ahead === 1 ? "tomorrow" : DAYS[day]!;
      return { state: "closed", opens: `${clockLabel(next)} ${when}` };
    }
  }
  return { state: "closed" };
}

/** The six deal states, kept apart. Dates that cannot be read mean unknown. */
export function dealState(deal: Deal, at: Date): DealState {
  if (deal.state === "paused") return "paused";
  const start = deal.startsAt ? Date.parse(deal.startsAt) : null;
  const end = deal.endsAt ? Date.parse(deal.endsAt) : null;
  if ((start !== null && Number.isNaN(start)) || (end !== null && Number.isNaN(end))) return "unknown";
  if (end !== null && at.getTime() >= end) return "ended";
  if (deal.state === "sold_out") return "sold_out";
  if (start !== null && at.getTime() < start) return "not_started";
  if (start === null && end === null) return "unknown";
  return "active";
}

export function dayLabel(iso: string, timeZone = "UTC"): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  return new Intl.DateTimeFormat("en-US", { timeZone, month: "short", day: "numeric", year: "numeric" }).format(new Date(t));
}
