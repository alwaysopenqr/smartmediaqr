import { describe, expect, it } from "vitest";
import { DEMO_AT, DUMPLING_ENTRIES, DUMPLING_MOMENT } from "../../fixtures/dumplings";
import worker, { type Env } from "../scan-worker/handler";
import { resolveMarket } from "./markets";
import { renderMoment } from "./render";
import { dealState, openStatus } from "./status";
import type { Moment } from "./types";
import { buildView, rank } from "./view";

const at = new Date(DEMO_AT);
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));

describe("market", () => {
  it("an explicit choice wins over the estimate", () => {
    expect(resolveMarket("seattle", { city: "Irvine", regionCode: "CA", country: "US" })).toMatchObject({ how: "chosen", market: { id: "seattle" } });
  });
  it("estimates from the city within its state, or a TV market we serve whole", () => {
    expect(resolveMarket(null, { city: "Tustin", regionCode: "CA", country: "US" })).toMatchObject({ how: "estimated", market: { id: "irvine" } });
    expect(resolveMarket(null, { city: "Tacoma", regionCode: "WA", metroCode: "819", country: "US" })).toMatchObject({ market: { id: "seattle" } });
  });
  it("does not guess: Los Angeles is not near Irvine, Orange NJ is not Orange CA, abroad is unknown", () => {
    expect(resolveMarket(null, { city: "Los Angeles", regionCode: "CA", metroCode: "803", country: "US" }).market).toBeNull();
    expect(resolveMarket(null, { city: "Orange", regionCode: "NJ", country: "US" }).market).toBeNull();
    expect(resolveMarket(null, { city: "Seattle", regionCode: "WA", country: "CA" }).market).toBeNull();
    expect(resolveMarket("atlantis", {}).market).toBeNull();
  });
});

describe("status", () => {
  const hours = { 6: [["17:00", "23:00"]], 0: [["17:00", "22:00"]] } as const;
  it("open, closed with the next opening, and unknown", () => {
    expect(openStatus(hours as never, "America/Chicago", at)).toEqual({ state: "closed", opens: "5 PM today" });
    expect(openStatus(hours as never, "America/Chicago", new Date("2026-12-13T00:30:00Z"))).toEqual({ state: "open", closesAt: "11 PM" });
    expect(openStatus(hours as never, "America/Chicago", new Date("2026-12-13T05:30:00Z"))).toEqual({ state: "closed", opens: "5 PM tomorrow" });
    expect(openStatus(hours as never, "America/Chicago", new Date("2026-12-14T18:00:00Z"))).toEqual({ state: "closed", opens: "5 PM Saturday" });
    expect(openStatus(undefined, "America/Chicago", at)).toEqual({ state: "unknown" });
    expect(openStatus(hours as never, "Not/AZone", at)).toEqual({ state: "unknown" });
  });
  it("keeps the six deal states apart", () => {
    const d = { text: "x", startsAt: "2026-12-01T00:00:00Z", endsAt: "2026-12-31T00:00:00Z" };
    expect(dealState(d, new Date("2026-11-20T00:00:00Z"))).toBe("not_started");
    expect(dealState(d, at)).toBe("active");
    expect(dealState({ ...d, state: "paused" }, at)).toBe("paused");
    expect(dealState({ ...d, state: "sold_out" }, at)).toBe("sold_out");
    expect(dealState(d, new Date("2027-01-02T00:00:00Z"))).toBe("ended");
    expect(dealState({ ...d, state: "sold_out" }, new Date("2027-01-02T00:00:00Z"))).toBe("ended");
    expect(dealState({ text: "x" }, at)).toBe("unknown");
    expect(dealState({ text: "x", endsAt: "soon" }, at)).toBe("unknown");
  });
});

