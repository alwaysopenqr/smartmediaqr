import { describe, expect, it } from "vitest";
import { applyCommand, EMPTY, type LiveState } from "../live/state";
import scanWorker from "../scan-worker/handler";
import type { Env } from "../scan-worker/handler";
import { MemoryDb } from "./db";
import { InputError } from "./domain";
import { httpLiveGateway } from "./live-gateway";
import { ForbiddenError, NotFoundError, Service } from "./service";

const BASE = "https://s.test";

/** The app's service talking to the real scan Worker routes, with the channel object held in memory. */
function world() {
  const db = new MemoryDb();
  const kv = new Map<string, string>();
  const states = new Map<string, LiveState>();
  let now = 1_800_000_000_000, down = false;
  const seen: { url: string; auth: string | null }[] = [];
  const env = {
    CODES: { get: async (k: string) => (kv.has(k) ? JSON.parse(kv.get(k)!) : null) },
    LIVE: { idFromName: (n: string) => n, get: (id: string) => ({
      read: async () => states.get(id) ?? EMPTY,
      command: async (input: unknown) => { const r = applyCommand(states.get(id) ?? EMPTY, input, now); if (r.ok) states.set(id, r.state); return r; },
    }) },
  } as unknown as Env;
  const ctx = { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext;
  const realNow = Date.now;
  const send = async (req: Request) => {
    seen.push({ url: req.url, auth: req.headers.get("authorization") });
    if (down) throw new Error("network");
    Date.now = () => now;
    try { return await scanWorker.fetch(req, env, ctx); } finally { Date.now = realNow; }
  };
  const codes = { put: async (k: string, v: string) => void kv.set(k, v), delete: async (k: string) => void kv.delete(k) };
  const as = (userId: string) => new Service(db, codes, { userId, email: `${userId}@example.com` }, httpLiveGateway(send, BASE));
  db.reviewers.add("reviewer");
  return { db, kv, as, seen, overlay: async (path: string) => { Date.now = () => now; try { return await (await scanWorker.fetch(new Request(`${BASE}${path}/state`), env, ctx)).json() as { visible: boolean; svg?: string; seq: number; width?: number; height?: number }; } finally { Date.now = realNow; } }, tick: (ms: number) => { now += ms; }, setDown: (v: boolean) => { down = v; } };
}

async function campaignWithMoments(w: ReturnType<typeof world>) {
  await w.as("reviewer").seedDemoIndex();
  const james = w.as("james");
  const c = await james.createCampaign("Friday live show");
  const a = await james.createMoment(c.id, "Soup dumplings near you");
  await james.saveMomentDraft(a.id, { subject: "xiao long bao", start: "0:10", end: "0:40" });
  await james.publishMoment(a.id);
  const b = await james.createMoment(c.id, "Second stop");
  await james.saveMomentDraft(b.id, { subject: "xiao long bao", start: "1:00", end: "1:30" });
  return { james, c, a, b };
}

describe("live operator", () => {
  it("opens one channel per campaign; the view never carries the write key and the overlay link only reads", async () => {
    const w = world();
    const { james, c } = await campaignWithMoments(w);
    expect((await james.liveView(c.id)).overlayPath).toBeNull();
    await james.openLiveChannel(c.id);
    await james.openLiveChannel(c.id);
    expect(w.db.liveRows).toHaveLength(1);
    const row = w.db.liveRows[0]!;
    const view = await james.liveView(c.id);
    expect(view.overlayPath).toBe(`/live/o/${row.read_key}`);
    expect(JSON.stringify(view)).not.toContain(row.write_key);
    expect([...w.kv.values()].join()).not.toContain(row.write_key);
    expect(view.state).toMatchObject({ seq: 0, visible: false });
    // The write key is only ever sent in a header, never in a URL.
    expect(w.seen.every((r) => !r.url.includes(row.write_key))).toBe(true);
    expect(w.seen.every((r) => r.auth === `Bearer ${row.write_key}`)).toBe(true);
    // The read key cannot command the channel.
    const direct = await httpLiveGateway(async (req) => { const e = { CODES: { get: async (k: string) => (w.kv.has(k) ? JSON.parse(w.kv.get(k)!) : null) }, LIVE: { idFromName: (n: string) => n, get: () => ({ read: async () => EMPTY, command: async () => { throw new Error("must not run"); } }) } } as unknown as Env; return scanWorker.fetch(req, e, { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext); }, BASE)
      .command(row.id, row.read_key, { type: "hide", expectSeq: 0 }).catch((e) => String(e));
    expect(direct).toContain("401");
  });

  it("shows a published moment's own code, changes it, extends and hides, and the overlay follows", async () => {
    const w = world();
    const { james, c, a, b } = await campaignWithMoments(w);
    await james.openLiveChannel(c.id);
    const path = (await james.liveView(c.id)).overlayPath!;
    const shown = await james.liveCommand(c.id, { type: "show", momentId: a.id, expectSeq: 0, ttlSec: 30 }, BASE);
    expect(shown).toMatchObject({ ok: true, state: { seq: 1, visible: true, code: a.video_code, label: "Soup dumplings near you" } });
    const over = await w.overlay(path);
    expect(over.visible).toBe(true);
    const { decodeSvgNode: decodeSvg } = await import("../qr/verify-node");
    expect(decodeSvg(`<svg xmlns="http://www.w3.org/2000/svg" width="${over.width}" height="${over.height}" viewBox="0 0 ${over.width} ${over.height}">${over.svg}</svg>`)).toBe(`${BASE}/${a.video_code}`);
    await james.publishMoment(b.id);
    expect((await james.liveCommand(c.id, { type: "show", momentId: b.id, expectSeq: 1 }, BASE)).state.code).toBe(b.video_code);
    w.tick(100_000);
    expect((await james.liveCommand(c.id, { type: "extend", expectSeq: 2, ttlSec: 60 }, BASE)).ok).toBe(true);
    w.tick(50_000);
    expect((await w.overlay(path)).visible).toBe(true);
    expect((await james.liveCommand(c.id, { type: "hide", expectSeq: 3 }, BASE)).state.visible).toBe(false);
    expect((await w.overlay(path)).visible).toBe(false);
  });

  it("a stale screen or a second operator is refused and told what is really on air", async () => {
    const w = world();
    const { james, c, a } = await campaignWithMoments(w);
    await james.openLiveChannel(c.id);
    await james.liveCommand(c.id, { type: "show", momentId: a.id, expectSeq: 0 }, BASE);
    const stale = await james.liveCommand(c.id, { type: "hide", expectSeq: 0 }, BASE);
    expect(stale).toMatchObject({ ok: false, conflict: true, state: { seq: 1, visible: true, code: a.video_code } });
    await expect(james.liveCommand(c.id, { type: "hide" }, BASE)).rejects.toThrow("Reload the screen");
  });

  it("a card left alone hides itself, and the operator is told it ran out", async () => {
    const w = world();
    const { james, c, a } = await campaignWithMoments(w);
    await james.openLiveChannel(c.id);
    const path = (await james.liveView(c.id)).overlayPath!;
    await james.liveCommand(c.id, { type: "show", momentId: a.id, expectSeq: 0, ttlSec: 30 }, BASE);
    w.tick(31_000);
    expect((await w.overlay(path)).visible).toBe(false);
    expect((await james.liveView(c.id)).state).toMatchObject({ visible: false, timedOut: true });
    // No timeout is longer than 15 minutes, whatever is asked.
    const long = await james.liveCommand(c.id, { type: "show", momentId: a.id, expectSeq: 1, ttlSec: 99_999 }, BASE);
    expect(long.state.expiresInMs).toBe(900_000);
  });

  it("only this campaign's published, active, on-video moments can go on air", async () => {
    const w = world();
    const { james, c, a, b } = await campaignWithMoments(w);
    await james.openLiveChannel(c.id);
    await expect(james.liveCommand(c.id, { type: "show", momentId: b.id, expectSeq: 0 }, BASE)).rejects.toThrow("Publish this moment");
    const other = await james.createCampaign("Other show");
    await james.openLiveChannel(other.id);
    await expect(james.liveCommand(other.id, { type: "show", momentId: a.id, expectSeq: 0 }, BASE)).rejects.toBeInstanceOf(NotFoundError);
    await james.saveMomentDraft(a.id, { status: "paused" }); await james.publishMoment(a.id);
    await expect(james.liveCommand(c.id, { type: "show", momentId: a.id, expectSeq: 0 }, BASE)).rejects.toThrow("Publish this moment");
    await james.saveMomentDraft(a.id, { status: "active", linkOnly: true }); await james.publishMoment(a.id);
    await expect(james.liveCommand(c.id, { type: "show", momentId: a.id, expectSeq: 0 }, BASE)).rejects.toThrow("link only");
    const view = await james.liveView(c.id);
    expect(view.moments.map((m) => [m.ready, m.why])).toEqual([[false, "Link only"], [false, "Not published yet"]]);
    expect(view.state).toMatchObject({ seq: 0, visible: false });
  });

  it("another account sees nothing, and a viewer can watch but not command or open", async () => {
    const w = world();
    const { james, c, a } = await campaignWithMoments(w);
    await james.openLiveChannel(c.id);
    const eve = w.as("eve");
    await expect(eve.liveView(c.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(eve.openLiveChannel(c.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(eve.liveCommand(c.id, { type: "hide", expectSeq: 0 }, BASE)).rejects.toBeInstanceOf(NotFoundError);
    const account = (await james.account()).account;
    w.db.members.push({ account_id: account.id, user_id: "vic", role: "viewer" } as never);
    const vic = w.as("vic");
    expect((await vic.liveView(c.id)).overlayPath).toMatch(/^\/live\/o\//);
    await expect(vic.liveCommand(c.id, { type: "show", momentId: a.id, expectSeq: 0 }, BASE)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(vic.openLiveChannel(c.id)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("when the channel cannot be reached the view says so and a command reports that nothing changed", async () => {
    const w = world();
    const { james, c, a } = await campaignWithMoments(w);
    await james.openLiveChannel(c.id);
    w.setDown(true);
    expect((await james.liveView(c.id)).state).toBeNull();
    await expect(james.liveCommand(c.id, { type: "show", momentId: a.id, expectSeq: 0 }, BASE)).rejects.toBeInstanceOf(InputError);
    w.setDown(false);
    expect((await james.liveView(c.id)).state).toMatchObject({ seq: 0, visible: false });
    await expect(james.liveCommand((await james.createCampaign("No channel")).id, { type: "hide", expectSeq: 0 }, BASE)).rejects.toThrow("Open the live channel first");
  });
});
