import { afterEach, describe, expect, it, vi } from "vitest";
import scanWorker from "../scan-worker/handler";
import type { Env } from "../scan-worker/handler";
import { MemoryDb } from "./db";
import { generateCode, InputError, parseExternalUrl } from "./domain";
import { ForbiddenError, NotFoundError, Service } from "./service";

function world() {
  const db = new MemoryDb();
  const kv = new Map<string, string>();
  const codes = { put: async (k: string, v: string) => void kv.set(k, v), delete: async (k: string) => void kv.delete(k) };
  const as = (userId: string) => new Service(db, codes, { userId, email: `${userId}@example.com` });
  /** A real scan through the scan Worker against the same store. */
  const scan = async (code: string) => {
    const env = { CODES: { get: async (k: string) => (kv.has(k) ? JSON.parse(kv.get(k)!) : null) } } as unknown as Env;
    const ctx = { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext;
    const res = await scanWorker.fetch(new Request(`https://s.test/${code}`, { headers: { "user-agent": "iPhone" } }), env, ctx);
    return { status: res.status, location: res.headers.get("location"), body: await res.text() };
  };
  return { db, kv, as, scan };
}

describe("placements and publishing", () => {
  it("a new placement is live at once and follows the fallback chain as destinations change", async () => {
    const w = world();
    const james = w.as("james");
    const c = await james.createCampaign("Spring sale");
    const p = await james.createPlacement(c.id, { name: "KTLA early news", media: "tv", details: { station: "KTLA", bogus: "x" } });
    expect(p.code).toMatch(/^[2-9A-HJ-NP-Za-km-z]{6}$/);
    expect(p.details).toEqual({ station: "KTLA" });

    // Nothing set anywhere: the default page, never a 404.
    expect((await w.scan(p.code)).status).toBe(200);

    await james.setAccountDefault({ kind: "url", url: "https://example.com/home" });
    expect((await w.scan(p.code)).location).toBe("https://example.com/home");

    await james.setCampaignEvergreen(c.id, { kind: "url", url: "example.com/evergreen" });
    expect((await w.scan(p.code)).location).toBe("https://example.com/evergreen");

    await james.setPlacementDestination(p.id, { kind: "page", html: "<h1>20% off</h1>" });
    expect((await w.scan(p.code)).body).toBe("<h1>20% off</h1>");

    // Flight over: clearing the placement falls back to the evergreen.
    await james.setPlacementDestination(p.id, null);
    expect((await w.scan(p.code)).location).toBe("https://example.com/evergreen");

    const stored = JSON.parse(w.kv.get(`p:${p.code}`)!);
    expect(stored).toMatchObject({ placementId: p.id, campaignId: c.id, version: 5 });
    expect(w.db.publications.map((x) => x.source)).toEqual(["none", "account", "campaign", "placement", "campaign"]);
  });

  describe("a destination with an end time", () => {
    afterEach(() => vi.useRealTimers());
    it("opens until its end, then the evergreen, switching on the scan Worker's clock with no republish", async () => {
      vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2027-03-01T12:00:00Z"));
      const w = world(), james = w.as("james");
      const c = await james.createCampaign("Spring flight");
      const p = await james.createPlacement(c.id, { name: "KTLA", media: "tv", details: {} });
      await james.setCampaignEvergreen(c.id, { kind: "url", url: "https://example.com/always" });
      await james.setPlacementDestination(p.id, { kind: "url", url: "https://example.com/spring", until: "2027-03-31T23:59:00-07:00" });
      const version = (await james.placement(p.id)).placement.published_version;
      expect((await james.placement(p.id)).live).toMatchObject({ source: "placement", destination: { url: "https://example.com/spring", until: "2027-04-01T06:59:00.000Z" } });
      expect((await w.scan(p.code)).location).toBe("https://example.com/spring");
      vi.setSystemTime(new Date("2027-04-01T06:58:59Z"));
      expect((await w.scan(p.code)).location).toBe("https://example.com/spring");
      vi.setSystemTime(new Date("2027-04-01T06:59:00Z"));
      expect((await w.scan(p.code)).location).toBe("https://example.com/always");
      // Nothing was republished to make that happen, and the dashboard says the same as the scan.
      expect((await james.placement(p.id)).placement.published_version).toBe(version);
      expect((await james.placement(p.id)).live).toMatchObject({ source: "campaign", destination: { url: "https://example.com/always" } });
    });
    it("follows a later change to the evergreen, falls to the default page when there is none, and can be extended or removed", async () => {
      vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2027-03-01T12:00:00Z"));
      const w = world(), james = w.as("james");
      const c = await james.createCampaign("Spring flight");
      const p = await james.createPlacement(c.id, { name: "KTLA", media: "tv", details: {} });
      await james.setPlacementDestination(p.id, { kind: "url", url: "https://example.com/spring", until: "2027-03-10T00:00:00Z" });
      vi.setSystemTime(new Date("2027-03-11T00:00:00Z"));
      // No evergreen and no account default: a page, never a 404 or an "expired" notice.
      const none = await w.scan(p.code);
      expect(none.status).toBe(200); expect(none.body).not.toMatch(/expired|closed/i);
      // The evergreen is set after the end time was saved: the ended code follows it.
      await james.setCampaignEvergreen(c.id, { kind: "url", url: "https://example.com/always" });
      expect((await w.scan(p.code)).location).toBe("https://example.com/always");
      // Extending the end time brings the destination back; removing it makes it permanent.
      await james.setPlacementDestination(p.id, { kind: "url", url: "https://example.com/spring", until: "2027-03-20T00:00:00Z" });
      expect((await w.scan(p.code)).location).toBe("https://example.com/spring");
      await james.setPlacementDestination(p.id, { kind: "url", url: "https://example.com/spring" });
      vi.setSystemTime(new Date("2028-01-01T00:00:00Z"));
      expect((await w.scan(p.code)).location).toBe("https://example.com/spring");
    });
    it("refuses an unreadable end time, and an evergreen never ends", async () => {
      const w = world(), james = w.as("james");
      const c = await james.createCampaign("Spring flight");
      const p = await james.createPlacement(c.id, { name: "KTLA", media: "tv", details: {} });
      await expect(james.setPlacementDestination(p.id, { kind: "url", url: "https://example.com/x", until: "next tuesday" })).rejects.toThrow("That end time could not be read.");
      await james.setCampaignEvergreen(c.id, { kind: "url", url: "https://example.com/always", until: "2020-01-01T00:00:00Z" });
      expect((await james.campaign(c.id)).campaign.evergreen_destination).toEqual({ kind: "url", url: "https://example.com/always" });
      expect((await w.scan(p.code)).location).toBe("https://example.com/always");
    });
  });

  it("an evergreen change leaves a placement with its own destination alone", async () => {
    const w = world();
    const s = w.as("james");
    const c = await s.createCampaign("Spring");
    const own = await s.createPlacement(c.id, { name: "Billboard 1", media: "ooh" });
    const follows = await s.createPlacement(c.id, { name: "Billboard 2", media: "ooh" });
    await s.setPlacementDestination(own.id, { kind: "url", url: "https://example.com/own" });
    await s.setCampaignEvergreen(c.id, { kind: "url", url: "https://example.com/ever" });
    expect((await w.scan(own.code)).location).toBe("https://example.com/own");
    expect((await w.scan(follows.code)).location).toBe("https://example.com/ever");
  });

  it("another account's rows are not found, and a viewer cannot change anything", async () => {
    const w = world();
    const james = w.as("james");
    const c = await james.createCampaign("Spring");
    const p = await james.createPlacement(c.id, { name: "Page 14", media: "print" });

    const other = w.as("mallory");
    await other.account();
    await expect(other.campaign(c.id)).rejects.toThrow(NotFoundError);
    await expect(other.placement(p.id)).rejects.toThrow(NotFoundError);
    await expect(other.setPlacementDestination(p.id, { kind: "url", url: "https://evil.example.com" })).rejects.toThrow(NotFoundError);
    await expect(other.createPlacement(c.id, { name: "x", media: "tv" })).rejects.toThrow(NotFoundError);
    expect((await w.scan(p.code)).location).toBeNull();

    w.db.members.push({ account_id: c.account_id, user_id: "viewer", role: "viewer" });
    const viewer = w.as("viewer");
    expect((await viewer.campaign(c.id)).placements).toHaveLength(1);
    await expect(viewer.setPlacementDestination(p.id, { kind: "url", url: "https://example.com" })).rejects.toThrow(ForbiddenError);
    await expect(viewer.createCampaign("x")).rejects.toThrow(ForbiddenError);
  });

  it("refuses unsafe destinations", () => {
    for (const bad of ["javascript:alert(1)", "http://example.com", "https://localhost/x", "https://192.168.1.1/", "https://user:pw@example.com/", "https://intranet/", "ftp://example.com"]) {
      expect(() => parseExternalUrl(bad), bad).toThrow(InputError);
    }
    expect(parseExternalUrl(" example.com/offer ")).toBe("https://example.com/offer");
  });

  it("codes are unique-looking and avoid look-alike characters", () => {
    const seen = new Set(Array.from({ length: 2000 }, () => generateCode()));
    expect(seen.size).toBeGreaterThan(1995);
    for (const c of seen) expect(c).toMatch(/^[2-9A-HJ-NP-Za-km-z]{6}$/);
  });
});
