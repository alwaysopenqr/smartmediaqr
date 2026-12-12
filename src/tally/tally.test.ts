import { describe, expect, it } from "vitest";
import scanWorker, { type Env } from "../scan-worker/handler";
import { MemoryDb } from "../lib/db";
import { NotFoundError, Service } from "../lib/service";
import { bucketKey, hourOf, MemoryTally, parseKey, TALLY, toScanEvents, type TallyPoint } from "./buckets";
import { summarize } from "../lib/metrics";

const point = (over: Partial<TallyPoint> = {}): TallyPoint => ({ code: "Ab3dE9", placementId: "p1", event: "scan", momentId: "", entry: "", market: "", marketHow: "", view: "", action: "", bot: false, preview: false, ...over });
const PHONE = { "user-agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1" };

describe("hourly buckets", () => {
  it("counts identical requests in one bucket and reads them back", () => {
    const t = new MemoryTally();
    t.add("2026-12-10T18", point()); t.add("2026-12-10T18", point()); t.add("2026-12-10T19", point({ event: "action", action: "directions" }));
    expect(t.read("2026-12-10T00").map((r) => [r.hour, r.event, r.n])).toEqual([["2026-12-10T18", "scan", 2], ["2026-12-10T19", "action", 1]]);
    expect(t.read("2026-12-10T19")).toHaveLength(1);
  });
  it("clips free text, so a hostile value cannot grow or break a key", () => {
    const k = bucketKey(point({ market: `irvine"]<script>${"x".repeat(500)}`, action: "a".repeat(200) }));
    expect(k.length).toBeLessThan(200);
    expect(parseKey("2026-12-10T18", k, 1)?.market).toBe("irvinescriptxxxxxxxxxxxxxxxxxxxxxxxxxxxx");
    expect(parseKey("h", "not json", 1)).toBeNull();
  });
  it("stops adding new kinds when full but keeps counting existing ones", () => {
    const t = new MemoryTally();
    for (let i = 0; i < TALLY.maxRowsPerCampaign; i++) t.add("2026-12-10T18", point({ code: `c${i}` }));
    t.add("2026-12-10T18", point({ code: "late" })); t.add("2026-12-10T18", point({ code: "c0" }));
    expect(t.dropped).toBe(1);
    expect(t.read("2026-12-10T18").find((r) => r.code === "c0")?.n).toBe(2);
  });
  it("weighted rows give the same summary as the single events they stand for", () => {
    const t = new MemoryTally();
    const pts = [point({ momentId: "m", entry: "video", market: "irvine", marketHow: "estimated", view: "results" }), point({ momentId: "m", entry: "video", market: "irvine", marketHow: "estimated", view: "results" }), point({ momentId: "m", entry: "description", market: "seattle", marketHow: "chosen", view: "results" }), point({ momentId: "m", entry: "video", event: "action", action: "directions", market: "irvine" }), point({ bot: true }), point({ preview: true })];
    for (const p of pts) t.add("2026-12-10T18", p);
    const s = summarize(toScanEvents(t.read("2026-12-10T00")), []);
    expect(s.total).toMatchObject({ qrPathArrivals: 2, descriptionClicks: 1, resultsShown: 3, locationCorrections: 1, taps: { directions: 1 } });
    expect(s.excluded).toMatchObject({ bots: 1, previews: 1 });
  });
});

function scanEnv(tally: Map<string, MemoryTally>, extra: Partial<Env> = {}) {
  const kv = new Map<string, string>();
  const waits: Promise<unknown>[] = [];
  const env = {
    CODES: { get: async (k: string) => (kv.has(k) ? JSON.parse(kv.get(k)!) : null) },
    TALLY: { idFromName: (n: string) => n, get: (id: string) => ({ add: async (hour: string, p: TallyPoint) => { if (!tally.has(id)) tally.set(id, new MemoryTally()); tally.get(id)!.add(hour, p); } }) },
    ...extra,
  } as unknown as Env;
  const ctx = { waitUntil: (p: Promise<unknown>) => waits.push(p), passThroughOnException() {} } as unknown as ExecutionContext;
  const hit = async (path: string, headers: Record<string, string> = PHONE, method = "GET") => { const r = await scanWorker.fetch(new Request(`https://s.test${path}`, { headers, method }), env, ctx); await Promise.all(waits); return r; };
  return { kv, hit };
}
const CAMPAIGN = "11111111-1111-4111-8111-111111111111";