describe("view", () => {
  const view = (city: string | null, m: Moment = DUMPLING_MOMENT, geo = {}) => buildView(m, { chosenCity: city, geo, at });
  it("one moment, three cities, three different answers", () => {
    const irv = view("irvine"), sea = view("seattle"), chi = view("chicago");
    expect([irv.best?.result.id, irv.best?.open.state]).toEqual(["irv-lantern", "open"]);
    expect([sea.best?.result.id, sea.best?.open.state, sea.best?.result.pickup]).toEqual(["sea-pike", "open", true]);
    expect(chi.best?.open).toEqual({ state: "closed", opens: "5 PM today" });
  });
  it("a place that dropped the item is never a match, and is said plainly", () => {
    const irv = view("irvine");
    expect([irv.best, ...irv.more].map((r) => r?.result.id)).not.toContain("irv-golden");
    expect(irv.removed.map((r) => r.id)).toEqual(["irv-golden"]);
    expect(renderMoment(irv, { path: "/XLBtv1" })).toContain("Golden Basket Kitchen no longer lists soup dumplings");
  });
  it("no verified match is said so, with a wider area, and never guessed", () => {
    const den = view("denver");
    expect(den.kind).toBe("no_match");
    const html = renderMoment(den, { path: "/XLBtv1" });
    expect(html).toContain("No verified match for Soup dumplings near Denver yet");
    expect(html).toContain("Try a wider area");
    expect(html).not.toContain("Lantern");
  });
  it("an unknown area gets the chapter and a city picker, not a result", () => {
    const v = view(null, DUMPLING_MOMENT, { city: "Los Angeles", regionCode: "CA", country: "US" });
    expect(v.kind).toBe("pick_city");
    expect(renderMoment(v, { path: "/XLBtv1" })).toContain("Choose your city");
  });
  it("ranks exact, fresh and useful-now first; payment is not an input", () => {
    const rs = clone(DUMPLING_MOMENT.markets.irvine!);
    rs[1]!.distanceKm = 0.1; // nearer but closed right now
    expect(rank(rs, at).map((r) => r.result.id)).toEqual(["irv-lantern", "irv-jade"]);
    rs[0]!.match = "close";
    expect(rank(rs, at)[0]!.result.id).toBe("irv-jade");
    rs[0]!.match = "exact"; rs[0]!.verifiedOn = "2026-06-01"; // stale evidence drops below fresh
    expect(rank(rs, at).map((r) => [r.result.id, r.stale])).toEqual([["irv-jade", false], ["irv-lantern", true]]);
  });
  it("the ended deal is reported, not swapped for another", () => {
    const html = renderMoment(view("irvine"), { path: "/XLBtv1" });
    expect(html).toContain("The deal in the video ended Nov 30, 2026.");
  });
  it("a paused or retired moment still answers with the evergreen step", () => {
    const m = { ...clone(DUMPLING_MOMENT), status: "retired" as const };
    const v = view("irvine", m);
    expect(v.kind).toBe("inactive");
    const html = renderMoment(v, { path: "/XLBtv1" });
    expect(html).toContain("Watch the full dumpling crawl");
    expect(html).not.toContain("Lantern");
  });
  it("a moment that is not local skips location entirely", () => {
    const m = { ...clone(DUMPLING_MOMENT), local: false, results: clone(DUMPLING_MOMENT.markets.chicago), markets: {} };
    const v = view(null, m, { city: "Seattle", regionCode: "WA", country: "US" });
    expect([v.kind, v.marketHow, v.best?.result.id]).toEqual(["results", "not_local", "chi-northloop"]);
    expect(renderMoment(v, { path: "/x" })).not.toContain("Change");
  });
  it("escapes everything a publisher typed", () => {
    const m = clone(DUMPLING_MOMENT);
    m.markets.irvine![0]!.name = `<img src=x onerror=alert(1)>`;
    m.campaign.title = `"><script>alert(2)</script>`;
    m.markets.irvine![0]!.photo.palette = [`red;background:url(javascript:1)"><script>`, "#fff"];
    const html = renderMoment(view("irvine", m), { path: "/XLBtv1" });
    expect(html).not.toContain("<img src=x");
    expect(html).not.toContain("<script>");
  });
});

