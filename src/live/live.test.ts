import { describe, expect, it } from "vitest";
import { overlayCard } from "../overlay/card";
import scanWorker from "../scan-worker/handler";
import type { Env } from "../scan-worker/handler";
import { applyCommand, EMPTY, isVisible, LIVE, publicState, safeCardSvg, type LiveState } from "./state";

const card = overlayCard({ url: "https://s.test/XLBtv1", label: "Soup dumplings", hint: "Scan to find it near you" });
const show = (expectSeq: number, extra: Record<string, unknown> = {}) => ({ type: "show", expectSeq, code: "XLBtv1", label: "Soup dumplings", svg: card.svg, width: card.width, height: card.height, ...extra });
const T0 = 1_800_000_000_000;

describe("live channel state", () => {
  it("shows, changes and hides in sequence", () => {
    const a = applyCommand(EMPTY, show(0), T0);
    expect(a.ok && a.state.seq).toBe(1);
    expect(publicState(a.state, T0 + 1000)).toMatchObject({ visible: true, seq: 1, width: card.width });
    const b = applyCommand(a.state, show(1, { code: "DIYtv1", label: "Tools" }), T0 + 2000);
    expect(b.ok && b.state.code).toBe("DIYtv1");
    const c = applyCommand(b.state, { type: "hide", expectSeq: 2 }, T0 + 3000);
    expect(publicState(c.state, T0 + 3001)).toEqual({ seq: 3, visible: false, expiresInMs: 0 });
  });

  it("refuses a command based on an older sequence number and changes nothing", () => {
    const a = applyCommand(EMPTY, show(0), T0);
    const stale = applyCommand(a.state, { type: "hide", expectSeq: 0 }, T0 + 10);
    expect(stale).toMatchObject({ ok: false, reason: "conflict" });
    expect(stale.state).toBe(a.state);
    // A retry of a show that already landed is refused too, so it cannot overwrite a newer card.
    expect(applyCommand(a.state, show(0, { code: "DIYtv1" }), T0 + 20).ok).toBe(false);
    expect(applyCommand(a.state, { type: "hide" }, T0).ok).toBe(false);
  });

  it("a card hides itself when its time runs out, and extending keeps it up", () => {
    const a = applyCommand(EMPTY, show(0, { ttlSec: 30 }), T0);
    expect(isVisible(a.state, T0 + 29_999)).toBe(true);
    expect(isVisible(a.state, T0 + 30_000)).toBe(false);
    expect(publicState(a.state, T0 + 30_000).svg).toBeUndefined();
    const e = applyCommand(a.state, { type: "extend", expectSeq: 1, ttlSec: 60 }, T0 + 20_000);
    expect(e.ok && isVisible(e.state, T0 + 79_000)).toBe(true);
    expect(applyCommand(a.state, { type: "extend", expectSeq: 1 }, T0 + 31_000)).toMatchObject({ ok: false, reason: "invalid" });
    // No timeout can be longer than the cap, whatever is asked for.
    const long = applyCommand(EMPTY, show(0, { ttlSec: 999_999 }), T0);
    expect(long.ok && long.state.expiresAt - T0).toBe(LIVE.maxTtlSec * 1000);
  });

  it("accepts only the card generator's SVG", () => {
    expect(safeCardSvg(card.svg)).toBe(true);
    for (const bad of ["<g><script>alert(1)</script></g>", `<g><rect onload="x()" width="1" height="1"/></g>`, `<g><image href="https://x"/></g>`, `<g><rect fill="url(#a)"/></g>`, card.svg + "<script/>", "", 5, `<g><text x="1">&#x3c;script&#x3e;</text></g>`]) {
      expect(safeCardSvg(bad)).toBe(false);
    }
    expect(applyCommand(EMPTY, show(0, { svg: "<g><script>1</script></g>" }), T0)).toMatchObject({ ok: false, reason: "invalid" });
    expect(applyCommand(EMPTY, show(0, { code: "../x" }), T0)).toMatchObject({ ok: false, reason: "invalid" });
  });
});

async function sha256(text: string) { return [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))].map((b) => b.toString(16).padStart(2, "0")).join(""); }