describe("the scan Worker counts after it answers", () => {
  it("counts a placement scan under its campaign; a bot and a prefetch are marked, not counted as visits", async () => {
    const tally = new Map<string, MemoryTally>(), w = scanEnv(tally);
    w.kv.set("p:Ab3dE9", JSON.stringify({ kind: "url", url: "https://example.com/offer", placementId: "p1", campaignId: CAMPAIGN, version: 1 }));
    expect((await w.hit("/Ab3dE9")).status).toBe(302);
    await w.hit("/Ab3dE9"); await w.hit("/Ab3dE9", { "user-agent": "Slackbot-LinkExpanding 1.0" }); await w.hit("/Ab3dE9", { ...PHONE, purpose: "prefetch" });
    const rows = tally.get(CAMPAIGN)!.read("2000-01-01T00");
    expect(rows.find((r) => !r.bot)?.n).toBe(2);
    expect(rows.find((r) => r.bot)?.n).toBe(2);
    expect(rows.every((r) => r.code === "Ab3dE9" && r.placementId === "p1")).toBe(true);
  });
  it("does not count a code with no campaign, an unknown code, or when the store is down; the page is still served", async () => {
    const tally = new Map<string, MemoryTally>(), w = scanEnv(tally);
    w.kv.set("p:NoCamp", JSON.stringify({ kind: "url", url: "https://example.com/" }));
    expect((await w.hit("/NoCamp")).status).toBe(302);
    expect((await w.hit("/Zzzz99")).status).toBe(200);
    expect(tally.size).toBe(0);
    const down = scanEnv(tally, { TALLY: { idFromName: (n: string) => n, get: () => ({ add: async () => { throw new Error("down"); } }) } as never });
    down.kv.set("p:Ab3dE9", JSON.stringify({ kind: "url", url: "https://example.com/offer", campaignId: CAMPAIGN }));
    expect((await down.hit("/Ab3dE9")).status).toBe(302);
  });
  it("marks a staging simulation as a preview", async () => {
    const tally = new Map<string, MemoryTally>(), w = scanEnv(tally, { SIMULATE: "on" });
    w.kv.set("p:Ab3dE9", JSON.stringify({ kind: "url", url: "https://example.com/offer", campaignId: CAMPAIGN }));
    await w.hit("/Ab3dE9?geo=Seattle|WA|819"); await w.hit("/Ab3dE9");
    const rows = tally.get(CAMPAIGN)!.read("2000-01-01T00");
    expect(rows.map((r) => [r.preview, r.n]).sort()).toEqual([[false, 1], [true, 1]]);
  });
});

