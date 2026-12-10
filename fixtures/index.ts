import type { Moment, MomentEntry } from "../src/moments/types";
import { DIY_ENTRIES, DIY_MOMENT } from "./diy";
import { DUMPLING_ENTRIES, DUMPLING_MOMENT } from "./dumplings";
import { ITALY_ENTRIES, ITALY_MOMENT } from "./italy";

export interface Fixture { moment: Moment; entries: Record<string, MomentEntry>; cardHint: string }

/** Three demos, one engine. */
export const FIXTURES: Record<string, Fixture> = {
  dumplings: { moment: DUMPLING_MOMENT, entries: DUMPLING_ENTRIES, cardHint: "Scan to find it near you" },
  italy: { moment: ITALY_MOMENT, entries: ITALY_ENTRIES, cardHint: "Scan to plan this leg" },
  diy: { moment: DIY_MOMENT, entries: DIY_ENTRIES, cardHint: "Scan for tools and steps" },
};
