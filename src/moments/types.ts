// A moment: one meaningful point in a video, show or ad, and the useful next
// step it leads to. The video and the QR never change; the answer can.
// Nothing here is food-specific: a dish, a product, a train leg and a class
// are all a "subject" with reviewed "results".

export type ActionType = "find_nearby" | "visit_featured" | "shop" | "book" | "learn" | "save";
/** The publisher's switch. Paused and retired moments still answer scans with a safe fallback. */
export type MomentStatus = "active" | "paused" | "retired";
/** A deal the video advertised. Reported as it is; never swapped for another deal. */
export type DealState = "not_started" | "active" | "paused" | "sold_out" | "ended" | "unknown";

export interface Link { label: string; url: string }

export interface Deal {
  text: string;
  startsAt?: string; // ISO
  endsAt?: string; // ISO
  /** Set by the publisher when known; otherwise worked out from the dates. */
  state?: "paused" | "sold_out";
}

/** Weekly hours in the place's own time zone. Key 0 is Sunday. Times are "HH:MM", 24 hour. */
export type WeeklyHours = Partial<Record<0 | 1 | 2 | 3 | 4 | 5 | 6, [string, string][]>>;

export const ACTION_KEYS = ["menu", "directions", "order", "book", "call", "site", "buy", "manual"] as const;
export type ActionKey = (typeof ACTION_KEYS)[number];

/** One reviewed entry of the index: an exact item at an exact place. */
export interface Result {
  id: string;
  name: string;
  /** Branch or neighbourhood, so two places with one name are never confused. */
  branch?: string;
  item: { name: string; detail?: string; price?: string };
  /** "exact" is the subject itself; "close" is a clearly labelled near match. */
  match: "exact" | "close";
  /** What a close match is, in the publisher's words: "Successor model", "Compatible replacement". */
  matchLabel?: string;
  /** A place has hours; a product, a route or a guide does not, and shows no open/closed line. */
  type?: "place" | "item" | "route" | "guide" | "event";
  /** The item was verified here before and is no longer offered. Never shown as a match. */
  itemRemovedOn?: string;
  /** Said in place of the default "no longer lists" sentence, e.g. "was discontinued by its maker". */
  removedNote?: string;
  source: string;
  verifiedOn: string; // YYYY-MM-DD
  timeZone: string;
  hours?: WeeklyHours;
  /** Verified pickup ordering. Absent means not verified, not "no". */
  pickup?: boolean;
  distanceKm?: number;
  /** A real photo has an address and a description; an illustration has neither. */
  photo: { kind: "illustration" | "merchant" | "licensed"; credit?: string; palette: [string, string]; url?: string; alt?: string };
  /** The reviewer's record of why the photo may be used. Kept on the index entry; never published. */
  photoPermission?: { basis: string; recordedOn: string; recordedBy: string };
  actions: Partial<Record<ActionKey, string>>;
  /** Button text for an action when the default does not fit, e.g. "Search trains on the official site". */
  actionLabels?: Partial<Record<ActionKey, string>>;
  /** Invented for a demo. Shown on the page. */
  synthetic?: boolean;
}

export interface Moment {
  id: string; // immutable
  version: number; // bumped on every publish
  status: MomentStatus;
  label: string;
  action: ActionType;
  /** Does the answer depend on where the viewer is? A Rome to Florence leg does not. */
  local: boolean;
  campaign: { title: string; creator?: string };
  /** Where in the video, as the creator set it. A code cannot know playback time. */
  timeRange: { startSec: number; endSec: number };
  subject: { canonical: string; aliases: string[] };
  /** The place or thing actually shown in the video. Kept apart from nearby matches. */
  originalReference?: { name: string; where?: string; note?: string; url?: string; closedOn?: string };
  /** The step that outlives everything else. */
  evergreen?: Link;
  deal?: Deal;
  /** market id -> reviewed results. A market with an empty list is supported but has no verified match. */
  markets: Record<string, Result[]>;
  /** For moments that are not local. */
  results?: Result[];
  /**
   * Paid placements. Never ranked, never the main result, shown only in their
   * own labelled section and only where the scan Worker has SPONSORED on.
   * Nothing in the creator app writes this yet.
   */
  sponsored?: Sponsored;
  synthetic?: boolean;
}

export interface Sponsored {
  /** The creator's own disclosure, shown with the section. Required. */
  disclosure: string;
  markets?: Record<string, Result[]>;
  results?: Result[];
}

/** What publish stores in KV under `m:{id}`: the published snapshot only. Drafts never reach KV. */
export type PublishedMoment = Moment;

/** What a short code points to: one entry (the on-video QR or a description link) of one moment. */
export interface MomentEntry {
  kind: "moment";
  momentId: string;
  /** Stable per entry, so the QR and the chapter link are counted apart. */
  entryId?: string;
  entry: "video" | "description";
  placementId?: string;
  campaignId?: string;
  version?: number;
}

export const LIMITS = { label: 80, name: 80, text: 240, results: 12, sponsored: 2, markets: 60, momentBytes: 200_000 };