async function edge() {
  const channelId = "11111111-2222-4333-8444-555555555555", readKey = "a".repeat(32), writeKey = "w".repeat(40);
  const kv = new Map<string, unknown>([[`lc:${channelId}`, { writeHash: await sha256(writeKey), readKey }], [`lr:${readKey}`, { channelId }]]);
  const states = new Map<string, LiveState>();
  const env = {
    CODES: { get: async (k: string) => kv.get(k) ?? null },
    LIVE: {
      idFromName: (n: string) => n,
      get: (id: string) => ({
        read: async () => states.get(id) ?? EMPTY,
        command: async (input: unknown) => { const r = applyCommand(states.get(id) ?? EMPTY, input, Date.now()); if (r.ok) states.set(id, r.state); return r; },
      }),
    },
  } as unknown as Env;
  const call = async (method: string, path: string, body?: unknown, key?: string) => {
    const res = await scanWorker.fetch(new Request(`https://s.test${path}`, { method, body: body ? JSON.stringify(body) : undefined, headers: key ? { authorization: `Bearer ${key}` } : {} }), env, { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext);
    const text = await res.text();
    return { status: res.status, headers: res.headers, text, json: text.startsWith("{") ? JSON.parse(text) : null };
  };
  return { channelId, readKey, writeKey, call, kv };
}

describe("live routes on the scan Worker", () => {
  it("the overlay URL reads and can never write", async () => {
    const w = await edge();
    const page = await w.call("GET", `/live/o/${w.readKey}`);
    expect(page.status).toBe(200);
    expect(page.text).toContain(`/live/o/${w.readKey}/state`);
    expect(page.text).not.toContain(w.writeKey);
    expect(page.text).not.toContain(w.channelId);
    expect((await w.call("GET", `/live/o/${w.readKey}/state`)).json).toEqual({ seq: 0, visible: false, expiresInMs: 0 });
    // The read key is not a write key, and the overlay routes take no commands.
    expect((await w.call("POST", `/live/o/${w.readKey}/state`, show(0))).status).toBe(405);
    expect((await w.call("POST", `/live/c/${w.channelId}`, show(0), w.readKey)).status).toBe(401);
    expect((await w.call("POST", `/live/c/${w.channelId}`, show(0))).status).toBe(401);
    expect((await w.call("POST", `/live/c/${w.channelId}`, show(0), "x".repeat(40))).status).toBe(401);
    expect((await w.call("GET", `/live/o/${w.readKey}/state`)).json.visible).toBe(false);
  });

  it("the operator shows, a second stale operator is refused, and the overlay follows", async () => {
    const w = await edge();
    const shown = await w.call("POST", `/live/c/${w.channelId}`, show(0), w.writeKey);
    expect(shown.json).toMatchObject({ ok: true, state: { seq: 1, visible: true, code: "XLBtv1" } });
    const seen = (await w.call("GET", `/live/o/${w.readKey}/state`)).json;
    expect(seen.visible).toBe(true);
    expect(seen.svg).toBe(card.svg);
    const late = await w.call("POST", `/live/c/${w.channelId}`, { type: "hide", expectSeq: 0 }, w.writeKey);
    expect(late.status).toBe(409);
    expect(late.json.state.seq).toBe(1);
    expect((await w.call("POST", `/live/c/${w.channelId}`, { type: "hide", expectSeq: 1 }, w.writeKey)).json.ok).toBe(true);
    expect((await w.call("GET", `/live/o/${w.readKey}/state`)).json).toEqual({ seq: 2, visible: false, expiresInMs: 0 });
    expect((await w.call("GET", `/live/c/${w.channelId}`, undefined, w.writeKey)).json.seq).toBe(2);
  });

  it("an unknown overlay key shows nothing rather than an error, and codes still scan", async () => {
    const w = await edge();
    expect((await w.call("GET", `/live/o/${"b".repeat(32)}/state`)).json.visible).toBe(false);
    expect((await w.call("GET", `/live/o/${"b".repeat(32)}`)).status).toBe(200);
    expect((await w.call("GET", "/live/whatever")).status).toBe(404);
    expect((await w.call("GET", "/Ab3dE9")).status).toBe(200);
    expect((await w.call("POST", "/Ab3dE9")).status).toBe(405);
  });
});
