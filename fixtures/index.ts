import type { Moment, MomentEntry } from "../src/moments/types";
import { BOOKING_ENTRIES, BOOKING_MOMENT } from "./booking";
import { DIY_ENTRIES, DIY_MOMENT } from "./diy";
import { DUMPLING_ENTRIES, DUMPLING_MOMENT } from "./dumplings";
import { EVENT_ENTRIES, EVENT_MOMENT } from "./event";
import { SPONSORED_ENTRIES, SPONSORED_MOMENT } from "./sponsored";
import { ITALY_ENTRIES, ITALY_MOMENT } from "./italy";

export interface Fixture { moment: Moment; entries: Record<string, MomentEntry>; cardHint: string }

/** Five demos and the sponsor-label demo, one engine. */
export const FIXTURES: Record<string, Fixture> = {
  dumplings: { moment: DUMPLING_MOMENT, entries: DUMPLING_ENTRIES, cardHint: "Scan to find it near you" },
  italy: { moment: ITALY_MOMENT, entries: ITALY_ENTRIES, cardHint: "Scan to plan this leg" },
  booking: { moment: BOOKING_MOMENT, entries: BOOKING_ENTRIES, cardHint: "Scan to book a class" },
  event: { moment: EVENT_MOMENT, entries: EVENT_ENTRIES, cardHint: "Scan for dates and tickets" },
  sponsored: { moment: SPONSORED_MOMENT, entries: SPONSORED_ENTRIES, cardHint: "Scan to find it near you" },
  diy: { moment: DIY_MOMENT, entries: DIY_ENTRIES, cardHint: "Scan for tools and steps" },
};
