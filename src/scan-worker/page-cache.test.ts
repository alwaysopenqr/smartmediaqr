import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DEMO_AT, DUMPLING_ENTRIES, DUMPLING_MOMENT } from "../../fixtures/dumplings";
import { buildView } from "../moments/view";
import type { Moment } from "../moments/types";
import worker, { type Env } from "./handler";
import { fingerprint, pageCacheKey } from "./page-cache";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1";
const IRVINE = { city: "Irvine", regionCode: "CA", country: "US" };
const SEATTLE = { city: "Seattle", regionCode: "WA", country: "US" };
const NOWHERE = { city: "Boise", regionCode: "ID", country: "US" };

function setup(on = true) {
  const store: Record<string, unknown> = { "p:XLBtv1": DUMPLING_ENTRIES.XLBtv1, "p:XLBds1": DUMPLING_ENTRIES.XLBds1, [`m:${DUMPLING_MOMENT.id}`]: DUMPLING_MOMENT };
  const waits: Promise<unknown>[] = [];
  const env = { CODES: { get: async (k: string) => store[k] ?? null }, SIMULATE: "on", EDGE_CACHE: on ? "on" : undefined } as unknown as Env;
  const ctx = { waitUntil: (p: Promise<unknown>) => waits.push(p), passThroughOnException() {} } as unknown as ExecutionContext;
  const get = async (path: string, cf?: Record<string, unknown>) => {
    const req = new Request(`https://s.test${path}`, { headers: { "user-agent": IPHONE } });
    if (cf) Object.defineProperty(req, "cf", { value: cf });
    const res = await worker.fetch(req, env, ctx);
    const body = await res.text();
    await Promise.all(waits);
    return { res, body, how: res.headers.get("x-smqr-page") };
  };
  return { get, store };
}
const AT = `at=${encodeURIComponent(DEMO_AT)}`;

describe("edge page store", () => {
  let kept: Map<string, string>;
  beforeEach(() => {
    kept = new Map();
    (globalThis as any).caches = { default: {
      match: async (k: string) => (kept.has(k) ? new Response(kept.get(k)) : undefined),
      put: async (k: string, r: Response) => { kept.set(k, await r.text()); },
    } };
  });
  afterEach(() => { delete (globalThis as any).caches; });

  it("a page stored for Irvine is never what Seattle gets", async () => {
    const t = setup();
    const a1 = await t.get(`/XLBtv1?${AT}`, IRVINE);
    expect(a1.how).toBe("built-stored");
    const a2 = await t.get(`/XLBtv1?${AT}`, IRVINE);
    expect(a2.how).toBe("stored");
    expect(a2.body).toBe(a1.body);
    const s = await t.get(`/XLBtv1?${AT}`, SEATTLE);
    expect(s.how).toBe("built-stored");
    expect(s.body).toContain("Near Seattle");
    expect(s.body).not.toContain("Near Irvine");
    expect(s.body).not.toBe(a1.body);
    for (const r of [a1, a2, s]) expect(r.res.headers.get("cache-control")).toBe("no-store");
  });

  it("a stored page is byte for byte the page built without the store", async () => {
    const on = setup(), off = setup(false);
    await on.get(`/XLBtv1?${AT}`, IRVINE);
    const stored = await on.get(`/XLBtv1?${AT}`, IRVINE);
    const built = await off.get(`/XLBtv1?${AT}`, IRVINE);
    expect(built.how).toBe("built");
    expect(stored.body).toBe(built.body);
  });

  it("a chosen city, an unknown area and the description link each have their own page", async () => {
    const t = setup();
    await t.get(`/XLBtv1?${AT}`, IRVINE);
    const chosen = await t.get(`/XLBtv1?${AT}&city=chicago`, IRVINE);
    expect(chosen.how).toBe("built-stored");
    expect(chosen.body).toContain("Near Chicago");
    const boise = await t.get(`/XLBtv1?${AT}`, NOWHERE);
    expect(boise.how).toBe("built-stored");
    expect(boise.body).not.toContain("Near Irvine");
    const link = await t.get(`/XLBds1?${AT}`, IRVINE);
    expect(link.how).toBe("built-stored");
    expect(link.body).toContain("/a/XLBds1");
  });

  it("a republish is served at once, even with the same version number", async () => {
    const t = setup();
    await t.get(`/XLBtv1?${AT}`, IRVINE);
    t.store[`m:${DUMPLING_MOMENT.id}`] = { ...DUMPLING_MOMENT, status: "paused" } satisfies Moment;
    const after = await t.get(`/XLBtv1?${AT}`, IRVINE);
    expect(after.how).toBe("built-stored");
    expect(fingerprint({ ...DUMPLING_MOMENT, status: "paused" })).not.toBe(fingerprint(DUMPLING_MOMENT));
  });

  it("the next minute is a new page, so a place that just closed is not shown open", async () => {
    const view = (at: string) => buildView(DUMPLING_MOMENT, { geo: IRVINE, at: new Date(at) });
    const key = (at: string) => pageCacheKey({ code: "XLBtv1", view: view(at), at: new Date(at), carry: "" });
    expect(key("2026-12-10T20:59:10Z")).toBe(key("2026-12-10T20:59:50Z"));
    expect(key("2026-12-10T20:59:50Z")).not.toBe(key("2026-12-10T21:00:00Z"));
  });

  it("a minute in which a deal starts or ends is not stored", async () => {
    const m: Moment = { ...DUMPLING_MOMENT, deal: { text: "Free tea", endsAt: "2026-12-10T21:00:30Z" } };
    const key = (at: string) => pageCacheKey({ code: "XLBtv1", view: buildView(m, { geo: IRVINE, at: new Date(at) }), at: new Date(at), carry: "" });
    expect(key("2026-12-10T21:00:10Z")).toBeNull();
    expect(key("2026-12-10T21:00:45Z")).toBeNull();
    expect(key("2026-12-10T21:01:00Z")).not.toBeNull();
    expect(key("2026-12-10T20:59:59Z")).not.toBeNull();
  });

  it("a broken store still answers with the built page", async () => {
    (globalThis as any).caches = { default: { match: async () => { throw new Error("down"); }, put: async () => { throw new Error("down"); } } };
    const t = setup();
    const r = await t.get(`/XLBtv1?${AT}`, IRVINE);
    expect(r.res.status).toBe(200);
    expect(r.body).toContain("Near Irvine");
  });
});