describe("scan worker with moments", () => {
  const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1";
  function setup(opts: { simulate?: boolean; moment?: Moment | null } = {}) {
    const store: Record<string, unknown> = { "p:XLBtv1": DUMPLING_ENTRIES.XLBtv1, "p:XLBds1": DUMPLING_ENTRIES.XLBds1, "p:Legacy1": { kind: "url", url: "https://example.com/a" } };
    if (opts.moment !== null) store[`m:${DUMPLING_MOMENT.id}`] = opts.moment ?? DUMPLING_MOMENT;
    const points: any[] = [], waits: Promise<unknown>[] = [];
    const env = { CODES: { get: async (k: string) => store[k] ?? null }, SCANS: { writeDataPoint: (p: any) => points.push(p) }, SIMULATE: opts.simulate === false ? undefined : "on" } as unknown as Env;
    const ctx = { waitUntil: (p: Promise<unknown>) => waits.push(p), passThroughOnException() {} } as unknown as ExecutionContext;
    const get = async (path: string, init: { cf?: Record<string, unknown>; cookie?: string } = {}) => {
      const req = new Request(`https://s.test${path}`, { headers: { "user-agent": IPHONE, ...(init.cookie ? { cookie: init.cookie } : {}) } });
      if (init.cf) Object.defineProperty(req, "cf", { value: init.cf });
      const res = await worker.fetch(req, env, ctx);
      return { res, body: await res.text() };
    };
    return { get, points, waits };
  }
  const AT = `at=${encodeURIComponent(DEMO_AT)}`;

  it("the same code answers differently by city, from the edge estimate alone", async () => {
    const t = setup();
    const irv = await t.get(`/XLBtv1?${AT}`, { cf: { city: "Irvine", regionCode: "CA", country: "US" } });
    const sea = await t.get(`/XLBtv1?${AT}`, { cf: { city: "Seattle", regionCode: "WA", country: "US" } });
    const chi = await t.get(`/XLBtv1?${AT}`, { cf: { city: "Chicago", regionCode: "IL", country: "US" } });
    expect(irv.body).toContain("Near Irvine"); expect(irv.body).toContain("Lantern &amp; Steam"); expect(irv.body).toContain("Open now · until 9 PM");
    expect(sea.body).toContain("Near Seattle"); expect(sea.body).toContain("Pike Street Dumpling Co."); expect(sea.body).toContain(">Order pickup<");
    expect(chi.body).toContain("Closed · opens 5 PM today"); expect(chi.body).not.toContain("Lantern");
    for (const r of [irv, sea, chi]) { expect(r.res.status).toBe(200); expect(r.res.headers.get("cache-control")).toBe("no-store"); expect(r.res.headers.get("set-cookie")).toBeNull(); }
    expect(sea.body).not.toContain("Irvine, CA</a></li><li><a href=\"/XLBtv1?city=irvine\" aria-current");
  });

  it("a chosen city overrides the estimate and is remembered; an estimate is never stored", async () => {
    const t = setup();
    const r = await t.get(`/XLBtv1?city=seattle&${AT}`, { cf: { city: "Irvine", regionCode: "CA", country: "US" } });
    expect(r.body).toContain("Near Seattle");
    expect(r.res.headers.get("set-cookie")).toContain("smqr_city=seattle");
    const again = await t.get(`/XLBtv1?${AT}`, { cf: { city: "Irvine", regionCode: "CA", country: "US" }, cookie: "a=b; smqr_city=seattle" });
    expect(again.body).toContain("Near Seattle");
  });

  it("the QR and the description link are logged as different entries of one moment", async () => {
    const t = setup();
    await t.get(`/XLBtv1?city=irvine&${AT}`);
    await t.get(`/XLBds1?city=irvine&${AT}`);
    await Promise.all(t.waits);
    expect(t.points.map((p) => [p.blobs[0], p.blobs[10], p.blobs[11], p.blobs[12], p.blobs[13], p.blobs[14], p.blobs[15]])).toEqual([
      ["scan", "demo-xlb-0001", "video", "irvine", "chosen", "results", "irv-lantern"],
      ["scan", "demo-xlb-0001", "description", "irvine", "chosen", "results", "irv-lantern"],
    ]);
  });

  it("an action tap is logged apart from the scan and goes only where the published moment says", async () => {
    const t = setup();
    const tap = await t.get(`/a/XLBtv1?r=sea-pike&t=order&city=seattle`);
    expect(tap.res.status).toBe(200);
    expect(tap.body).toContain("pickup ordering");
    await Promise.all(t.waits);
    expect([t.points[0].blobs[0], t.points[0].blobs[16]]).toEqual(["action", "order"]);
    for (const bad of ["/a/XLBtv1?r=nope&t=order", "/a/XLBtv1?r=sea-pike&t=evil", "/a/XLBtv1?r=irv-golden&t=menu", "/a/Legacy1?r=x&t=menu", "/a/XLBtv1?r=sea-pike&t=order&next=https://evil.example"]) {
      const r = await t.get(bad);
      if (bad.includes("next=")) { expect(r.res.status).toBe(200); continue; }
      expect(r.res.status, bad).toBe(302);
      expect(r.res.headers.get("location"), bad).toMatch(/^\/(XLBtv1|Legacy1)/);
    }
  });

  it("simulation is ignored unless the Worker is the staging one", async () => {
    const t = setup({ simulate: false });
    const r = await t.get(`/XLBtv1?geo=Seattle|WA&at=2020-01-01T00:00:00Z`, { cf: { city: "Irvine", regionCode: "CA", country: "US" } });
    expect(r.body).toContain("Near Irvine");
    expect(r.body).not.toContain("geo=");
  });

  it("legacy codes behave as before, and a missing snapshot still gets a page", async () => {
    const t = setup();
    const legacy = await t.get("/Legacy1");
    expect([legacy.res.status, legacy.res.headers.get("location")]).toEqual([302, "https://example.com/a"]);
    const lost = await setup({ moment: null }).get("/XLBtv1");
    expect(lost.res.status).toBe(200);
    expect(lost.body).toContain("Thanks for scanning");
  });
});

