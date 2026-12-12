import { describe, expect, it } from "vitest";
import worker, { type Env } from "../scan-worker/handler";
import { MemoryDb } from "../lib/db";
import { parseDestination } from "../lib/domain";
import { Service } from "../lib/service";
import { parsePage } from "./model";
import { renderLeadReply, renderPage } from "./render";

const OFFER = { type: "offer", business: "Sample Bakery", headline: "Two croissants for the price of one", body: "Baked every morning from 6.", photoUrl: "https://example.com/croissant.jpg", photoAlt: "Croissants on a tray", accent: "#c2410c", code: "butter2", terms: "One per customer.", ends: "2027-03-20T23:59:59-07:00", linkUrl: "https://example.com/menu", linkLabel: "See the menu" };
const CALL = { type: "call", business: "Sample Plumbing", headline: "Burst pipe? We answer in two rings.", phone: "(949) 555-0100", hours: "24 hours, every day", accent: "#f5b942" };

const BOOK = { type: "book", business: "Sample Trattoria", headline: "A table by the wood oven", accent: "#7a2e1d", actionUrl: "example.com/reserve", hours: "Tue to Sun, 5 to 10 PM", phone: "949 555 0100" };
const EVENT = { type: "event", business: "Sample Hall", headline: "The Night Market returns", accent: "#f5d90a", actionUrl: "http://example.com/tickets", starts: "2027-03-20T19:00:00-07:00", zone: "America/Los_Angeles", venue: "Sample Fairgrounds", address: "100 Fair Drive, Costa Mesa" };
const SHOP = { type: "shop", business: "Sample Goods", headline: "The everyday canvas tote", accent: "#16181d", actionUrl: "https://example.com/tote", price: "$48", wasPrice: "$60", photoUrl: "https://example.com/tote.jpg", photoAlt: "A canvas tote" };
const VIDEO = { type: "video", business: "Sample Motors", headline: "See the new model", accent: "#2563eb", actionUrl: "https://example.com/watch", runtime: "2 min" };
const APP = { type: "app", business: "Sample Coffee", headline: "Order ahead, skip the line", accent: "#0f766e", iosUrl: "apps.apple.com/app/id1", androidUrl: "play.google.com/store/apps/details?id=x" };
const LEAD = { type: "lead", business: "Sample Roofing", headline: "Get a free quote today", accent: "#1d4ed8", ask: "What do you need done?" };
const ALL = [OFFER, CALL, BOOK, EVENT, SHOP, VIDEO, APP, LEAD];

