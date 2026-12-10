// What the results screen is allowed to say, and how it is counted.
// Arrivals, taps and confirmed outcomes are different things and are never
// added together. An arrival is a page request, not proof of a physical scan;
// a tap is not a sale; an attributed sale is not proof the video caused it.

/** One row of the scan log (the scan Worker writes these; no IP, no precise location). */
export interface ScanEvent {
  event: "scan" | "action";
  momentId: string;
  /** Which way the visitor came: the on-video code or the description link. */
  entry: "video" | "description" | "";
  market: string;
  /** "chosen" means the visitor corrected or picked the city themselves. */
  marketHow: "chosen" | "estimated" | "unknown" | "not_local" | "";
  view: "results" | "no_match" | "pick_city" | "inactive" | "";
  resultId: string;
  action?: string;
  bot: boolean;
  /** Dashboard previews and staging simulations are never counted. */
  preview?: boolean;
  /** Optional privacy-safe key for one visitor on one day. Not collected today (owner decision pending). */
  visitorDay?: string;
  at: string;
  /** How many identical requests this row stands for (hourly buckets). Default 1. */
  n?: number;
}

export type OutcomeKind = "order" | "redemption" | "booking";
export type OutcomeStatus = "confirmed" | "cancelled" | "refunded";
/** A confirmed result reported by an authorised partner (the merchant's own system). Never inferred from taps. */
export interface Outcome {
  id: string; account_id: string; moment_id: string;
  /** The partner's own id for the order or booking. One per account. */
  external_id: string;
  kind: OutcomeKind; status: OutcomeStatus;
  entry: "video" | "description" | null; market: string | null;
  amount_cents: number | null; currency: string | null;
  /** Always true until live reporting is approved: sandbox rows are shown apart and never billed. */
  sandbox: boolean;
  occurred_at: string; reported_by_token: string; created_at: string;
}

export const SMALL_CELL = 5;
/** A count small enough to point at one person is shown as "under 5". */
export type Count = number | "<5";
const safe = (n: number): Count => (n > 0 && n < SMALL_CELL ? "<5" : n);

export interface Tally {
  /** Page requests from the on-video code. Not every one is a physical scan: a shared link looks the same. */
  qrPathArrivals: number;
  /** Page requests from the description link. */
  descriptionClicks: number;
  resultsShown: number;
  noMatchShown: number;
  cityPickerShown: number;
  /** Arrivals where the visitor chose the city themselves. */
  locationCorrections: number;
  taps: Record<string, number>;
  confirmed: number;
  reversed: number;
  /** Confirmed minus reversed. */
  netOutcomes: number;
  netAmountCents: number;
}
const empty = (): Tally => ({ qrPathArrivals: 0, descriptionClicks: 0, resultsShown: 0, noMatchShown: 0, cityPickerShown: 0, locationCorrections: 0, taps: {}, confirmed: 0, reversed: 0, netOutcomes: 0, netAmountCents: 0 });

export interface Summary {
  total: Tally;
  byEntry: Record<"video" | "description", Tally>;
  /** Per city, with small counts hidden. Totals stay exact. */
  byCity: { market: string; arrivals: Count; taps: Count; netOutcomes: Count }[];
  excluded: { bots: number; previews: number; repeats: number; duplicateOutcomes: number; unmatchedReversals: number };
  sandboxOutcomes: number;
}

const REPEAT_WINDOW_MS = 30 * 60_000;

/**
 * Counts one moment's events. Bots and previews are dropped. A repeat by the
 * same visitor-day within 30 minutes is dropped when that key exists. An
 * outcome counts once per partner id; a cancellation or refund reverses a
 * confirmed outcome and only one that exists.
 */
