import type { Moment, MomentEntry } from "../src/moments/types";

// Demo fixture: an event chapter. The event happens in one place, so the
// answer does not depend on where the viewer is. The event and organiser are
// invented. No date, ticket price or remaining tickets are stated: those are
// only ever read on the organiser's own page.

export const EVENT_MOMENT: Moment = {
  id: "demo-event-0001",
  version: 1,
  status: "active",
  label: "Harbor Lantern Night",
  action: "visit_featured",
  local: false,
  campaign: { title: "Best Small Festivals of the Coast", creator: "Demo creator" },
  timeRange: { startSec: 260, endSec: 305 },
  subject: { canonical: "Harbor Lantern Night", aliases: ["harbor lantern festival"] },
  originalReference: { name: "Harbor Lantern Night", where: "Port Alder waterfront", note: "The festival shown in this chapter, filmed at an earlier year's edition (an invented sample)." },
  evergreen: { label: "Watch the full festival guide", url: "https://example.com/festival-video" },
  synthetic: true,
  markets: {},
  results: [
    {
      id: "ev-lantern", type: "event", match: "exact",
      name: "Harbor Lantern Night",
      item: { name: "This year's edition", detail: "The video shows an earlier year. The organiser sets each year's date and ticket release, so read them on the organiser's page. We do not list a date we have not confirmed." },
      source: "Sample organiser page (demo)", verifiedOn: "2026-12-04", timeZone: "America/Los_Angeles",
      photo: { kind: "illustration", palette: ["#2b2d42", "#ef8354"] },
      actions: { book: "demo:the organiser's ticket page", site: "demo:the organiser's page" },
      actionLabels: { book: "See dates and tickets", site: "Organiser's page" },
      synthetic: true,
    },
  ],
};

export const EVENT_ENTRIES: Record<string, MomentEntry> = {
  EVTtv1: { kind: "moment", momentId: EVENT_MOMENT.id, entryId: "demo-event-0001-video", entry: "video" },
  EVTds1: { kind: "moment", momentId: EVENT_MOMENT.id, entryId: "demo-event-0001-description", entry: "description" },
};