function world() {
  const db = new MemoryDb(), kv = new Map<string, string>();
  const james = new Service(db, { put: async (k, v) => void kv.set(k, v), delete: async (k) => void kv.delete(k) }, { userId: "james", email: "james@example.com" });
  const post = (code: string) => worker.fetch(new Request(`https://s.test/${code}`, { method: "POST", body: "name=x", headers: { "content-type": "application/x-www-form-urlencoded" } }),
    { CODES: { get: async (k: string) => (kv.has(k) ? JSON.parse(kv.get(k)!) : null) }, APP_URL: "https://app.test" } as unknown as Env, { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext);
  const scan = async (code: string, at?: string) => {
    const waits: Promise<unknown>[] = [];
    const env = { CODES: { get: async (k: string) => (kv.has(k) ? JSON.parse(kv.get(k)!) : null) }, SIMULATE: "on", APP_URL: "https://app.test" } as unknown as Env;
    const res = await worker.fetch(new Request(`https://s.test/${code}${at ? `?at=${at}` : ""}`, { headers: { "user-agent": "Mozilla/5.0 (iPhone)" } }), env, { waitUntil: (p: Promise<unknown>) => void waits.push(p), passThroughOnException() {} } as unknown as ExecutionContext);
    await Promise.all(waits);
    return res;
  };
  return { db, kv, james, scan, post };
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

  describe("a page as the evergreen or the default", () => {
    it("a campaign's evergreen page is what its codes open when they have nothing of their own", async () => {
      const w = world();
      const { placementId, campaignId } = await w.james.quickStart({ url: "https://example.com", media: "print" });
      await w.james.setCampaignEvergreen(campaignId, { kind: "page", page: CALL });
      await w.james.setPlacementDestination(placementId, null);
      const { placement } = await w.james.placement(placementId);
      expect(await (await w.scan(placement.code)).text()).toBe(renderPage(parsePage(CALL).page));
      expect(JSON.parse(w.kv.get(`p:${placement.code}`)!).page).toBeUndefined();
    });
    it("never ends: an offer there loses its last day, and an event is refused with a reason", async () => {
      const w = world();
      const { campaignId } = await w.james.quickStart({ url: "https://example.com", media: "print" });
      await w.james.setCampaignEvergreen(campaignId, { kind: "page", page: OFFER });
      const saved = (await w.james.campaign(campaignId)).campaign.evergreen_destination;
      expect(saved?.kind === "page" && saved.page?.ends).toBeUndefined();
      expect(saved?.kind === "page" && saved.until).toBeUndefined();
      expect(saved?.kind === "page" && saved.html).not.toContain("Good through");
      await expect(w.james.setCampaignEvergreen(campaignId, { kind: "page", page: EVENT })).rejects.toThrow(/event ends/);
      await expect(w.james.setAccountDefault({ kind: "page", page: EVENT })).rejects.toThrow(/event ends/);
    });
    it("an offer on a code hands over to the evergreen page when its last day passes", async () => {
      const w = world();
      const { placementId, campaignId } = await w.james.quickStart({ url: "https://example.com", media: "print" });
      await w.james.setCampaignEvergreen(campaignId, { kind: "page", page: BOOK });
      await w.james.setPlacementDestination(placementId, { kind: "page", page: OFFER });
      const { placement } = await w.james.placement(placementId);
      expect(await (await w.scan(placement.code, "2027-03-20T12:00:00Z")).text()).toContain("Two croissants");
      expect(await (await w.scan(placement.code, "2027-03-22T12:00:00Z")).text()).toBe(renderPage(parsePage(BOOK).page));
    });
    it("a contact form set as the account default still takes entries for the code that was scanned", async () => {
      const w = world();
      const { placementId } = await w.james.quickStart({ url: "https://example.com", media: "print" });
      await w.james.setAccountDefault({ kind: "page", page: LEAD });
      await w.james.setPlacementDestination(placementId, null);
      const { placement } = await w.james.placement(placementId);
      expect((await w.post(placement.code)).headers.get("location")).toBe(`https://app.test/api/lead/${placementId}`);
      expect((await Service.submitLead(w.db, placementId, { name: "Ana", phone: "9495550100" }))?.ok).toBe(true);
      expect((await w.james.leads(placementId)).map((l) => l.name)).toEqual(["Ana"]);
    });
  });

  describe("taps", () => {
    it("counts a tap on a page's button for that code's campaign, answers at once, and ignores anything it does not know", async () => {
      const w = world();
      const { placementId, campaignId } = await w.james.quickStart({ url: "https://example.com", media: "print" });
      await w.james.setPlacementDestination(placementId, { kind: "page", page: OFFER });
      const { placement } = await w.james.placement(placementId);
      const points: { event: string; action: string; placementId: string; bot: boolean }[] = [], waits: Promise<unknown>[] = [];
      const env = { CODES: { get: async (k: string) => (w.kv.has(k) ? JSON.parse(w.kv.get(k)!) : null) }, TALLY: { idFromName: (n: string) => n, get: (id: string) => ({ add: async (_m: string, pt: never) => { expect(id).toBe(campaignId); points.push(pt); } }) } } as unknown as Env;
      const tap = (path: string, ua = "Mozilla/5.0 (iPhone)") => worker.fetch(new Request(`https://s.test/${path}`, { method: "POST", headers: { "user-agent": ua } }), env, { waitUntil: (x: Promise<unknown>) => void waits.push(x), passThroughOnException() {} } as unknown as ExecutionContext);
      expect((await tap(`${placement.code}/a/redeem`)).status).toBe(204);
      expect((await tap(`${placement.code}/a/website`)).status).toBe(204);
      expect((await tap(`${placement.code}/a/nonsense`)).status).toBe(204);
      expect((await tap(`nope1234/a/call`)).status).toBe(204);
      await Promise.all(waits);
      expect(points.map((x) => `${x.event}:${x.action}`)).toEqual(["action:redeem", "action:website"]);
      expect(points.every((x) => x.placementId === placementId && !x.bot)).toBe(true);
    });
    it("marks every button a page reports, gives the offer a staff 'used' button, and ships a script that parses", () => {
      const offer = renderPage(parsePage(OFFER).page);
      expect(offer).toContain('id="redeem"'); expect(offer).toContain('data-act="website"'); expect(offer).toContain('data-act="save"');
      expect(renderPage(parsePage(CALL).page).match(/data-act="call"/g)).toHaveLength(2);
      expect(renderPage(parsePage(EVENT).page)).toMatch(/data-act="directions"[\s\S]*data-act="tickets"/);
      expect(renderPage(parsePage(APP).page).match(/data-act="app"/g)).toHaveLength(2);
      const script = /<script>([\s\S]*)<\/script>/.exec(offer)![1]!;
      expect(() => new Function(script)).not.toThrow();
      expect(script).toContain("/^\\/[A-Za-z0-9]{4,16}$/");
    });
  });

  describe("contact form", () => {
    async function setup() {
      const w = world();
      const { placementId } = await w.james.quickStart({ url: "https://example.com", media: "print" });
      await w.james.setPlacementDestination(placementId, { kind: "page", page: LEAD });
      const { placement } = await w.james.placement(placementId);
      return { ...w, placementId, code: placement.code };
    }
    it("the form posts to the code's own address, and the scan Worker hands it on to the app by placement", async () => {
      const w = await setup();
      const html = await (await w.scan(w.code)).text();
      expect(html).toContain('<form class="card" method="post" action="">');
      const res = await w.post(w.code);
      expect(res.status).toBe(307); expect(res.headers.get("location")).toBe(`https://app.test/api/lead/${w.placementId}`);
      expect((await w.post("nope1234")).status).toBe(405);           // not a code: refused as before
    });
    it("keeps a name and a way to reach them, and nothing else", async () => {
      const w = await setup();
      const sent = await Service.submitLead(w.db, w.placementId, { name: "  Ana  Diaz ", phone: "(949) 555-0100", email: "ANA@Example.com", message: "Leak in the roof", ip: "1.2.3.4", extra: "x" });
      expect(sent?.ok).toBe(true);
      expect(Object.keys(w.db.leads[0]!).sort()).toEqual(["account_id", "campaign_id", "created_at", "email", "id", "message", "name", "phone", "placement_id"]);
      expect(w.db.leads[0]).toMatchObject({ name: "Ana Diaz", phone: "9495550100", email: "ana@example.com", message: "Leak in the roof" });
      expect(renderLeadReply(sent!.page, true, "https://s.test/x")).toContain("Sent. Thank you.");
    });
    it("asks again when there is no way to reach the person, and stores nothing from a script", async () => {
      const w = await setup();
      expect((await Service.submitLead(w.db, w.placementId, { name: "Ana" }))?.ok).toBe(false);
      expect((await Service.submitLead(w.db, w.placementId, { name: "Bot", phone: "9495550100", website: "http://spam" }))?.ok).toBe(true);
      expect(w.db.leads).toHaveLength(0);
      expect(renderLeadReply(parsePage(LEAD).page, false, "https://s.test/x")).toContain("One thing is missing");
    });
    it("shows the owner which codes got new entries this week, without the details, and shows a viewer or another account nothing", async () => {
      const w = await setup(), now = new Date();
      expect(await w.james.newEntries(now)).toEqual([]);
      await Service.submitLead(w.db, w.placementId, { name: "Ana", phone: "9495550100" });
      await Service.submitLead(w.db, w.placementId, { name: "Ben", email: "ben@example.com" });
      await Service.submitLead(w.db, w.placementId, { name: "Old", phone: "9495550100" });
      w.db.leads[2]!.created_at = new Date(now.getTime() - 8 * 86_400_000).toISOString();   // last week: kept, not "new"
      const rows = await w.james.newEntries(now);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ placementId: w.placementId, count: 2 });
      expect(Object.keys(rows[0]!).sort()).toEqual(["count", "latest", "name", "placementId"]);
      expect(JSON.stringify(rows)).not.toMatch(/Ana|Ben|9495550100|ben@/);
      // Someone else's account sees none of it.
      const other = new Service(w.db, { put: async () => {}, delete: async () => {} }, { userId: "stranger", email: "stranger@example.com" });
      expect(await other.newEntries(now)).toEqual([]);
      // A view-only member sees none either: entries are personal details.
      const { token } = await w.james.createInvite("viewer", now);
      const viewer = new Service(w.db, { put: async () => {}, delete: async () => {} }, { userId: "vera", email: "vera@example.com" });
      await viewer.acceptInvite(token, now);
      expect(await viewer.newEntries(now)).toEqual([]);
    });
    it("takes nothing for a code that is not a contact form, and deletes what is older than 90 days", async () => {
      const w = await setup();
      const other = await w.james.quickStart({ url: "https://example.com", media: "tv" });
      expect(await Service.submitLead(w.db, other.placementId, { name: "Ana", phone: "9495550100" })).toBeNull();
      expect(await Service.submitLead(w.db, "not-an-id", { name: "Ana", phone: "9495550100" })).toBeNull();
      await Service.submitLead(w.db, w.placementId, { name: "Old", phone: "9495550100" });
      w.db.leads[0]!.created_at = "2026-01-01T00:00:00.000Z";
      await Service.submitLead(w.db, w.placementId, { name: "New", email: "new@example.com" });
      expect((await w.james.leads(w.placementId)).map((l) => l.name)).toEqual(["New"]);
    });
    it("shows the list to the account's editors only, and lets them delete one", async () => {
      const w = await setup();
      await Service.submitLead(w.db, w.placementId, { name: "Ana", phone: "9495550100" });
      const mallory = new Service(w.db, { put: async () => {}, delete: async () => {} }, { userId: "mallory", email: "m@example.com" });
      await expect(mallory.leads(w.placementId)).rejects.toThrow();
      const [one] = await w.james.leads(w.placementId);
      await w.james.deleteLead(w.placementId, one!.id);
      expect(await w.james.leads(w.placementId)).toHaveLength(0);
    });
  });
});