export function summarize(events: ScanEvent[], outcomes: Outcome[]): Summary {
  const total = empty(), byEntry = { video: empty(), description: empty() };
  const cities = new Map<string, { arrivals: number; taps: number; net: number }>();
  const city = (m: string) => { const k = m || "unknown"; if (!cities.has(k)) cities.set(k, { arrivals: 0, taps: 0, net: 0 }); return cities.get(k)!; };
  const excluded = { bots: 0, previews: 0, repeats: 0, duplicateOutcomes: 0, unmatchedReversals: 0 };
  const lastSeen = new Map<string, number>();

  for (const e of events.slice().sort((a, b) => a.at.localeCompare(b.at))) {
    const n = e.n ?? 1;
    if (e.bot) { excluded.bots += n; continue; }
    if (e.preview) { excluded.previews += n; continue; }
    if (e.visitorDay) {
      const key = `${e.visitorDay}|${e.event}|${e.entry}|${e.action ?? ""}|${e.resultId}`, t = Date.parse(e.at), prev = lastSeen.get(key);
      lastSeen.set(key, t);
      if (prev != null && t - prev < REPEAT_WINDOW_MS) { excluded.repeats++; continue; }
    }
    const tallies = [total, ...(e.entry === "video" || e.entry === "description" ? [byEntry[e.entry]] : [])];
    for (const t of tallies) {
      if (e.event === "action") { const k = e.action || "other"; t.taps[k] = (t.taps[k] ?? 0) + n; continue; }
      if (e.entry === "description") t.descriptionClicks += n; else t.qrPathArrivals += n;
      if (e.view === "results") t.resultsShown += n;
      else if (e.view === "no_match") t.noMatchShown += n;
      else if (e.view === "pick_city") t.cityPickerShown += n;
      if (e.marketHow === "chosen") t.locationCorrections += n;
    }
    if (e.event === "action") city(e.market).taps += n; else city(e.market).arrivals += n;
  }

  // Outcomes: the first confirmed row per partner id counts; a later cancel or refund reverses it once.
  const confirmed = new Map<string, Outcome>(), reversedIds = new Set<string>();
  let sandboxOutcomes = 0;
  for (const o of outcomes.slice().sort((a, b) => a.created_at.localeCompare(b.created_at))) {
    if (o.status === "confirmed") {
      if (confirmed.has(o.external_id)) { excluded.duplicateOutcomes++; continue; }
      confirmed.set(o.external_id, o);
    } else {
      if (!confirmed.has(o.external_id)) { excluded.unmatchedReversals++; continue; }
      if (reversedIds.has(o.external_id)) { excluded.duplicateOutcomes++; continue; }
      reversedIds.add(o.external_id);
    }
  }
  for (const [id, o] of confirmed) {
    const reversed = reversedIds.has(id);
    if (o.sandbox) sandboxOutcomes++;
    for (const t of [total, ...(o.entry ? [byEntry[o.entry]] : [])]) {
      t.confirmed++;
      if (reversed) t.reversed++; else { t.netOutcomes++; t.netAmountCents += o.amount_cents ?? 0; }
    }
    if (!reversed) city(o.market ?? "").net++;
  }

  return {
    total, byEntry, excluded, sandboxOutcomes,
    byCity: [...cities.entries()].sort((a, b) => b[1].arrivals - a[1].arrivals || a[0].localeCompare(b[0])).map(([market, c]) => ({ market, arrivals: safe(c.arrivals), taps: safe(c.taps), netOutcomes: safe(c.net) })),
  };
}

/** The sentences shown beside the numbers, so the screen never claims more than it knows. */
export const METRIC_NOTES = {
  arrivals: "Page requests that came through the on-video code. A shared link counts the same, so this is not a count of physical scans.",
  taps: "Taps on a button. A tap is not a sale.",
  outcomes: "Reported by the business's own system. An attributed order is not proof the video caused it.",
  sandbox: "Sandbox data: test reports only. Nothing here is billed or paid out.",
};

// ---- Commercial path: prepared, switched off ---------------------------------

export interface Plan { id: string; audience: "merchant" | "creator" | "publisher"; name: string; priceCents: number; per: "location/month" | "month" | "free"; active: false; testMode: true }
/** Offers under consideration. None is active, none charges, and creating a moment never depends on one. */
export const PLANS: Plan[] = [
  { id: "creator-free", audience: "creator", name: "Creator tools (pilot)", priceCents: 0, per: "free", active: false, testMode: true },
  { id: "merchant-location", audience: "merchant", name: "Merchant results, per location", priceCents: 3900, per: "location/month", active: false, testMode: true },
  { id: "publisher", audience: "publisher", name: "Publisher or editor workspace", priceCents: 0, per: "month", active: false, testMode: true },
];

export interface LedgerLine { outcomeId: string; kind: "attributed" | "reversal"; amountCents: number; simulated: true; note: string }
/** A simulated ledger from sandbox outcomes: what attribution would record, with no money moved and no payout owed. */
export function simulatedLedger(outcomes: Outcome[]): LedgerLine[] {
  const lines: LedgerLine[] = [], seen = new Set<string>(), reversed = new Set<string>();
  for (const o of outcomes.slice().sort((a, b) => a.created_at.localeCompare(b.created_at))) {
    if (o.status === "confirmed" && !seen.has(o.external_id)) { seen.add(o.external_id); lines.push({ outcomeId: o.external_id, kind: "attributed", amountCents: o.amount_cents ?? 0, simulated: true, note: "Simulated. No charge, no payout." }); }
    else if (o.status !== "confirmed" && seen.has(o.external_id) && !reversed.has(o.external_id)) { reversed.add(o.external_id); const first = outcomes.find((x) => x.external_id === o.external_id && x.status === "confirmed")!; lines.push({ outcomeId: o.external_id, kind: "reversal", amountCents: -(first.amount_cents ?? 0), simulated: true, note: `Simulated reversal (${o.status}).` }); }
  }
  return lines;
}
