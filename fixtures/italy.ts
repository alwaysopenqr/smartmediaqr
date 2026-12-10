import type { Moment, MomentEntry } from "../src/moments/types";

// Demo fixture: a travel chapter. The answer does not depend on where the
// viewer is, so no location step runs. The video and creator are invented;
// the two operator links are the operators' own public sites. No departure
// times or fares are stated: those are only ever read on the operator's site.

export const ITALY_MOMENT: Moment = {
  id: "demo-italy-0001",
  version: 1,
  status: "active",
  label: "Rome to Florence by train",
  action: "book",
  local: false,
  campaign: { title: "Ten Days in Italy", creator: "Demo creator" },
  timeRange: { startSec: 412, endSec: 450 },
  subject: { canonical: "Rome to Florence train", aliases: ["Roma Termini to Firenze Santa Maria Novella"] },
  originalReference: { name: "Caffè del Binario", where: "by Roma Termini", closedOn: "2026-09-30", note: "The café shown before boarding in this chapter (an invented sample)." },
  evergreen: { label: "Watch the full Italy trip", url: "https://example.com/italy-video" },
  synthetic: true,
  markets: {},
  results: [
    {
      id: "it-trenitalia", type: "route", match: "exact",
      name: "Rome → Florence, high-speed rail",
      item: { name: "Roma Termini to Firenze Santa Maria Novella", detail: "Direct high-speed trains run on this leg. Times and fares change daily, so read them on the operator's live search." },
      source: "Operator's public route search", verifiedOn: "2026-12-01", timeZone: "Europe/Rome",
      photo: { kind: "illustration", palette: ["#1f4e5f", "#79a8a9"] },
      actions: { site: "https://www.trenitalia.com/en.html" }, actionLabels: { site: "Search today's trains" },
    },
    {
      id: "it-italo", type: "route", match: "exact",
      name: "Italo", item: { name: "Second operator on the same leg", detail: "Runs its own high-speed trains between the same two stations." },
      source: "Operator's public route search", verifiedOn: "2026-12-01", timeZone: "Europe/Rome",
      photo: { kind: "illustration", palette: ["#7a2e2e", "#d98f6c"] },
      actions: { site: "https://www.italotreno.com/en" }, actionLabels: { site: "Search Italo" },
    },
  ],
};

export const ITALY_ENTRIES: Record<string, MomentEntry> = {
  ITAtv1: { kind: "moment", momentId: ITALY_MOMENT.id, entryId: "demo-italy-0001-video", entry: "video" },
  ITAds1: { kind: "moment", momentId: ITALY_MOMENT.id, entryId: "demo-italy-0001-description", entry: "description" },
};
