import type { Moment, MomentEntry } from "../src/moments/types";

// Demo fixture: a build chapter. The product, its successor and the parts
// list are invented. The exact model was discontinued, so it is not offered;
// the successor is offered and labelled as a successor, never as the same tool.

export const DIY_MOMENT: Moment = {
  id: "demo-diy-0001",
  version: 1,
  status: "active",
  label: "Tools and steps for this shelf",
  action: "shop",
  local: false,
  campaign: { title: "Weekend Pocket-Hole Shelf", creator: "Demo creator" },
  timeRange: { startSec: 95, endSec: 140 },
  subject: { canonical: "TorqPro TP-18 drill", aliases: ["TP-18", "TorqPro 18 V drill"] },
  evergreen: { label: "Watch the full build", url: "https://example.com/shelf-video" },
  synthetic: true,
  markets: {},
  results: [
    {
      id: "diy-steps", type: "guide", match: "exact", synthetic: true,
      name: "Step 3: drill the pocket holes",
      item: { name: "Parts for this step", detail: "Two 1×10 pine boards, sixteen 1¼ in pocket screws, wood glue, a pocket-hole jig." },
      source: "Creator's build notes (demo)", verifiedOn: "2026-12-02", timeZone: "America/Los_Angeles",
      photo: { kind: "illustration", palette: ["#4a5d23", "#b5c689"] },
      actions: { manual: "demo:the step-by-step guide" }, actionLabels: { manual: "Open the steps" },
    },
    {
      id: "diy-tp20", type: "item", match: "close", matchLabel: "Successor model", synthetic: true,
      name: "TorqPro TP-20 cordless drill",
      item: { name: "Replaces the TP-18 used in the video", detail: "Takes the same 18 V batteries and the same chuck size, according to the maker." },
      source: "Maker's product page (demo)", verifiedOn: "2026-12-02", timeZone: "America/Los_Angeles",
      photo: { kind: "illustration", palette: ["#3b3f58", "#9aa3c7"] },
      actions: { buy: "demo:where to buy the TP-20", manual: "demo:the TP-20 manual" },
    },
    {
      id: "diy-tp18", type: "item", match: "exact", synthetic: true,
      name: "The TorqPro TP-18 shown in the video", item: { name: "TorqPro TP-18 cordless drill" },
      itemRemovedOn: "2026-08-01", removedNote: "was discontinued by its maker",
      source: "Maker's product page (demo)", verifiedOn: "2026-08-01", timeZone: "America/Los_Angeles",
      photo: { kind: "illustration", palette: ["#555555", "#999999"] }, actions: {},
    },
  ],
};

export const DIY_ENTRIES: Record<string, MomentEntry> = {
  DIYtv1: { kind: "moment", momentId: DIY_MOMENT.id, entryId: "demo-diy-0001-video", entry: "video" },
  DIYds1: { kind: "moment", momentId: DIY_MOMENT.id, entryId: "demo-diy-0001-description", entry: "description" },
};
