import type { Moment, MomentEntry, Result } from "../src/moments/types";

// Demo fixture: a local booking chapter. Every studio, class, price and
// opening time is invented. No open seats or class times are stated: those
// are only ever read on the studio's own booking page.

const days = (ds: number[], open: string, close: string) => Object.fromEntries(ds.map((d) => [d, [[open, close]]])) as Result["hours"];
const studio = (r: Omit<Result, "synthetic" | "source" | "photo" | "match"> & { palette: [string, string] }): Result => {
  const { palette, ...rest } = r;
  return { match: "exact", source: "Sample class list (demo)", photo: { kind: "illustration", palette }, synthetic: true, ...rest };
};

export const BOOKING_MOMENT: Moment = {
  id: "demo-book-0001",
  version: 1,
  status: "active",
  label: "Beginner wheel-throwing class",
  action: "book",
  local: true,
  campaign: { title: "I Tried Pottery for 30 Days", creator: "Demo creator" },
  timeRange: { startSec: 95, endSec: 140 },
  subject: { canonical: "Beginner wheel-throwing class", aliases: ["intro to the pottery wheel", "wheel throwing for beginners"] },
  originalReference: { name: "Kiln Street Studio", where: "Portland", note: "The studio shown in this chapter (an invented sample)." },
  evergreen: { label: "Watch the full 30 days", url: "https://example.com/pottery-video" },
  synthetic: true,
  markets: {
    irvine: [
      studio({ id: "bk-irv-clayroom", name: "The Clay Room", branch: "Irvine", item: { name: "Intro to the wheel, one session", detail: "Two hours, clay and firing included. Open seats are on the studio's booking page.", price: "$65" }, verifiedOn: "2026-12-02", timeZone: "America/Los_Angeles", hours: days([2, 3, 4, 5, 6], "10:00", "20:00"), distanceKm: 3.4, palette: ["#7b5e57", "#d9b99b"], actions: { book: "demo:the studio's booking page", directions: "demo:directions" } }),
    ],
    seattle: [
      studio({ id: "bk-sea-fremont", name: "Fremont Mud Works", branch: "Fremont, Seattle", item: { name: "Wheel throwing for beginners", detail: "A four-week course. Start dates are on the studio's booking page.", price: "$180" }, verifiedOn: "2026-11-29", timeZone: "America/Los_Angeles", hours: days([0, 3, 4, 5, 6], "11:00", "19:00"), distanceKm: 5.0, palette: ["#3d5a80", "#98c1d9"], actions: { book: "demo:the studio's booking page", site: "demo:the studio's site" } }),
    ],
    // Supported cities with no verified class: the page says so and never guesses.
    chicago: [],
    denver: [],
  },
};

export const BOOKING_ENTRIES: Record<string, MomentEntry> = {
  BKGtv1: { kind: "moment", momentId: BOOKING_MOMENT.id, entryId: "demo-book-0001-video", entry: "video" },
  BKGds1: { kind: "moment", momentId: BOOKING_MOMENT.id, entryId: "demo-book-0001-description", entry: "description" },
};
