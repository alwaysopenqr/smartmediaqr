// Supported markets and how a visitor lands in one. An explicit choice wins;
// otherwise the edge's coarse estimate (city, region, TV market) picks a
// market. No precise location is needed or kept, and no IP address is read.

export interface Market { id: string; name: string; region: string; cities: string[]; dma?: string }

export const MARKETS: Market[] = [
  { id: "irvine", name: "Irvine", region: "CA", cities: ["irvine", "tustin", "costa mesa", "newport beach", "lake forest", "santa ana", "orange", "anaheim", "fountain valley", "mission viejo", "laguna hills", "aliso viejo", "huntington beach", "garden grove", "fullerton", "laguna beach", "laguna niguel"] },
  { id: "seattle", name: "Seattle", region: "WA", cities: ["seattle", "bellevue", "redmond", "kirkland", "renton", "shoreline", "burien", "mercer island", "tukwila"], dma: "819" },
  { id: "chicago", name: "Chicago", region: "IL", cities: ["chicago", "evanston", "oak park", "cicero", "skokie", "berwyn"], dma: "602" },
  { id: "denver", name: "Denver", region: "CO", cities: ["denver", "aurora", "lakewood", "englewood", "arvada", "littleton"], dma: "751" },
];

export const marketById = (id: string | null | undefined) => MARKETS.find((m) => m.id === id) ?? null;

export interface EdgeGeo { city?: string; regionCode?: string; metroCode?: string; country?: string }

export type MarketChoice =
  | { market: Market; how: "chosen" | "estimated" }
  | { market: null; how: "unknown"; near?: string };

/**
 * A wrong guess is worse than no guess: a city has to match by name within
 * its state, or the visitor's TV market has to be one we serve whole. Los
 * Angeles shares a TV market with Orange County and is not "near Irvine".
 */
export function resolveMarket(chosen: string | null | undefined, geo: EdgeGeo): MarketChoice {
  const picked = marketById(chosen?.toLowerCase());
  if (picked) return { market: picked, how: "chosen" };
  if (geo.country && geo.country !== "US") return { market: null, how: "unknown" };
  const city = geo.city?.trim().toLowerCase();
  const region = geo.regionCode?.trim().toUpperCase();
  if (city && region) {
    const byCity = MARKETS.find((m) => m.region === region && m.cities.includes(city));
    if (byCity) return { market: byCity, how: "estimated" };
  }
  if (geo.metroCode) {
    const byDma = MARKETS.find((m) => m.dma && m.dma === String(geo.metroCode) && (!region || m.region === region));
    if (byDma) return { market: byDma, how: "estimated" };
  }
  return { market: null, how: "unknown", near: geo.city && geo.regionCode ? `${geo.city}, ${geo.regionCode}` : undefined };
}
