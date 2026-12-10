import type { Moment, MomentEntry, Result } from "../src/moments/types";

// Demo fixture. Every business, menu, price and opening time here is
// invented. Real places replace these only with authorised menus and photos.

const everyDay = (open: string, close: string) => Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [d, [[open, close]]])) as Result["hours"];
const sample = (r: Omit<Result, "synthetic" | "source" | "photo" | "match"> & { palette: [string, string]; match?: Result["match"] }): Result => {
  const { palette, ...rest } = r;
  return { match: "exact", source: "Sample menu (demo)", photo: { kind: "illustration", palette }, synthetic: true, ...rest };
};

export const DUMPLING_MOMENT: Moment = {
  id: "demo-xlb-0001",
  version: 1,
  status: "active",
  label: "Soup dumplings near you",
  action: "find_nearby",
  local: true,
  campaign: { title: "Shanghai Soup Dumpling Crawl", creator: "Demo creator" },
  timeRange: { startSec: 134, endSec: 171 },
  subject: { canonical: "Soup dumplings", aliases: ["xiao long bao", "XLB", "小笼包"] },
  originalReference: { name: "Old Lane Soup Dumpling Shop", where: "Shanghai", note: "The shop shown in this chapter of the video (an invented sample)." },
  evergreen: { label: "Watch the full dumpling crawl", url: "https://example.com/full-video" },
  deal: { text: "Viewers got a free tea with any soup dumpling order.", startsAt: "2026-11-01T08:00:00Z", endsAt: "2026-11-30T08:00:00Z" },
  synthetic: true,
  markets: {
    irvine: [
      sample({ id: "irv-lantern", name: "Lantern & Steam", branch: "Irvine", item: { name: "Pork soup dumplings (xiao long bao)", detail: "Eight per basket, steamed to order.", price: "$11.50" }, verifiedOn: "2026-12-03", timeZone: "America/Los_Angeles", hours: everyDay("11:00", "21:00"), distanceKm: 2.1, palette: ["#b4532a", "#e0a458"], actions: { directions: "demo:directions", menu: "demo:the menu" } }),
      sample({ id: "irv-jade", name: "Jade Steam House", branch: "Tustin", item: { name: "Crab and pork soup dumplings", detail: "Six per basket.", price: "$13.00" }, verifiedOn: "2026-11-28", timeZone: "America/Los_Angeles", hours: everyDay("17:00", "22:00"), distanceKm: 6.4, palette: ["#2f6f5e", "#9cc5a1"], actions: { menu: "demo:the menu", directions: "demo:directions" } }),
      sample({ id: "irv-golden", name: "Golden Basket Kitchen", branch: "Costa Mesa", item: { name: "Soup dumplings" }, itemRemovedOn: "2026-11-18", verifiedOn: "2026-11-18", timeZone: "America/Los_Angeles", hours: everyDay("11:00", "21:00"), distanceKm: 3.0, palette: ["#555", "#999"], actions: { menu: "demo:the menu" } }),
    ],
    seattle: [
      sample({ id: "sea-pike", name: "Pike Street Dumpling Co.", branch: "Downtown Seattle", item: { name: "Classic xiao long bao", detail: "Ten per basket, pork and ginger.", price: "$14.00" }, verifiedOn: "2026-12-05", timeZone: "America/Los_Angeles", hours: everyDay("11:00", "20:00"), pickup: true, distanceKm: 1.2, palette: ["#28536b", "#7ea8be"], actions: { order: "demo:pickup ordering", directions: "demo:directions", menu: "demo:the menu" } }),
      sample({ id: "sea-rainier", name: "Rainier Bao Bar", branch: "Bellevue", item: { name: "Soup dumplings, pork", detail: "Six per basket.", price: "$10.00" }, verifiedOn: "2026-11-30", timeZone: "America/Los_Angeles", hours: everyDay("11:30", "21:00"), distanceKm: 12.5, palette: ["#6b4e71", "#c2a5cf"], actions: { directions: "demo:directions", menu: "demo:the menu" } }),
    ],
    chicago: [
      sample({ id: "chi-northloop", name: "North Loop Bao House", branch: "River North, Chicago", item: { name: "Shanghai soup dumplings", detail: "Eight per basket. Dinner service only.", price: "$12.00" }, verifiedOn: "2026-12-01", timeZone: "America/Chicago", hours: { 0: [["17:00", "22:00"]], 2: [["17:00", "22:00"]], 3: [["17:00", "22:00"]], 4: [["17:00", "22:00"]], 5: [["17:00", "23:00"]], 6: [["17:00", "23:00"]] }, distanceKm: 1.8, palette: ["#7a2e2e", "#d98f6c"], actions: { menu: "demo:the menu", directions: "demo:directions" } }),
    ],
    // A supported city with no verified match: the page says so and never guesses.
    denver: [],
  },
};

/** The same moment, reached two ways. The codes are permanent and counted apart. */
export const DUMPLING_ENTRIES: Record<string, MomentEntry> = {
  XLBtv1: { kind: "moment", momentId: DUMPLING_MOMENT.id, entryId: "demo-xlb-0001-video", entry: "video" },
  XLBds1: { kind: "moment", momentId: DUMPLING_MOMENT.id, entryId: "demo-xlb-0001-description", entry: "description" },
};

/** Saturday 12:30 PM in Irvine and Seattle, 2:30 PM in Chicago: one open, one taking pickup, one closed until 5 PM. */
export const DEMO_AT = "2026-12-12T20:30:00Z";