describe("campaign results", () => {
  const NOW = new Date("2026-12-10T18:30:00Z");
  async function world() {
    const db = new MemoryDb(), kv = new Map<string, string>(), store = new Map<string, MemoryTally>();
    let down = false;
    const gateway = { read: async (id: string, since: string) => { if (down) throw new Error("down"); return store.get(id)?.read(since) ?? []; }, minutes: async (id: string, since: string) => { if (down) throw new Error("down"); return store.get(id)?.readMinutes(since) ?? { since: null, rows: [] }; } };
    const as = (userId: string) => new Service(db, { put: async (k, v) => void kv.set(k, v), delete: async (k) => void kv.delete(k) }, { userId, email: `${userId}@example.com` }, undefined, gateway);
    const james = as("james");
    await james.account();
    const c = await james.createCampaign("Dumpling crawl");
    const p = await james.createPlacement(c.id, { name: "KTLA 6pm", media: "tv", details: {} });
    const t = new MemoryTally(); store.set(c.id, t);
    return { db, as, james, c, p, t, gateway, setDown: (v: boolean) => { down = v; } };
  }
  it("a report link shows the same numbers without a sign-in, to that campaign only, until it is turned off", async () => {
    const w = await world();
    w.t.add("2026-12-10T18", point({ code: w.p.code })); w.t.add("2026-12-10T18", point({ code: w.p.code }));
    expect(await w.james.reportLink(w.c.id)).toBeNull();
    const link = await w.james.createReportLink(w.c.id);
    expect(link.token).toMatch(/^[A-Za-z0-9_-]{32}$/);
    // Turning it on twice gives the same link.
    expect((await w.james.createReportLink(w.c.id)).token).toBe(link.token);
    const shared = await Service.sharedReport(w.db, w.gateway, link.token, 28, NOW, "UTC");
    const own = await w.james.results(w.c.id, 28, NOW, "UTC");
    expect(shared.name).toBe("Dumpling crawl");
    expect(shared.results).toEqual(own);
    expect(shared.results.total.total.qrPathArrivals).toBe(2);
    // A wrong, malformed or missing token is Not found, and so is another campaign's id used as a token.
    for (const bad of ["x".repeat(32), link.token.slice(0, 31) + (link.token.endsWith("A") ? "B" : "A"), "", null, w.c.id, "'; drop table x; --"]) await expect(Service.sharedReport(w.db, w.gateway, bad, 28, NOW)).rejects.toThrow("Not found.");
    // Another account can neither read, make nor turn off this campaign's link.
    const other = w.as("mallory"); await other.account();
    await expect(other.reportLink(w.c.id)).rejects.toThrow();
    await expect(other.createReportLink(w.c.id)).rejects.toThrow();
    await expect(other.deleteReportLink(w.c.id)).rejects.toThrow();
    // Off: the old address stops working at once; a new link is a different address.
    await w.james.deleteReportLink(w.c.id);
    await expect(Service.sharedReport(w.db, w.gateway, link.token, 28, NOW)).rejects.toThrow("Not found.");
    expect((await w.james.createReportLink(w.c.id)).token).not.toBe(link.token);
  });
  it("lists billboard faces with their position and requests, most requests first, and no faces for a TV-only campaign", async () => {
    const w = await world();
    expect((await w.james.results(w.c.id, 7, NOW)).faces).toEqual([]);
    const a = await w.james.createPlacement(w.c.id, { name: "I-405 north", media: "ooh", details: { operator: "Outfront", location: "I-405 at Jamboree", latlng: "33.6846, -117.8265" } });
    const b = await w.james.createPlacement(w.c.id, { name: "PCH south", media: "ooh", details: { latlng: "somewhere on PCH" } });
    for (let i = 0; i < 4; i++) w.t.add("2026-12-10T17", point({ code: b.code, placementId: b.id }));
    w.t.add("2026-12-10T17", point({ code: a.code, placementId: a.id }));
    w.t.add("2026-12-10T17", point({ code: a.code, placementId: a.id, bot: true }));
    expect((await w.james.results(w.c.id, 7, NOW)).faces).toEqual([
      { id: b.id, name: "PCH south", operator: "", location: "", lat: null, lng: null, arrivals: 4 },
      { id: a.id, name: "I-405 north", operator: "Outfront", location: "I-405 at Jamboree", lat: 33.6846, lng: -117.8265, arrivals: 1 },
    ]);
  });
  it("sums per day and per placement inside the window, with every day present", async () => {
    const w = await world();
    for (let i = 0; i < 3; i++) w.t.add("2026-12-10T17", point({ code: w.p.code, placementId: w.p.id }));
    w.t.add("2026-12-09T03", point({ code: w.p.code, placementId: w.p.id }));
    w.t.add("2026-11-01T03", point({ code: w.p.code, placementId: w.p.id })); // outside 7 days
    w.t.add("2026-12-10T17", point({ code: w.p.code, bot: true }));
    const r = await w.james.results(w.c.id, 7, NOW);
    expect(r.available).toBe(true);
    expect(r.daily).toHaveLength(7);
    expect(r.daily.at(-1)).toEqual({ day: "2026-12-10", arrivals: 3, taps: 0 });
    expect(r.daily.at(-2)).toEqual({ day: "2026-12-09", arrivals: 1, taps: 0 });
    expect(r.total.total.qrPathArrivals).toBe(4);
    expect(r.total.excluded.bots).toBe(1);
    expect(r.placements).toEqual([{ id: w.p.id, name: "KTLA 6pm", media: "tv", code: w.p.code, arrivals: 4 }]);
    expect((await w.james.results(w.c.id, 90, NOW)).total.total.qrPathArrivals).toBe(5);
    expect((await w.james.results(w.c.id, 12345, NOW)).days).toBe(28);
  });
  it("groups placements by station and daypart only when there are two named values to compare", async () => {
    const w = await world();
    const a = await w.james.createPlacement(w.c.id, { name: "KTLA early", media: "tv", details: { station: "KTLA", daypart: "Early news" } });
    const b = await w.james.createPlacement(w.c.id, { name: "KABC early", media: "tv", details: { station: "KABC", daypart: "Early news" } });
    const c2 = await w.james.createPlacement(w.c.id, { name: "KTLA late", media: "tv", details: { station: "KTLA", daypart: "Late news" } });
    for (const [p, n] of [[a, 5], [b, 2], [c2, 1]] as const) for (let i = 0; i < n; i++) w.t.add("2026-12-10T17", point({ code: p.code, placementId: p.id }));
    const r = await w.james.results(w.c.id, 7, NOW);
    const station = r.groups.find((g) => g.key === "station")!;
    expect(station.rows).toEqual([{ value: "KTLA", placements: 2, arrivals: 6 }, { value: "KABC", placements: 1, arrivals: 2 }, { value: "Not set", placements: 1, arrivals: 0 }]);
    expect(r.groups.find((g) => g.key === "daypart")!.rows[0]).toEqual({ value: "Early news", placements: 2, arrivals: 7 });
    expect(r.groups.find((g) => g.key === "market")).toBeUndefined();
  });
  it("a placement with no destination still opens a page and is counted for its campaign", async () => {
    const tally = new Map<string, MemoryTally>(), s = scanEnv(tally);
    const db = new MemoryDb();
    const james = new Service(db, { put: async (k, v) => void s.kv.set(k, v), delete: async (k) => void s.kv.delete(k) }, { userId: "james", email: "james@example.com" });
    await james.account();
    const c = await james.createCampaign("Spring"), p = await james.createPlacement(c.id, { name: "I-405 north", media: "ooh", details: {} });
    expect(JSON.parse(s.kv.get(`p:${p.code}`)!)).toMatchObject({ kind: "none", placementId: p.id, campaignId: c.id });
    const res = await s.hit(`/${p.code}`);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("Thanks for scanning");
    expect(tally.get(c.id)!.read("2000-01-01T00")).toMatchObject([{ code: p.code, placementId: p.id, n: 1, bot: false }]);
    // with an account default set, the same code follows it and is still counted as this placement
    s.kv.set("default", JSON.stringify({ kind: "url", url: "https://example.com/default" }));
    expect((await s.hit(`/${p.code}`)).headers.get("location")).toBe("https://example.com/default");
    expect(tally.get(c.id)!.read("2000-01-01T00")[0]!.n).toBe(2);
  });
  it("airing log: saved once, compared on the station's own placements, refused for a viewer and another account", async () => {
    const w = await world();
    const ktla = await w.james.createPlacement(w.c.id, { name: "KTLA early", media: "tv", details: { station: "ktla" } });
    const T = Date.parse("2026-12-10T02:05:00Z"), at = (m: number) => new Date(T + m * 60_000).toISOString().slice(0, 16);
    w.t.add(at(-300), point({ code: ktla.code })); // counting began five hours earlier
    for (const [m, n] of [[-40, 1], [1, 6], [4, 3]] as const) for (let i = 0; i < n; i++) w.t.add(at(m), point({ code: ktla.code }));
    w.t.add(at(2), point({ code: ktla.code, bot: true })); w.t.add(at(2), point({ code: w.p.code }));
    const log = "station,airtime,length\nKTLA,2026-12-09 18:05,30\nKCAL,2026-12-09 19:00,30\n";
    expect(await w.james.uploadAirings(w.c.id, log, "America/Los_Angeles")).toEqual({ added: 2, skipped: 0, total: 2 });
    expect(await w.james.uploadAirings(w.c.id, log, "America/Los_Angeles")).toEqual({ added: 0, skipped: 2, total: 2 });
    const v = await w.james.airingReport(w.c.id, NOW);
    expect(v.count).toBe(2);
    expect(v.report!.airings[0]).toMatchObject({ station: "KTLA", local: "Wed Dec 9, 6:05 PM", daypart: "Early fringe", after: 9, expected: 0.2, lift: 8.8 });
    expect(v.report!.airings[1]!.note).toMatch(/No TV placement/);
    await expect(w.james.uploadAirings(w.c.id, "station,airtime\nKTLA,nonsense", "America/Los_Angeles")).rejects.toThrow(/Row 2/);
    expect((await w.james.airingReport(w.c.id, NOW)).count).toBe(2);
    await w.as("mallory").account();
    // The shared report carries the same comparison, and only while its link is on.
    const link = await w.james.createReportLink(w.c.id);
    expect((await Service.sharedReport(w.db, w.gateway, link.token, 28, NOW, "UTC")).airings).toEqual(await w.james.airingReport(w.c.id, NOW));
    await w.james.deleteReportLink(w.c.id);
    await expect(Service.sharedReport(w.db, w.gateway, link.token, 28, NOW, "UTC")).rejects.toThrow("Not found.");
    await expect(w.as("mallory").airingReport(w.c.id, NOW)).rejects.toBeInstanceOf(NotFoundError);
    await expect(w.as("mallory").uploadAirings(w.c.id, log, "UTC")).rejects.toBeInstanceOf(NotFoundError);
    w.db.members.push({ account_id: w.c.account_id, user_id: "vera", role: "viewer" });
    await expect(w.as("vera").uploadAirings(w.c.id, log, "UTC")).rejects.toThrow(/view/i);
    expect((await w.as("vera").airingReport(w.c.id, NOW)).count).toBe(2);
    w.setDown(true);
    expect(await w.james.airingReport(w.c.id, NOW)).toMatchObject({ count: 2, report: null, available: false });
    await w.james.clearAirings(w.c.id);
    expect((await w.james.airingReport(w.c.id, NOW)).count).toBe(0);
  });
  it("counts days in the viewer's zone: an evening scan belongs to that evening, and the window ends today there", async () => {
    const w = await world();
    const add = (hour: string, n = 1) => { for (let i = 0; i < n; i++) w.t.add(hour, point({ code: w.p.code, placementId: w.p.id })); };
    add("2026-12-10T05", 2); // 9 PM Pacific on Dec 9
    add("2026-12-10T17", 3); // 9 AM Pacific on Dec 10
    add("2026-12-04T07", 4); // 11 PM Pacific on Dec 3: the day before a 7-day window that starts Dec 4
    add("2026-12-04T08", 5); // midnight Pacific, Dec 4: the window's first hour
    const la = await w.james.results(w.c.id, 7, NOW, "America/Los_Angeles");
    expect(la.zone).toBe("America/Los_Angeles");
    expect(la.daily.map((d) => d.day)).toEqual(["2026-12-04", "2026-12-05", "2026-12-06", "2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10"]);
    expect([la.daily[0]!.arrivals, la.daily.at(-2)!.arrivals, la.daily.at(-1)!.arrivals]).toEqual([5, 2, 3]);
    expect(la.total.total.qrPathArrivals).toBe(10); // the 4 from Dec 3 Pacific are outside, in the chart and in the total alike
    const utc = await w.james.results(w.c.id, 7, NOW);
    expect(utc.daily.at(-1)).toMatchObject({ day: "2026-12-10", arrivals: 5 });
    expect(utc.total.total.qrPathArrivals).toBe(14);
    // late evening in Honolulu is already tomorrow in UTC: the window still ends on Honolulu's today
    const hnl = await w.james.results(w.c.id, 7, new Date("2026-12-11T03:00:00Z"), "Pacific/Honolulu");
    expect(hnl.daily.at(-1)!.day).toBe("2026-12-10");
    expect((await w.james.results(w.c.id, 7, NOW, "Not/AZone")).zone).toBe("UTC");
    expect((await w.james.results(w.c.id, 7, NOW, "<script>")).zone).toBe("UTC");
  });
  it("says the counts are unavailable instead of showing zeros", async () => {
    const w = await world(); w.setDown(true);
    const r = await w.james.results(w.c.id, 7, NOW);
    expect(r.available).toBe(false);
  });
  it("refuses another account", async () => {
    const w = await world();
    await w.as("mallory").account();
    await expect(w.as("mallory").results(w.c.id, 7, NOW)).rejects.toBeInstanceOf(NotFoundError);
  });
  it("hourOf is the UTC hour", () => { expect(hourOf(new Date("2026-12-10T18:59:59Z"))).toBe("2026-12-10T18"); });
});
