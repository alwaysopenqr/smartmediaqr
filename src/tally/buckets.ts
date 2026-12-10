// Hourly counts of what the scan Worker served, kept per campaign.
// A bucket holds a count and the coarse fields below. No IP address, no
// precise location, no visitor id: nothing here can point at one person's
// request beyond "one request of this kind in this hour".
import type { ScanEvent } from "../lib/metrics";

export interface TallyPoint {
  code: string;
  placementId: string;
  event: "scan" | "action";
  /** Empty for an ordinary placement (a web address or stored page). */
  momentId: string;
  entry: "video" | "description" | "";
  market: string;
  marketHow: string;
  view: string;
  action: string;
  bot: boolean;
  /** A staging simulation (?at= or ?geo=). Never counted as a visit. */
  preview: boolean;
}
export interface TallyRow extends TallyPoint { hour: string; n: number }

export const TALLY = { maxRowsPerCampaign: 50_000, maxReadDays: 92, maxMinuteRows: 200_000, minuteDays: 35 };
/** Per-minute requests for one code (people only: no automated requests, no simulations), kept 35 days for the airing comparison. */
export interface MinuteRows { since: string | null; rows: { minute: string; code: string; n: number }[] }
/** The UTC minute, e.g. "2026-12-10T18:05". Its first 13 characters are the hour bucket. */
export const minuteOf = (at: Date): string => at.toISOString().slice(0, 16);
export const countsAsVisit = (p: TallyPoint) => p.event === "scan" && !p.bot && !p.preview;
const FIELDS = ["code", "placementId", "event", "momentId", "entry", "market", "marketHow", "view", "action", "bot", "preview"] as const;

/** The UTC hour a moment in time falls in, e.g. "2026-12-10T18". */
export const hourOf = (at: Date): string => at.toISOString().slice(0, 13);
const clip = (v: unknown, max = 64) => String(v ?? "").replace(/[^\w .:@/-]/g, "").slice(0, max);

/** A stable key for one bucket. Free text is clipped, so a hostile URL cannot grow the store. */
export function bucketKey(p: TallyPoint): string {
  return JSON.stringify([clip(p.code, 12), clip(p.placementId, 40), p.event === "action" ? "action" : "scan", clip(p.momentId), p.entry === "video" || p.entry === "description" ? p.entry : "", clip(p.market, 40), clip(p.marketHow, 16), clip(p.view, 16), clip(p.action, 24), p.bot ? 1 : 0, p.preview ? 1 : 0]);
}
export function parseKey(hour: string, key: string, n: number): TallyRow | null {
  try {
    const a = JSON.parse(key) as unknown[];
    if (!Array.isArray(a) || a.length !== FIELDS.length) return null;
    return { hour, n, code: String(a[0]), placementId: String(a[1]), event: a[2] === "action" ? "action" : "scan", momentId: String(a[3]), entry: a[4] as TallyRow["entry"], market: String(a[5]), marketHow: String(a[6]), view: String(a[7]), action: String(a[8]), bot: a[9] === 1, preview: a[10] === 1 };
  } catch { return null; }
}

/** Bucket rows as weighted events for `summarize`. */
export function toScanEvents(rows: TallyRow[]): ScanEvent[] {
  return rows.map((r) => ({
    event: r.event, momentId: r.momentId, entry: r.entry, market: r.market,
    marketHow: r.marketHow as ScanEvent["marketHow"], view: r.view as ScanEvent["view"],
    resultId: "", ...(r.action ? { action: r.action } : {}), bot: r.bot, preview: r.preview, at: `${r.hour}:00:00.000Z`, n: r.n,
  }));
}

/** The in-memory form of the store, used by tests and by the object's own logic. */
export class MemoryTally {
  private rows = new Map<string, number>();
  private fine = new Map<string, number>();
  private since: string | null = null;
  dropped = 0;
  /** `at` is a UTC minute (or just an hour, in older callers). */
  add(at: string, p: TallyPoint): void {
    const hour = at.slice(0, 13);
    if (countsAsVisit(p)) {
      this.since ??= at;
      const fk = `${at}\n${p.code}`;
      if (this.fine.has(fk) || this.fine.size < TALLY.maxMinuteRows) this.fine.set(fk, (this.fine.get(fk) ?? 0) + 1);
    }
    const k = `${hour}\n${bucketKey(p)}`;
    if (!this.rows.has(k) && this.rows.size >= TALLY.maxRowsPerCampaign) { this.dropped++; return; }
    this.rows.set(k, (this.rows.get(k) ?? 0) + 1);
  }
  read(sinceHour: string): TallyRow[] {
    const out: TallyRow[] = [];
    for (const [k, n] of this.rows) { const [hour, key] = k.split("\n") as [string, string]; if (hour >= sinceHour) { const r = parseKey(hour, key, n); if (r) out.push(r); } }
    return out.sort((a, b) => a.hour.localeCompare(b.hour));
  }
  readMinutes(sinceMinute: string): MinuteRows {
    const rows = [...this.fine].map(([k, n]) => { const [minute, code] = k.split("\n") as [string, string]; return { minute, code, n }; }).filter((r) => r.minute >= sinceMinute);
    return { since: this.since, rows: rows.sort((a, b) => a.minute.localeCompare(b.minute)) };
  }
}