describe("validation before publish", () => {
  it("accepts the demo and refuses unsafe or oversized input", async () => {
    const { validateMoment } = await import("./validate");
    expect(validateMoment(DUMPLING_MOMENT)).toEqual([]);
    const bad = clone(DUMPLING_MOMENT);
    bad.evergreen = { label: "x", url: "javascript:alert(1)" };
    bad.markets.irvine![0]!.actions.menu = "http://insecure.example";
    bad.markets.irvine![0]!.photo.palette = ["red;x", "#fff"];
    bad.markets.atlantis = [];
    bad.label = "x".repeat(200);
    bad.markets.irvine![1]!.hours = { 1: [["25:00", "26:00"]] };
    const errors = validateMoment(bad);
    for (const part of ["evergreen link", "menu link", "colours", "atlantis", "label", "hours"]) expect(errors.join("|"), part).toContain(part);
    const real = clone(DUMPLING_MOMENT); real.synthetic = false; // demo: links are only for demo data
    expect(validateMoment(real).some((e) => e.includes("link"))).toBe(true);
  });
});

describe("one engine, three demos", () => {
  it("every fixture passes publish validation and uses its own permanent codes", async () => {
    const { FIXTURES } = await import("../../fixtures");
    const { validateMoment } = await import("./validate");
    const codes = Object.values(FIXTURES).flatMap((f) => Object.keys(f.entries));
    expect(new Set(codes).size).toBe(codes.length);
    for (const [name, f] of Object.entries(FIXTURES)) expect(validateMoment(f.moment), name).toEqual([]);
  });

  it("a travel leg ignores where the viewer is, links only to the operators, and states no times", async () => {
    const { ITALY_MOMENT } = await import("../../fixtures/italy");
    const seattle = buildView(ITALY_MOMENT, { chosenCity: "seattle", geo: { city: "Seattle", regionCode: "WA", country: "US" }, at });
    const rome = buildView(ITALY_MOMENT, { chosenCity: null, geo: { country: "IT" }, at });
    const html = renderMoment(seattle, { path: "/ITAtv1" });
    expect(html).toBe(renderMoment(rome, { path: "/ITAtv1" }));
    expect(html).not.toMatch(/Near |Change|Seattle|Open now|Closed ·|Hours not verified/);
    expect(html).toContain(">Search today&#39;s trains<");
    expect(seattle.best?.result.id).toBe("it-trenitalia"); // a full tie keeps the reviewed order
    expect(html).toContain("This place has closed (checked Sep 30, 2026).");
    expect(html).not.toMatch(/\b\d{1,2}:\d{2}\s?(AM|PM)\b/);
    // Old information is labelled as old.
    const later = renderMoment(buildView(ITALY_MOMENT, { chosenCity: null, geo: {}, at: new Date("2027-06-01T00:00:00Z") }), { path: "/ITAtv1" });
    expect(later).toContain("Last checked Dec 1, 2026");
  });

  it("a discontinued product is not offered, and its successor is labelled a successor", async () => {
    const { DIY_MOMENT } = await import("../../fixtures/diy");
    const v = buildView(DIY_MOMENT, { chosenCity: null, geo: {}, at });
    expect(v.best?.result.id).toBe("diy-steps");
    expect(v.more.map((r) => r.result.id)).toEqual(["diy-tp20"]);
    const html = renderMoment(v, { path: "/DIYtv1" });
    expect(html).toContain("Successor model");
    expect(html).toContain("was discontinued by its maker (checked Aug 1, 2026), so it is not shown as a match.");
    expect(html).toContain("More options (1)");
    expect(html).not.toContain("r=diy-tp18");
  });
});

