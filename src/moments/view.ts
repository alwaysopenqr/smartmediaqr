import { resolveMarket, type EdgeGeo, type Market, MARKETS } from "./markets";
import { dealState, openStatus, type OpenStatus } from "./status";
import type { DealState, Moment, Result } from "./types";

export interface RankedResult { result: Result; open: OpenStatus; stale: boolean }

/** Everything the page shows, decided before any HTML is written. Preview and live build the same view. */
export interface MomentView {
  moment: Moment;
  kind: "results" | "no_match" | "pick_city" | "inactive";
  market: Market | null;
  marketHow: "chosen" | "estimated" | "unknown" | "not_local";
  near?: string;
  best: RankedResult | null;
  more: RankedResult[];
  /** Places that used to offer the item and no longer do. Said plainly, never shown as matches. */
  removed: Result[];
  deal: { state: DealState; text: string; endsAt?: string; startsAt?: string } | null;
  /** Paid placements for this market, in the listed order. Empty unless switched on. Never in best or more. */
  sponsored: RankedResult[];
  /** Markets with at least one verified match, for the picker and the "wider area" step. */
  marketsWithMatches: Market[];
}

const STALE_DAYS = 90;
const availability = (r: RankedResult) => (r.open.state === "open" ? (r.result.pickup ? 0 : 1) : r.open.state === "unknown" ? 2 : 3);

/**
 * Order: exact match first, then fresh evidence, then useful right now, then
 * distance, then the order the reviewer listed them. Nothing a merchant pays
 * for is an input.
 */
export function rank(results: Result[], at: Date): RankedResult[] {
  return results
    .filter((r) => !r.itemRemovedOn)
    .map((result, listed) => ({
      result, listed,
      open: openStatus(result.hours, result.timeZone, at),
      stale: (at.getTime() - Date.parse(result.verifiedOn)) / 86_400_000 > STALE_DAYS,
    }))
    .sort((a, b) =>
      Number(a.result.match !== "exact") - Number(b.result.match !== "exact") ||
      Number(a.stale) - Number(b.stale) ||
      availability(a) - availability(b) ||
      (a.result.distanceKm ?? 1e9) - (b.result.distanceKm ?? 1e9) ||
      a.listed - b.listed) // a full tie keeps the reviewed order
    .map(({ listed: _listed, ...r }) => r);
}

function sponsoredFor(moment: Moment, marketId: string | null, organic: Result[], at: Date): RankedResult[] {
  const listed = (moment.local ? (marketId ? moment.sponsored?.markets?.[marketId] : undefined) : moment.sponsored?.results) ?? [];
  const shown = new Set(organic.map((r) => r.id));
  // A place already in the results is not repeated as an ad, and a removed item is never advertised.
  return listed.filter((r) => !r.itemRemovedOn && !shown.has(r.id)).slice(0, 2)
    .map((result) => ({ result, open: openStatus(result.hours, result.timeZone, at), stale: false }));
}

export function buildView(moment: Moment, input: { chosenCity?: string | null; geo: EdgeGeo; at: Date; sponsored?: boolean }): MomentView {
  const deal = moment.deal ? { state: dealState(moment.deal, input.at), text: moment.deal.text, endsAt: moment.deal.endsAt, startsAt: moment.deal.startsAt } : null;
  const marketsWithMatches = MARKETS.filter((m) => (moment.markets[m.id] ?? []).some((r) => !r.itemRemovedOn));
  const base = { moment, deal, marketsWithMatches, best: null, more: [], removed: [] as Result[], sponsored: [] as RankedResult[] };
  const paid = (marketId: string | null, organic: Result[]) => (input.sponsored && moment.sponsored?.disclosure ? sponsoredFor(moment, marketId, organic, input.at) : []);

  if (moment.status !== "active") return { ...base, kind: "inactive", market: null, marketHow: "not_local" };

  if (!moment.local) {
    const ranked = rank(moment.results ?? [], input.at);
    return { ...base, kind: ranked.length ? "results" : "no_match", market: null, marketHow: "not_local", best: ranked[0] ?? null, more: ranked.slice(1), removed: (moment.results ?? []).filter((r) => r.itemRemovedOn), sponsored: paid(null, moment.results ?? []) };
  }

  const choice = resolveMarket(input.chosenCity, input.geo);
  if (!choice.market) return { ...base, kind: "pick_city", market: null, marketHow: "unknown", near: choice.near };
  const all = moment.markets[choice.market.id] ?? [];
  const ranked = rank(all, input.at);
  return {
    ...base,
    kind: ranked.length ? "results" : "no_match",
    market: choice.market, marketHow: choice.how,
    best: ranked[0] ?? null, more: ranked.slice(1),
    removed: all.filter((r) => r.itemRemovedOn),
    sponsored: paid(choice.market.id, all),
  };
}
