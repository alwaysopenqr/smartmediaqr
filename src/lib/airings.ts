// TV airing logs and what happened after each airing.
// The comparison is deliberately modest: requests in the minutes after an
// airing against the same codes' usual rate in the hour before it. A rise
// after an airing is consistent with the spot; it is not proof the spot caused it.
import { InputError } from "./domain";

export interface Airing { station: string; airedAt: string; spotSeconds: number | null; /** The zone the log was written in. */ zone?: string }
/** A saved airing. */
export interface AiringRow { id: string; account_id: string; campaign_id: string; station: string; aired_at: string; spot_seconds: number | null; zone: string; created_by: string | null; created_at: string }
/** One minute of non-automated requests for one code. `minute` is UTC, e.g. "2026-12-10T18:05". */
export interface MinuteRow { minute: string; code: string; n: number }

export const AIRINGS = { maxRows: 2000, maxBytes: 200_000, afterMinutes: 10, beforeMinutes: 60, minBaselineMinutes: 30 };
export const AIRING_ZONES = ["America/Los_Angeles", "America/Denver", "America/Phoenix", "America/Chicago", "America/New_York", "America/Anchorage", "Pacific/Honolulu", "UTC"] as const;

/** Minutes east of UTC for a zone at an instant. */
function offsetMinutes(zone: string, at: Date): number {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(at).map((x) => [x.type, x.value]));
  return Math.round((Date.UTC(+p.year!, +p.month! - 1, +p.day!, +p.hour!, +p.minute!, +p.second!) - at.getTime()) / 60_000);
}
/** A wall-clock time in a zone, as an instant. A time skipped by daylight saving is refused; a repeated one takes the first. */
export function zonedToUtc(y: number, mo: number, d: number, h: number, mi: number, s: number, zone: string): Date | null {
  const wall = Date.UTC(y, mo - 1, d, h, mi, s);
  const candidates = [...new Set([offsetMinutes(zone, new Date(wall - 14 * 3_600_000)), offsetMinutes(zone, new Date(wall + 14 * 3_600_000))])]
    .map((off) => new Date(wall - off * 60_000)).filter((t) => offsetMinutes(zone, t) === Math.round((wall - t.getTime()) / 60_000));
  return candidates.sort((a, b) => a.getTime() - b.getTime())[0] ?? null;
}
/** The local hour (0-23) and weekday of an instant in a zone. */
export function localParts(at: Date, zone: string): { hour: number; minute: number; weekday: string; label: string } {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", weekday: "short", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }).formatToParts(at);
  const p = Object.fromEntries(f.map((x) => [x.type, x.value]));
  const h = +p.hour!, m = +p.minute!;
  return { hour: h, minute: m, weekday: p.weekday!, label: `${p.weekday} ${p.month} ${p.day}, ${h % 12 || 12}:${p.minute} ${h < 12 ? "AM" : "PM"}` };
}
/** The calendar date ("2026-12-10") of an instant in a zone. */
export function localDate(at: Date, zone: string): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(at).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}
/** A zone name the runtime knows, or "UTC". */
export function safeZone(zone: unknown): string {
  if (typeof zone !== "string" || !/^[A-Za-z_]+(\/[A-Za-z0-9_+-]+){0,2}$/.test(zone) || zone.length > 40) return "UTC";
  try { new Intl.DateTimeFormat("en-US", { timeZone: zone }); return zone; } catch { return "UTC"; }
}
/** Broadcast dayparts by local hour. */
export function daypart(hour: number): string {
  return hour < 5 ? "Overnight" : hour < 9 ? "Early morning" : hour < 16 ? "Daytime" : hour < 19 ? "Early fringe" : hour < 23 ? "Prime" : "Late";
}

