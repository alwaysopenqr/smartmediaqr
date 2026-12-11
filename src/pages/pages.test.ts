import { describe, expect, it } from "vitest";
import worker, { type Env } from "../scan-worker/handler";
import { MemoryDb } from "../lib/db";
import { parseDestination } from "../lib/domain";
import { Service } from "../lib/service";
import { parsePage } from "./model";
import { renderPage } from "./render";

const OFFER = { type: "offer", business: "Sample Bakery", headline: "Two croissants for the price of one", body: "Baked every morning from 6.", photoUrl: "https://example.com/croissant.jpg", photoAlt: "Croissants on a tray", accent: "#c2410c", code: "butter2", terms: "One per customer.", ends: "2027-03-20T23:59:59-07:00", linkUrl: "https://example.com/menu", linkLabel: "See the menu" };
const CALL = { type: "call", business: "Sample Plumbing", headline: "Burst pipe? We answer in two rings.", phone: "(949) 555-0100", hours: "24 hours, every day", accent: "#f5b942" };

const BOOK = { type: "book", business: "Sample Trattoria", headline: "A table by the wood oven", accent: "#7a2e1d", actionUrl: "example.com/reserve", hours: "Tue to Sun, 5 to 10 PM", phone: "949 555 0100" };
const EVENT = { type: "event", business: "Sample Hall", headline: "The Night Market returns", accent: "#f5d90a", actionUrl: "http://example.com/tickets", starts: "2027-03-20T19:00:00-07:00", zone: "America/Los_Angeles", venue: "Sample Fairgrounds", address: "100 Fair Drive, Costa Mesa" };
const SHOP = { type: "shop", business: "Sample Goods", headline: "The everyday canvas tote", accent: "#16181d", actionUrl: "https://example.com/tote", price: "$48", wasPrice: "$60", photoUrl: "https://example.com/tote.jpg", photoAlt: "A canvas tote" };
const VIDEO = { type: "video", business: "Sample Motors", headline: "See the new model", accent: "#2563eb", actionUrl: "https://example.com/watch", runtime: "2 min" };
const APP = { type: "app", business: "Sample Coffee", headline: "Order ahead, skip the line", accent: "#0f766e", iosUrl: "apps.apple.com/app/id1", androidUrl: "play.google.com/store/apps/details?id=x" };
const ALL = [OFFER, CALL, BOOK, EVENT, SHOP, VIDEO, APP];

function world() {
  const db = new MemoryDb(), kv = new Map<string, string>();
  const james = new Service(db, { put: async (k, v) => void kv.set(k, v), delete: async (k) => void kv.delete(k) }, { userId: "james", email: "james@example.com" });
  const scan = async (code: string, at?: string) => {
    const waits: Promise<unknown>[] = [];
    const env = { CODES: { get: async (k: string) => (kv.has(k) ? JSON.parse(kv.get(k)!) : null) }, SIMULATE: "on" } as unknown as Env;
    const res = await worker.fetch(new Request(`https://s.test/${code}${at ? `?at=${at}` : ""}`, { headers: { "user-agent": "Mozilla/5.0 (iPhone)" } }), env, { waitUntil: (p: Promise<unknown>) => void waits.push(p), passThroughOnException() {} } as unknown as ExecutionContext);
    await Promise.all(waits);
    return res;
  };
  return { db, kv, james, scan };
}