describe("booking and event demos on the same engine", () => {
  const AT = new Date("2026-12-10T21:00:00Z");
  const page = async (name: string, geo: { city: string; regionCode: string; country: string }) => {
    const { FIXTURES } = await import("../../fixtures");
    const view = buildView(FIXTURES[name]!.moment, { geo, at: AT });
    return { view, html: renderMoment(view, { path: "/X", carry: "" }) };
  };
  const cta = (html: string) => /class="cta"[^>]*>([^<]+)</.exec(html)?.[1];

  it("a booking chapter leads with Book, per city, and never guesses where nothing is verified", async () => {
    const irvine = await page("booking", { city: "Irvine", regionCode: "CA", country: "US" });
    expect(irvine.html).toContain("The Clay Room");
    expect(cta(irvine.html)).toBe("Book");
    const seattle = await page("booking", { city: "Seattle", regionCode: "WA", country: "US" });
    expect(seattle.html).toContain("Fremont Mud Works");
    expect(seattle.html).not.toContain("The Clay Room");
    const chicago = await page("booking", { city: "Chicago", regionCode: "IL", country: "US" });
    expect(chicago.view.kind).toBe("no_match");
    expect(chicago.html).toContain("No verified match");
  });

  it("an event is not local, states no date and sends people to the organiser", async () => {
    const a = await page("event", { city: "Seattle", regionCode: "WA", country: "US" });
    const b = await page("event", { city: "Chicago", regionCode: "IL", country: "US" });
    expect(a.html).toBe(b.html);
    expect(a.html).not.toContain("Near ");
    expect(cta(a.html)).toBe("See dates and tickets");
    expect(a.html).not.toMatch(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov) \d{1,2}, 20\d\d/);
  });
});

describe("scan page accessibility rules", () => {
  it("has one h1, no empty paragraphs, a 44px city link and room for focus above the fixed bar, on every demo", async () => {
    const { FIXTURES } = await import("../../fixtures");
    for (const f of Object.values(FIXTURES)) {
      for (const geo of [{ city: "Irvine", regionCode: "CA", country: "US" }, { city: "Denver", regionCode: "CO", country: "US" }, { city: "Boise", regionCode: "ID", country: "US" }]) {
        const html = renderMoment(buildView(f.moment, { geo, at: new Date("2026-12-10T21:00:00Z") }), { path: "/X", carry: "" });
        expect(html.match(/<h1/g)).toHaveLength(1);
        expect(html).not.toMatch(/<p[^>]*>\s*<\/p>/);
        expect(html).toContain('<html lang="en">');
        expect(html).toContain("scroll-padding-bottom:120px");
        expect(html).toContain(".where a{display:inline-flex;align-items:center;min-height:44px");
        expect(html).toContain("a:focus-visible{outline:3px solid");
      }
    }
  });
});
