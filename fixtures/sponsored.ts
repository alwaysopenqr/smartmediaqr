import type { Moment, MomentEntry } from "../src/moments/types";
import { DUMPLING_MOMENT } from "./dumplings";

// Demo fixture for the labelled Sponsored section. The same invented dumpling
// results as the main demo, plus one invented paid placement in Irvine. It
// has its own moment id and codes, so the main demo never carries an ad.
// No sponsor exists and no money moves: this only shows how one would look.

export const SPONSORED_MOMENT: Moment = {
  ...DUMPLING_MOMENT,
  id: "demo-xlb-spon-0001",
  label: "Soup dumplings near you (sponsor demo)",
  sponsored: {
    disclosure: "The creator of this video was paid by Harbor Tea Bar for this placement (an invented sample).",
    markets: {
      irvine: [{
        id: "ad-harbor-tea", name: "Harbor Tea Bar", branch: "Irvine", type: "place", match: "close", matchLabel: "Tea, not dumplings",
        item: { name: "Oolong flight", detail: "Three small pots.", price: "$9.00" },
        source: "Sample menu (demo)", verifiedOn: "2026-12-03", timeZone: "America/Los_Angeles",
        hours: Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [d, [["10:00", "20:00"]]])),
        photo: { kind: "illustration", palette: ["#4a5d4e", "#b9c8ac"] },
        actions: { menu: "demo:the menu", directions: "demo:directions" }, synthetic: true,
      }],
    },
  },
};

export const SPONSORED_ENTRIES: Record<string, MomentEntry> = {
  SPNtv1: { kind: "moment", momentId: SPONSORED_MOMENT.id, entryId: "demo-xlb-spon-0001-video", entry: "video" },
  SPNds1: { kind: "moment", momentId: SPONSORED_MOMENT.id, entryId: "demo-xlb-spon-0001-description", entry: "description" },
};