describe("landing pages", () => {
  it("what the editor previews is, byte for byte, what a scan of the code opens", async () => {
    for (const input of ALL) {
      const w = world();
      const { placementId } = await w.james.quickStart({ url: "https://example.com", media: "print" });
      const preview = renderPage(parsePage(input).page);            // what the editor draws
      await w.james.setPlacementDestination(placementId, { kind: "page", page: input });
      const { placement } = await w.james.placement(placementId);
      const res = await w.scan(placement.code, "2026-12-10T00:00:00Z");
      expect(res.status).toBe(200);
      expect(await res.text()).toBe(preview);
    }
  });

  it("renders from the model on the server, whatever HTML a browser sends along", () => {
    const d = parseDestination({ kind: "page", html: "<script>alert(1)</script>", page: CALL });
    expect(d?.kind === "page" && d.html).toBe(renderPage(parsePage(CALL).page));
    expect(d?.kind === "page" && d.html).not.toContain("alert(1)");
  });

  it("escapes everything the advertiser types", () => {
    const html = renderPage(parsePage({ ...OFFER, business: `<img src=x onerror=1>`, headline: `"><script>x</script>`, body: "a & b <b>", terms: "</style><script>y</script>", code: "<b>", photoAlt: `" onload="z` }).page);
    expect(html).not.toMatch(/<script>x|<script>y|<img src=x|onload="z/);
    expect(html).toContain("&lt;script&gt;x");
  });

  it("is the same page every time, small, and never shows a QR code or an 'expired' message", () => {
    for (const input of ALL) {
      const page = parsePage(input).page, html = renderPage(page);
      expect(renderPage(page)).toBe(html);
      expect(new TextEncoder().encode(html).length).toBeLessThan(100_000);
      expect(html.toLowerCase()).not.toMatch(/expired|closed|qr code|<canvas/);
      expect(html).toContain('name="viewport"');
    }
  });

  it("publishes with things missing and says what to fix, and refuses only what cannot work", () => {
    const bare = parsePage({ type: "offer", business: "Sample Bakery", headline: "Half off today" });
    expect(bare.warnings.join(" ")).toMatch(/No photo yet/);
    expect(bare.warnings.join(" ")).toMatch(/no end date/);
    expect(renderPage(bare.page)).toContain("Half off today");
    expect(() => parsePage({ type: "call", business: "A", headline: "B", phone: "call us" })).toThrow(/phone number/);
    expect(() => parsePage({ type: "offer", business: "", headline: "B" })).toThrow(/business name/);
    expect(() => parsePage({ ...OFFER, linkUrl: "javascript:alert(1)" })).toThrow();
  });

  it("gives every page type its own look and its own main action", () => {
    const pages = ALL.map((i) => renderPage(parsePage(i).page));
    expect(new Set(pages.map((h) => /<style>([\s\S]*?)<\/style>/.exec(h)![1]!.replace(/^:root\{[^}]*\}/, ""))).size).toBe(ALL.length);
    const html = (i: object) => renderPage(parsePage(i).page);
    expect(html(BOOK)).toContain('href="https://example.com/reserve"'); expect(html(BOOK)).toContain(">Book now<");
    expect(html(EVENT)).toContain('href="https://example.com/tickets"');      // http is stored as https
    expect(html(SHOP)).toMatch(/<b>\$48<\/b><s>.*\$60<\/s>/);
    expect(html(VIDEO)).toContain(">2 min<");
    expect(html(APP)).toContain("App Store"); expect(html(APP)).toContain("Google Play");
    expect(() => parsePage({ ...BOOK, actionUrl: "" })).toThrow(/booking page/);
    expect(() => parsePage({ ...APP, iosUrl: "", androidUrl: "" })).toThrow(/App Store or Google Play/);
    expect(parsePage({ ...EVENT, actionUrl: "", starts: "" }).warnings.join(" ")).toMatch(/No ticket link.*No date yet/);
  });

  it("writes an event's time in the event's own zone, the same on every phone, and moves on four hours after it starts", async () => {
    const html = renderPage(parsePage(EVENT).page);
    expect(html).toContain("<b>20</b><span>Mar</span>"); expect(html).toContain("Saturday, 7 PM");
    expect(html).toContain("query=Sample%20Fairgrounds%2C%20100%20Fair%20Drive%2C%20Costa%20Mesa");
    const w = world();
    const { placementId, campaignId } = await w.james.quickStart({ url: "https://example.com", media: "ooh" });
    await w.james.setCampaignEvergreen(campaignId, { kind: "url", url: "https://example.com/always" });
    await w.james.setPlacementDestination(placementId, { kind: "page", page: EVENT });
    const { placement } = await w.james.placement(placementId);
    expect((await w.scan(placement.code, "2027-03-21T05:59:00Z")).status).toBe(200);   // 10:59 PM, still on
    expect((await w.scan(placement.code, "2027-03-21T06:01:00Z")).status).toBe(302);   // four hours in
  });

  it("keeps the model out of the scan store, and keeps it for the editor", async () => {
    const w = world();
    const { placementId } = await w.james.quickStart({ url: "https://example.com", media: "tv" });
    await w.james.setPlacementDestination(placementId, { kind: "page", page: CALL });
    const { placement } = await w.james.placement(placementId);
    const stored = JSON.parse(w.kv.get(`p:${placement.code}`)!);
    expect(stored.kind).toBe("page"); expect(stored.page).toBeUndefined();
    expect(placement.destination?.kind === "page" && placement.destination.page?.phone).toBe("9495550100");
  });

  it("when an offer's last day passes, the code moves on to the evergreen by itself, never to a dead page", async () => {
    const w = world();
    const { placementId, campaignId } = await w.james.quickStart({ url: "https://example.com", media: "print" });
    await w.james.setCampaignEvergreen(campaignId, { kind: "url", url: "https://example.com/always" });
    await w.james.setPlacementDestination(placementId, { kind: "page", page: OFFER });
    const { placement } = await w.james.placement(placementId);
    const before = await w.scan(placement.code, "2027-03-20T12:00:00Z");
    expect(await before.text()).toContain("Two croissants");
    const after = await w.scan(placement.code, "2027-03-21T07:00:00Z");
    expect(after.status).toBe(302); expect(after.headers.get("location")).toBe("https://example.com/always");
  });
});
