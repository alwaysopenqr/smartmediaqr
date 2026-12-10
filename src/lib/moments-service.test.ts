import { describe, expect, it } from "vitest";
import { DEMO_AT } from "../../fixtures/dumplings";
import scanWorker from "../scan-worker/handler";
import type { Env } from "../scan-worker/handler";
import { MemoryDb } from "./db";
import { InputError } from "./domain";
import { matchesSubject, parseStamp } from "./moment-domain";
import { NotFoundError, Service } from "./service";
import { shortLabel } from "../overlay/pack";

function world() {
  const db = new MemoryDb();
  const kv = new Map<string, string>();
  let failPut = false;
  const codes = { put: async (k: string, v: string) => { if (failPut && k.startsWith("m:")) throw new Error("kv down"); kv.set(k, v); }, delete: async (k: string) => void kv.delete(k) };
  const as = (userId: string) => new Service(db, codes, { userId, email: `${userId}@example.com` });
  /** A real scan through the scan Worker against the same store, with staging's simulation switches. */
  const scan = async (path: string) => {
    const env = { SIMULATE: "on", CODES: { get: async (k: string) => (kv.has(k) ? JSON.parse(kv.get(k)!) : null) } } as unknown as Env;
    const ctx = { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext;
    const res = await scanWorker.fetch(new Request(`https://s.test/${path}`, { headers: { "user-agent": "iPhone" } }), env, ctx);
    return { status: res.status, location: res.headers.get("location"), body: await res.text(), cache: res.headers.get("cache-control") };
  };
  db.reviewers.add("reviewer");
  return { db, kv, as, scan, kvFails: (v: boolean) => { failPut = v; } };
}

async function dumplingMoment(w: ReturnType<typeof world>) {
  await w.as("reviewer").seedDemoIndex();
  const james = w.as("james");
  const c = await james.createCampaign("Shanghai Soup Dumpling Crawl");
  const m = await james.createMoment(c.id, "Soup dumplings near you");
  await james.saveMomentDraft(m.id, { subject: "xiao long bao", start: "2:14", end: "2:51", evergreen: { label: "Watch the full crawl", url: "https://example.com/full" } });
  return { james, c, m };
}

describe("moments in the database", () => {
  it("a new moment has two permanent codes that show the default page until the first publish", async () => {
    const w = world();
    const { m } = await dumplingMoment(w);
    expect(m.video_code).not.toBe(m.description_code);
    for (const code of [m.video_code, m.description_code]) {
      const r = await w.scan(code);
      expect(r.status).toBe(200);
      expect(r.body).not.toContain("Lantern");
    }
    expect(w.kv.has(`m:${m.id}`)).toBe(false);
  });

  it("publishes a snapshot built from approved index entries matched by alias, and serves it by city", async () => {
    const w = world();
    const { james, m } = await dumplingMoment(w);
    expect(await james.publishMoment(m.id)).toEqual({ version: 1, changed: true });
    const irvine = await w.scan(`${m.video_code}?city=irvine&at=${DEMO_AT}`);
    expect(irvine.body).toContain("Lantern &amp; Steam");
    expect(irvine.body).toContain("Near Irvine");
    expect(irvine.cache).toContain("no-store");
    expect((await w.scan(`${m.description_code}?city=seattle&at=${DEMO_AT}`)).body).toContain("Pike Street Dumpling Co.");
    expect((await w.scan(`${m.video_code}?city=denver&at=${DEMO_AT}`)).body).toContain("No verified match");
    // The DIY and Italy entries are in the same index and never leak into this moment.
    expect(irvine.body).not.toContain("TorqPro");
    expect(w.kv.get(`m:${m.id}`)).not.toContain("Trenitalia");
  });

  it("draft edits never change what scans get until publish; publishing twice is a no-op", async () => {
    const w = world();
    const { james, m } = await dumplingMoment(w);
    await james.publishMoment(m.id);
    const before = (await w.scan(`${m.video_code}?city=irvine&at=${DEMO_AT}`)).body;
    await james.saveMomentDraft(m.id, { label: "Changed label", videoTitle: "Changed title" });
    expect((await w.scan(`${m.video_code}?city=irvine&at=${DEMO_AT}`)).body).toBe(before);
    expect((await james.moment(m.id)).state).toBe("changed");
    expect(await james.publishMoment(m.id)).toEqual({ version: 2, changed: true });
    expect(await james.publishMoment(m.id)).toEqual({ version: 2, changed: false });
    expect(w.db.momentPublications).toHaveLength(2);
    expect((await w.scan(`${m.video_code}?city=irvine&at=${DEMO_AT}`)).body).toContain("Changed title");
    expect((await james.moment(m.id)).state).toBe("published");
  });

  it("the preview is byte-for-byte what a scan gets, for every city and for the unknown area", async () => {
    const w = world();
    const { james, m } = await dumplingMoment(w);
    await james.publishMoment(m.id);
    for (const city of ["irvine", "seattle", "chicago", "denver"]) {
      const preview = await james.previewMoment(m.id, { source: "published", city, at: DEMO_AT });
      const live = await w.scan(`${m.video_code}?city=${city}&at=${DEMO_AT}`);
      // The live page carries the simulated time on its links; a real scan has none, like the preview.
      expect(live.body.replaceAll(`&amp;at=${encodeURIComponent(DEMO_AT)}`, "").replaceAll(`?at=${encodeURIComponent(DEMO_AT)}`, "").replaceAll(`at=${encodeURIComponent(DEMO_AT)}`, "")).toBe(preview.html);
      expect(preview.same).toBe(true);
    }
    expect((await james.previewMoment(m.id, { city: "", at: DEMO_AT })).kind).toBe("pick_city");
    await james.saveMomentDraft(m.id, { label: "Different" , videoTitle: "Different" });
    expect((await james.previewMoment(m.id, { city: "irvine", at: DEMO_AT })).same).toBe(false);
  });

  it("a failed write to the scan store is not mistaken for a publish", async () => {
    const w = world();
    const { james, m } = await dumplingMoment(w);
    w.kvFails(true);
    await expect(james.publishMoment(m.id)).rejects.toThrow("kv down");
    w.kvFails(false);
    const again = await james.publishMoment(m.id);
    expect(again.changed).toBe(true);
    expect(JSON.parse(w.kv.get(`m:${m.id}`)!).version).toBe(again.version);
  });

  it("pausing or retiring shows a safe fallback and the code is never pointed elsewhere", async () => {
    const w = world();
    const { james, m } = await dumplingMoment(w);
    await james.publishMoment(m.id);
    await james.saveMomentDraft(m.id, { status: "retired" });
    await james.publishMoment(m.id);
    const r = await w.scan(`${m.video_code}?city=irvine&at=${DEMO_AT}`);
    expect(r.status).toBe(200);
    expect(r.body).not.toContain("Lantern");
    expect(r.body).toContain("Watch the full crawl");
    await expect(james.setPlacementDestination(m.video_placement_id, { kind: "url", url: "https://example.com/elsewhere" })).rejects.toThrow(InputError);
    expect((await w.scan(`${m.video_code}`)).location).toBeNull();
  });

  it("publish says what is missing, and warns without blocking when there is no reviewed match", async () => {
    const w = world();
    const james = w.as("james");
    const c = await james.createCampaign("Weekend builds");
    const m = await james.createMoment(c.id, "Pocket holes");
    await expect(james.publishMoment(m.id)).rejects.toThrow("what the moment is about");
    await james.saveMomentDraft(m.id, { subject: "A thing nobody reviewed", action: "learn", local: false });
    const view = await james.moment(m.id);
    expect(view.problems).toEqual([]);
    expect(view.warnings.join(" ")).toContain("No reviewed match");
    expect((await james.publishMoment(m.id)).changed).toBe(true);
    const r = await w.scan(m.video_code);
    expect(r.status).toBe(200);
    expect(r.body).toContain("No verified match");
  });
});

describe("the reviewed index", () => {
  it("a suggestion is pending and reaches no page until a reviewer approves it", async () => {
    const w = world();
    const { james, m } = await dumplingMoment(w);
    const e = await james.suggestIndexEntry({ subject: "Soup dumplings", aliases: "xiao long bao, XLB", market: "denver", name: "Mile High Bao", branch: "LoDo", item: "Pork soup dumplings", source: "Restaurant's own menu page", actions: { site: "https://example.com/milehigh" } });
    expect(e.status).toBe("pending");
    await james.publishMoment(m.id);
    expect((await w.scan(`${m.video_code}?city=denver&at=${DEMO_AT}`)).body).not.toContain("Mile High Bao");
    expect((await james.moment(m.id)).suggestions.map((s) => s.id)).toEqual([e.id]);

    // Only a reviewer can see the queue or decide.
    await expect(james.reviewQueue()).rejects.toThrow(NotFoundError);
    await expect(james.reviewIndexEntry(e.id, "approved")).rejects.toThrow(NotFoundError);
    await w.as("reviewer").reviewIndexEntry(e.id, "approved");

    // Approved, but still not live: the creator publishes when ready.
    expect((await w.scan(`${m.video_code}?city=denver&at=${DEMO_AT}`)).body).not.toContain("Mile High Bao");
    expect((await james.moment(m.id)).state).toBe("changed");
    await james.publishMoment(m.id);
    expect((await w.scan(`${m.video_code}?city=denver&at=${DEMO_AT}`)).body).toContain("Mile High Bao");
  });

  it("matches exact names and reviewed aliases only", () => {
    const e = { subject: "Soup dumplings", aliases: ["xiao long bao", "XLB"] };
    expect(matchesSubject("  SOUP   dumplings ", e)).toBe(true);
    expect(matchesSubject("xlb", e)).toBe(true);
    expect(matchesSubject("dumplings", e)).toBe(false);
    expect(matchesSubject("Chinese restaurant", e)).toBe(false);
    expect(matchesSubject("", e)).toBe(false);
  });

  it("rejects unsafe links and unsupported areas in a suggestion", async () => {
    const w = world();
    const james = w.as("james");
    const base = { subject: "Soup dumplings", name: "X", item: "Y", source: "Menu" };
    await expect(james.suggestIndexEntry({ ...base, actions: { site: "http://example.com" } })).rejects.toThrow(InputError);
    await expect(james.suggestIndexEntry({ ...base, actions: { site: "https://localhost/x" } })).rejects.toThrow(InputError);
    await expect(james.suggestIndexEntry({ ...base, market: "atlantis" })).rejects.toThrow(InputError);
  });
});

describe("tenants and roles", () => {
  it("another account cannot read, edit, preview or publish a moment", async () => {
    const w = world();
    const { m } = await dumplingMoment(w);
    const other = w.as("mallory");
    await other.account();
    for (const call of [() => other.moment(m.id), () => other.saveMomentDraft(m.id, { label: "x" }), () => other.previewMoment(m.id, {}), () => other.publishMoment(m.id), () => other.moment("not-a-uuid")]) {
      await expect(call()).rejects.toThrow(NotFoundError);
    }
  });

  it("a viewer can preview but not save or publish", async () => {
    const w = world();
    const { james, m } = await dumplingMoment(w);
    const { account } = await james.account();
    w.db.members.push({ account_id: account.id, user_id: "vera", role: "viewer" });
    const vera = w.as("vera");
    expect((await vera.previewMoment(m.id, { city: "irvine" })).html).toContain("Lantern");
    await expect(vera.saveMomentDraft(m.id, { label: "x" })).rejects.toThrow("view but not change");
    await expect(vera.publishMoment(m.id)).rejects.toThrow("view but not change");
  });
});

describe("card label", () => {
  it("is cut at a word, never mid-word", () => {
    expect(shortLabel("Soup dumplings near you")).toBe("Soup dumplings near");
    expect(shortLabel("Short")).toBe("Short");
    expect(shortLabel("Supercalifragilisticexpialidocious").length).toBe(22);
  });
});

describe("timestamps", () => {
  it("reads m:ss, h:mm:ss and seconds", () => {
    expect(parseStamp("2:14")).toBe(134);
    expect(parseStamp("1:02:03")).toBe(3723);
    expect(parseStamp("45")).toBe(45);
    expect(() => parseStamp("soon")).toThrow(InputError);
  });
});
