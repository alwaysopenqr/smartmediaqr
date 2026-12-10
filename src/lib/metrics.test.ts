import { describe, expect, it } from "vitest";
import { PLANS, simulatedLedger, summarize, type Outcome, type ScanEvent } from "./metrics";

let n = 0;
const ev = (o: Partial<ScanEvent> = {}): ScanEvent => ({ event: "scan", momentId: "m1", entry: "video", market: "irvine", marketHow: "estimated", view: "results", resultId: "r1", bot: false, at: new Date(Date.UTC(2026, 11, 10, 12, 0, n++)).toISOString(), ...o });
const out = (o: Partial<Outcome> = {}): Outcome => ({ id: `o${n}`, account_id: "a", moment_id: "m1", external_id: "ord-1", kind: "order", status: "confirmed", entry: "video", market: "irvine", amount_cents: 2300, currency: "USD", sandbox: true, occurred_at: "2026-12-10T12:00:00Z", reported_by_token: "t", created_at: new Date(Date.UTC(2026, 11, 10, 13, 0, n++)).toISOString(), ...o });

describe("results counting", () => {
  it("keeps code arrivals, description clicks, taps and outcomes apart", () => {
    const s = summarize([ev(), ev(), ev({ entry: "description" }), ev({ event: "action", action: "menu" }), ev({ event: "action", action: "directions", entry: "description" }), ev({ view: "no_match", market: "denver" }), ev({ view: "pick_city", market: "", marketHow: "unknown" })], [out()]);
    expect(s.total).toMatchObject({ qrPathArrivals: 4, descriptionClicks: 1, resultsShown: 3, noMatchShown: 1, cityPickerShown: 1, taps: { menu: 1, directions: 1 }, confirmed: 1, netOutcomes: 1, netAmountCents: 2300 });
    expect(s.byEntry.video).toMatchObject({ qrPathArrivals: 4, descriptionClicks: 0, taps: { menu: 1 } });
    expect(s.byEntry.description).toMatchObject({ qrPathArrivals: 0, descriptionClicks: 1, taps: { directions: 1 } });
  });

  it("drops bots, previews and repeats, and says how many", () => {
    const s = summarize([ev({ bot: true }), ev({ preview: true }), ev({ visitorDay: "v1" }), ev({ visitorDay: "v1" }), ev({ visitorDay: "v2" }), ev({ visitorDay: "v1", at: "2026-12-10T13:30:00.000Z" })], []);
    expect(s.total.qrPathArrivals).toBe(3);
    expect(s.excluded).toMatchObject({ bots: 1, previews: 1, repeats: 1 });
  });

  it("counts a city correction only when the visitor chose", () => {
    expect(summarize([ev({ marketHow: "chosen" }), ev(), ev({ marketHow: "not_local" })], []).total.locationCorrections).toBe(1);
  });

  it("counts an order once, reverses a refund once, and ignores a reversal with nothing to reverse", () => {
    const s = summarize([], [out(), out(), out({ status: "refunded" }), out({ status: "cancelled" }), out({ external_id: "ord-2", amount_cents: 1000 }), out({ external_id: "ghost", status: "refunded" })]);
    expect(s.total).toMatchObject({ confirmed: 2, reversed: 1, netOutcomes: 1, netAmountCents: 1000 });
    expect(s.excluded).toMatchObject({ duplicateOutcomes: 2, unmatchedReversals: 1 });
    expect(s.sandboxOutcomes).toBe(2);
  });

  it("hides small per-city counts and keeps totals exact", () => {
    const events = [...Array.from({ length: 7 }, () => ev()), ev({ market: "seattle" }), ev({ market: "seattle" })];
    const s = summarize(events, []);
    expect(s.byCity).toEqual([{ market: "irvine", arrivals: 7, taps: 0, netOutcomes: 0 }, { market: "seattle", arrivals: "<5", taps: 0, netOutcomes: 0 }]);
    expect(s.total.qrPathArrivals).toBe(9);
  });
});

describe("commercial path", () => {
  it("has no active plan and no live charge", () => {
    expect(PLANS.every((p) => p.active === false && p.testMode === true)).toBe(true);
    expect(PLANS.find((p) => p.id === "merchant-location")?.priceCents).toBe(3900);
  });
  it("the ledger is simulated and a refund nets to zero", () => {
    const lines = simulatedLedger([out(), out(), out({ status: "refunded" })]);
    expect(lines.map((l) => [l.kind, l.amountCents, l.simulated])).toEqual([["attributed", 2300, true], ["reversal", -2300, true]]);
  });
});