/** Splits on commas and tabs, or on `only` when the file is known to use one of them. */
export function splitCsvLine(line: string, only?: "," | "\t"): string[] {
  const out: string[] = []; let cur = "", quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    if (quoted) { if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') quoted = false; else cur += c; }
    else if (c === '"') quoted = true; else if (only ? c === only : c === "," || c === "\t") { out.push(cur); cur = ""; } else cur += c;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}
const HEAD = { station: /^(station|network|channel|call ?letters)$/i, date: /^(date|air ?date)$/i, time: /^(time|air ?time|aired|aired ?at|airtime|date ?time|datetime|timestamp)$/i, length: /^(length|spot ?length|duration|seconds|len)$/i };
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

function parseWhen(text: string, zone: string): Date | null {
  const t = text.trim().replace(/\s+/g, " ");
  // An explicit offset or Z wins over the chosen zone.
  if (/^\d{4}-\d\d-\d\d[T ]\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:?\d\d)$/i.test(t)) { const d = new Date(t.replace(" ", "T")); return Number.isNaN(d.getTime()) ? null : d; }
  let y = 0, mo = 0, d = 0, rest = "";
  let m = /^(\d{4})-(\d\d?)-(\d\d?)[T ](.+)$/.exec(t);
  if (m) { y = +m[1]!; mo = +m[2]!; d = +m[3]!; rest = m[4]!; }
  else if ((m = /^(\d\d?)\/(\d\d?)\/(\d{4}|\d\d),? (.+)$/.exec(t))) { mo = +m[1]!; d = +m[2]!; y = +m[3]! < 100 ? 2000 + +m[3]! : +m[3]!; rest = m[4]!; }
  else if ((m = /^([A-Za-z]{3})[a-z]* (\d\d?),? (\d{4}),? (.+)$/.exec(t))) { mo = MONTHS.indexOf(m[1]!.toLowerCase()) + 1; d = +m[2]!; y = +m[3]!; rest = m[4]!; }
  else return null;
  const tm = /^(\d\d?):(\d\d)(?::(\d\d))? ?([AaPp])?\.?[Mm]?\.?$/.exec(rest);
  if (!tm || !mo) return null;
  let h = +tm[1]!; const mi = +tm[2]!, s = +(tm[3] ?? 0), ap = tm[4]?.toLowerCase();
  if (ap) { if (h < 1 || h > 12) return null; h = (h % 12) + (ap === "p" ? 12 : 0); }
  if (h > 23 || mi > 59 || s > 59 || mo > 12 || d < 1 || d > 31 || y < 2000 || y > 2100) return null;
  if (new Date(Date.UTC(y, mo - 1, d)).getUTCDate() !== d) return null;
  return zonedToUtc(y, mo, d, h, mi, s, zone);
}
function parseLength(text: string): number | null {
  const m = /^:?(\d{1,3}) ?(s|sec|secs|seconds)?$/i.exec(text.trim());
  const n = m ? +m[1]! : NaN;
  return n >= 5 && n <= 300 ? n : null;
}

/**
 * Reads an airing log: one row per airing with a station, an air time and
 * optionally a spot length. Times with no offset are read in `zone`. Every
 * problem is reported with its row number, and nothing is saved unless the
 * whole file reads cleanly.
 */
export function parseAiringLog(text: string, zone: string): Airing[] {
  if (!(AIRING_ZONES as readonly string[]).includes(zone)) throw new InputError("Choose the time zone the log's times are in.");
  if (typeof text !== "string" || !text.trim()) throw new InputError("Paste the airing log or choose a file.");
  if (text.length > AIRINGS.maxBytes) throw new InputError("That log is too large. Upload up to 2,000 airings at a time.");
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const head = splitCsvLine(lines[0]!);
  const col = { station: head.findIndex((h) => HEAD.station.test(h)), date: head.findIndex((h) => HEAD.date.test(h)), time: head.findIndex((h) => HEAD.time.test(h)), length: head.findIndex((h) => HEAD.length.test(h)) };
  if (col.station < 0 || col.time < 0) throw new InputError('The first row must name the columns. It needs "station" and "airtime" (and may have "date" and "length").');
  const rows = lines.slice(1);
  if (!rows.length) throw new InputError("The log has a header but no airings.");
  if (rows.length > AIRINGS.maxRows) throw new InputError("That log has more than 2,000 airings. Split it and upload each part.");
  const out: Airing[] = [], problems: string[] = [], seen = new Set<string>();
  rows.forEach((line, i) => {
    const cells = splitCsvLine(line), n = i + 2;
    const station = (cells[col.station] ?? "").slice(0, 60);
    const whenText = col.date >= 0 ? `${cells[col.date] ?? ""} ${cells[col.time] ?? ""}` : cells[col.time] ?? "";
    const when = parseWhen(whenText, zone);
    const lengthText = col.length >= 0 ? cells[col.length] ?? "" : "";
    const spot = lengthText ? parseLength(lengthText) : null;
    if (!station) problems.push(`Row ${n}: the station is missing.`);
    else if (!when) problems.push(`Row ${n}: "${whenText.slice(0, 40)}" is not a time this can read. Use 2026-12-10 18:05 or 12/10/2026 6:05 PM.`);
    else if (lengthText && spot == null) problems.push(`Row ${n}: "${lengthText.slice(0, 20)}" is not a spot length in seconds.`);
    else {
      const airedAt = when.toISOString(), key = `${station.toLowerCase()}|${airedAt}`;
      if (!seen.has(key)) { seen.add(key); out.push({ station, airedAt, spotSeconds: spot }); }
    }
  });
  if (problems.length) throw new InputError(`${problems.slice(0, 5).join(" ")}${problems.length > 5 ? ` And ${problems.length - 5} more.` : ""} Nothing was saved.`);
  return out.sort((a, b) => a.airedAt.localeCompare(b.airedAt));
}

