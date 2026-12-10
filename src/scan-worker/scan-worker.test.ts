import { describe, expect, it } from "vitest";
import worker, { classify, type Env, type StoredDestination } from "./handler";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1";

function setup(store: Record<string, StoredDestination>, opts: { failKv?: boolean; slowLog?: boolean } = {}) {
  const points: any[] = [];
  const waits: Promise<unknown>[] = [];
  let reads = 0;
  const env = {
    CODES: { get: async (k: string) => { reads++; if (opts.failKv) throw new Error("kv down"); return store[k] ?? null; } },
    SCANS: { writeDataPoint: (p: any) => points.push(p) },
    SITE_URL: "https://smartmediaqr.com/",
  } as unknown as Env;
  const ctx = { waitUntil: (p: Promise<unknown>) => waits.push(p), passThroughOnException() {} } as unknown as ExecutionContext;
  const get = (path: string, headers: Record<string, string> = { "user-agent": IPHONE }, method = "GET") =>
    worker.fetch(new Request(`https://s.test${path}`, { headers, method }), env, ctx);
  return { get, points, waits, reads: () => reads };
}

describe("scan worker", () => {
  it("serves the stored page with one KV read and logs after responding", async () => {
    const t = setup({ "p:Ab3dE9": { kind: "page", html: "<h1>20% off</h1>", placementId: "pl1", campaignId: "c1", version: 3 } });
    const res = await t.get("/Ab3dE9");
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("<h1>20% off</h1>");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(t.reads()).toBe(1);
    await Promise.all(t.waits);
    expect(t.points).toHaveLength(1);
    expect(t.points[0].indexes).toEqual(["Ab3dE9"]);
    expect(t.points[0].blobs.slice(0, 6)).toEqual(["scan", "pl1", "c1", "page", "placement", "ios"]);
    expect(t.points[0].doubles).toEqual([0, 3]);
  });

  it("redirects an external destination, and a switched destination is what the next scan gets", async () => {
    const store: Record<string, StoredDestination> = { "p:Ab3dE9": { kind: "url", url: "https://example.com/a" } };
    const t = setup(store);
    let res = await t.get("/Ab3dE9");
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("https://example.com/a");
    store["p:Ab3dE9"] = { kind: "url", url: "https://example.com/b" };
    res = await t.get("/Ab3dE9");
    expect(res.headers.get("location")).toBe("https://example.com/b");
  });

  it("never answers 404: unknown codes, odd paths, unsafe URLs and a KV failure all get a page", async () => {
    const withDefault = setup({ default: { kind: "page", html: "<p>evergreen</p>" } });
    let res = await withDefault.get("/nope1234");
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("<p>evergreen</p>");

    const empty = setup({ "p:JsJsJs": { kind: "url", url: "javascript:alert(1)" } });
    for (const path of ["/nope1234", "/a/b/c", "/%00", "/JsJsJs"]) {
      res = await empty.get(path);
      expect(res.status, path).toBe(200);
      expect(await res.text()).toContain("Thanks for scanning");
    }
    res = await setup({}, { failKv: true }).get("/Ab3dE9");
    expect(res.status).toBe(200);
  });

  it("flags bots and prefetches so they can be left out of counts", async () => {
    const t = setup({ "p:Ab3dE9": { kind: "page", html: "x" } });
    await t.get("/Ab3dE9", { "user-agent": "Mozilla/5.0 (compatible; Googlebot/2.1)" });
    await t.get("/Ab3dE9", { "user-agent": IPHONE, "sec-purpose": "prefetch;prerender" });
    await t.get("/Ab3dE9", { "user-agent": IPHONE }, "HEAD");
    await Promise.all(t.waits);
    expect(t.points.map((p) => p.doubles[0])).toEqual([1, 1, 1]);
    expect(classify(new Request("https://s.test/x", { headers: { "user-agent": IPHONE } }))).toEqual({ bot: false, device: "ios" });
  });

  it("stores no IP address in a scan event", async () => {
    const t = setup({ "p:Ab3dE9": { kind: "page", html: "x" } });
    await t.get("/Ab3dE9", { "user-agent": IPHONE, "cf-connecting-ip": "203.0.113.9", "x-forwarded-for": "203.0.113.9" });
    await Promise.all(t.waits);
    expect(JSON.stringify(t.points)).not.toContain("203.0.113.9");
  });

  it("refuses other methods", async () => {
    const res = await setup({}).get("/Ab3dE9", {}, "POST");
    expect(res.status).toBe(405);
  });
});

it("the Worker entry exports only its handler, its Durable Object classes and the private entrypoint (the runtime refuses anything else)", async () => {
  // Read as text: the class imports a Worker-only module that plain Node cannot load.
  const { readFileSync } = await import("node:fs");
  const source = readFileSync(new URL("./index.ts", import.meta.url), "utf8");
  const exported = [...source.matchAll(/^export \{ ([^}]+) \}/gm)].map((m) => m[1]!.trim());
  expect(exported).toEqual(["default", "LiveChannel", "Internal, Tally"]);
});