export interface AiringResult {
  station: string; airedAt: string; spotSeconds: number | null;
  /** Local time in the log's zone, for display. */
  local: string; daypart: string;
  /** Requests in the minutes after the airing, on the codes that belong to its station. */
  after: number;
  /** What the hour before would predict for the same number of minutes. Null when there is too little data before. */
  expected: number | null;
  /** after − expected, never below zero. Null when it cannot be judged. */
  lift: number | null;
  /** Why this airing could not be judged, in words. */
  note?: string;
}
export interface LiftReport {
  afterMinutes: number;
  airings: AiringResult[];
  byStation: { station: string; airings: number; judged: number; after: number; lift: number }[];
  byDaypart: { daypart: string; airings: number; judged: number; after: number; lift: number }[];
}
const minuteOf = (ms: number) => new Date(ms).toISOString().slice(0, 16);

/**
 * For each airing: requests in the next 10 minutes on its station's codes,
 * against the rate in the 60 minutes before. An airing is not judged when
 * the counts do not reach back far enough, when its window has not finished,
 * or when another airing on the same station falls inside the hour before
 * (its own rise would be mistaken for the usual rate).
 */
export function airingLift(airings: Airing[], minutes: MinuteRow[], codesByStation: (station: string) => string[], opts: { zone: string; now: Date; countingSince: string | null }): LiftReport {
  const perCode = new Map<string, Map<string, number>>();
  for (const r of minutes) { if (!perCode.has(r.code)) perCode.set(r.code, new Map()); perCode.get(r.code)!.set(r.minute, r.n); }
  const sum = (codes: string[], fromMs: number, mins: number) => { let n = 0; for (let i = 0; i < mins; i++) { const k = minuteOf(fromMs + i * 60_000); for (const c of codes) n += perCode.get(c)?.get(k) ?? 0; } return n; };
  const sorted = airings.slice().sort((a, b) => a.airedAt.localeCompare(b.airedAt));
  const results: AiringResult[] = sorted.map((a) => {
    const t = Math.floor(Date.parse(a.airedAt) / 60_000) * 60_000, lp = localParts(new Date(t), a.zone ?? opts.zone);
    const base: AiringResult = { station: a.station, airedAt: a.airedAt, spotSeconds: a.spotSeconds, local: lp.label, daypart: daypart(lp.hour), after: 0, expected: null, lift: null };
    const codes = codesByStation(a.station);
    if (!codes.length) return { ...base, note: "No TV placement in this campaign names this station." };
    if (t + AIRINGS.afterMinutes * 60_000 > opts.now.getTime()) return { ...base, note: "Too recent: the 10 minutes after it have not finished." };
    const since = opts.countingSince ? Date.parse(opts.countingSince) : NaN;
    if (Number.isNaN(since) || since > t) return { ...base, note: "Before counting began for this campaign." };
    const after = sum(codes, t, AIRINGS.afterMinutes);
    const beforeMins = Math.min(AIRINGS.beforeMinutes, Math.floor((t - since) / 60_000));
    if (beforeMins < AIRINGS.minBaselineMinutes) return { ...base, after, note: "Not enough counting before it to compare." };
    const crowded = sorted.some((o) => o !== a && o.station.toLowerCase() === a.station.toLowerCase() && Date.parse(o.airedAt) < t && Date.parse(o.airedAt) > t - (beforeMins + AIRINGS.afterMinutes) * 60_000);
    if (crowded) return { ...base, after, note: "Another airing on this station ran in the hour before, so there is no clean comparison." };
    const expected = Math.round((sum(codes, t - beforeMins * 60_000, beforeMins) / beforeMins) * AIRINGS.afterMinutes * 10) / 10;
    return { ...base, after, expected, lift: Math.max(0, Math.round((after - expected) * 10) / 10) };
  });
  const group = <K extends "station" | "daypart">(key: K) => {
    const m = new Map<string, { airings: number; judged: number; after: number; lift: number }>();
    for (const r of results) { const g = m.get(r[key]) ?? { airings: 0, judged: 0, after: 0, lift: 0 }; g.airings++; g.after += r.after; if (r.lift != null) { g.judged++; g.lift = Math.round((g.lift + r.lift) * 10) / 10; } m.set(r[key], g); }
    return [...m].map(([k, g]) => ({ [key]: k, ...g })).sort((a, b) => b.lift - a.lift || b.after - a.after) as never;
  };
  return { afterMinutes: AIRINGS.afterMinutes, airings: results, byStation: group("station"), byDaypart: group("daypart") };
}
