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

describe("a reviewer corrects an entry's facts", () => {
  const facts = (over: Record<string, unknown> = {}) => ({ source: "The restaurant's own menu page", verifiedOn: "2026-12-09", hoursVerified: true, hours: ["", "17:00-22:00", "17:00-22:00", "17:00-22:00", "17:00-22:00", "11:00-14:30, 17:00-23:00", "17:00-23:00"], pickup: true, ...over });
  const lantern = async (w: ReturnType<typeof world>) => (await w.as("reviewer").reviewQueue()).approved.find((e) => e.result.name === "Lantern & Steam")!;

  it("new hours reach scans only when the creator publishes again", async () => {
    const w = world();
    const { james, m } = await dumplingMoment(w);
    await james.publishMoment(m.id);
    const before = (await w.scan(`${m.video_code}?city=irvine&at=${DEMO_AT}`)).body;
    const e = await lantern(w);
    const edited = await w.as("reviewer").editIndexEntry(e.id, facts());
    expect(edited.result.hours![0]).toBeUndefined();
    expect(edited.result.hours![5]).toEqual([["11:00", "14:30"], ["17:00", "23:00"]]);
    expect(edited.result.pickup).toBe(true);
    expect(edited.result.name).toBe("Lantern & Steam");
    expect(edited.reviewed_by).toBe("reviewer");
    expect((await w.scan(`${m.video_code}?city=irvine&at=${DEMO_AT}`)).body).toBe(before);
    expect(await james.publishMoment(m.id)).toEqual({ version: 2, changed: true });
    expect((await w.scan(`${m.video_code}?city=irvine&at=${DEMO_AT}`)).body).not.toBe(before);
  });

  it("hours marked not verified are removed, so the page never shows open or closed", async () => {
    const w = world();
    const { james, m } = await dumplingMoment(w);
    const e = await lantern(w);
    const edited = await w.as("reviewer").editIndexEntry(e.id, facts({ hoursVerified: false, pickup: false }));
    expect(edited.result.hours).toBeUndefined();
    expect(edited.result.pickup).toBeUndefined();
    await james.publishMoment(m.id);
    const page = (await w.scan(`${m.video_code}?city=irvine&at=${DEMO_AT}`)).body;
    expect(page).toContain("Hours not verified");
  });

  it("an item marked no longer offered stops being a match and the page says so", async () => {
    const w = world();
    const { james, m } = await dumplingMoment(w);
    const e = await lantern(w);
    await w.as("reviewer").editIndexEntry(e.id, facts({ itemRemovedOn: "2026-12-08" }));
    await james.publishMoment(m.id);
    const page = (await w.scan(`${m.video_code}?city=irvine&at=${DEMO_AT}`)).body;
    expect(page).not.toMatch(/<h1>Lantern/);
    expect(page).toContain("Lantern &amp; Steam no longer lists");
  });

  it("refuses bad hours, future dates and a missing source, and changes nothing", async () => {
    const w = world();
    await dumplingMoment(w);
    const e = await lantern(w);
    const r = w.as("reviewer");
    await expect(r.editIndexEntry(e.id, facts({ hours: ["9-5"] }))).rejects.toThrow("Sunday: write hours like 11:00-21:00.");
    await expect(r.editIndexEntry(e.id, facts({ hours: ["", "22:00-02:00"] }))).rejects.toThrow("Monday: closing has to be after opening");
    await expect(r.editIndexEntry(e.id, facts({ verifiedOn: "2999-01-01" }))).rejects.toThrow("cannot be in the future");
    await expect(r.editIndexEntry(e.id, facts({ source: "" }))).rejects.toBeInstanceOf(InputError);
    await expect(r.editIndexEntry(e.id, facts({ timeZone: "Mars/Olympus" }))).rejects.toThrow("Unknown time zone");
    expect((await lantern(w)).result).toEqual(e.result);
  });

  it("only a reviewer can edit, and an edit cannot change the name, item, links or photo", async () => {
    const w = world();
    const { james } = await dumplingMoment(w);
    const e = await lantern(w);
    await expect(james.editIndexEntry(e.id, facts())).rejects.toBeInstanceOf(NotFoundError);
    const edited = await w.as("reviewer").editIndexEntry(e.id, facts({ name: "Evil", item: "Other", actions: { site: "https://evil.example" }, photo: { kind: "merchant" }, match: "close", id: "x" }));
    expect(edited.result.name).toBe(e.result.name);
    expect(edited.result.item.name).toBe(e.result.item.name);
    expect(edited.result.actions).toEqual(e.result.actions);
    expect(edited.result.photo).toEqual(e.result.photo);
    expect(edited.result.match).toBe(e.result.match);
  });
});

describe("a reviewer attaches a permitted photo", () => {
  const PREFIX = "https://store.test/storage/v1/object/public/page-photos/";
  const URL_ = `${PREFIX}index/0b9f6a52-1c1e-4f6e-9a0b-2f8f0e1d2c3b.jpg`;
  const photo = (over: Record<string, unknown> = {}) => ({ url: URL_, kind: "merchant", credit: "Lantern & Steam", alt: "A steamer basket of soup dumplings", basis: "Owner emailed it and agreed to its use on this page", ...over });
  const lantern = async (w: ReturnType<typeof world>) => (await w.as("reviewer").reviewQueue()).approved.find((e) => e.result.name === "Lantern & Steam")!;

  it("shows the photo with its credit after the creator publishes, and never publishes the permission record", async () => {
    const w = world();
    const { james, m } = await dumplingMoment(w);
    await james.publishMoment(m.id);
    const before = (await w.scan(`${m.video_code}?city=irvine&at=${DEMO_AT}`)).body;
    expect(before).toContain("Illustration, not a photo of this place");
    const e = await lantern(w);
    const saved = await w.as("reviewer").setIndexPhoto(e.id, photo(), PREFIX);
    expect(saved.result.photo).toMatchObject({ kind: "merchant", url: URL_, credit: "Lantern & Steam" });
    expect(saved.result.photoPermission).toMatchObject({ basis: "Owner emailed it and agreed to its use on this page", recordedBy: "reviewer" });
    expect((await w.scan(`${m.video_code}?city=irvine&at=${DEMO_AT}`)).body).toBe(before);   // not until the creator publishes
    await james.publishMoment(m.id);
    const after = (await w.scan(`${m.video_code}?city=irvine&at=${DEMO_AT}`)).body;
    expect(after).toContain(`<img src="${URL_}" alt="A steamer basket of soup dumplings"`);
    expect(after).toContain("Photo: Lantern &amp; Steam");
    expect(after).not.toContain("Illustration, not a photo of this place");
    // The paperwork stays on the index entry: not on the page, not in what the scan Worker stores.
    expect(after).not.toContain("Owner emailed");
    expect([...w.kv.values()].join("\n")).not.toMatch(/Owner emailed|photoPermission/);
  });

  it("refuses a photo from another site, a missing credit, description or reason, and anyone who is not a reviewer", async () => {
    const w = world();
    await dumplingMoment(w);
    const e = await lantern(w), r = w.as("reviewer");
    await expect(r.setIndexPhoto(e.id, photo({ url: "https://othersite.example/dumplings.jpg" }), PREFIX)).rejects.toThrow(/another site/);
    await expect(r.setIndexPhoto(e.id, photo({ url: `${PREFIX}some-account/0b9f6a52-1c1e-4f6e-9a0b-2f8f0e1d2c3b.jpg` }), PREFIX)).rejects.toThrow(/another site/);
    await expect(r.setIndexPhoto(e.id, photo({ kind: "generated" }), PREFIX)).rejects.toThrow(/supplied the photo or it is licensed/);
    await expect(r.setIndexPhoto(e.id, photo({ credit: " " }), PREFIX)).rejects.toThrow(/Credit/);
    await expect(r.setIndexPhoto(e.id, photo({ alt: "" }), PREFIX)).rejects.toThrow(/Describe/);
    await expect(r.setIndexPhoto(e.id, photo({ basis: "ok" }), PREFIX)).rejects.toThrow(/why this photo may be used/);
    await expect(r.setIndexPhoto(e.id, photo(), null)).rejects.toThrow(/not set up/);
    await expect(w.as("james").setIndexPhoto(e.id, photo(), PREFIX)).rejects.toThrow("Not found.");
    await expect(w.as("james").indexPhotoFolder()).rejects.toThrow("Not found.");
    expect((await lantern(w)).result.photo.kind).toBe("illustration");
  });

  it("goes back to the illustration when the photo is removed, and forgets the permission record", async () => {
    const w = world();
    const { james, m } = await dumplingMoment(w);
    const e = await lantern(w), r = w.as("reviewer");
    await r.setIndexPhoto(e.id, photo(), PREFIX);
    const removed = await r.setIndexPhoto(e.id, { remove: true }, PREFIX);
    expect(removed.result.photo).toEqual({ kind: "illustration", palette: e.result.photo.palette });
    expect(removed.result.photoPermission).toBeUndefined();
    await james.publishMoment(m.id);
    expect((await w.scan(`${m.video_code}?city=irvine&at=${DEMO_AT}`)).body).toContain("Illustration, not a photo of this place");
  });
});

describe("link-only moments", () => {
  it("are in the description lines and not in the overlay manifest; both codes still work", async () => {
    const { exportPack } = await import("../overlay/pack");
    const w = world();
    const { james, c, m } = await dumplingMoment(w);
    const other = await james.createMoment(c.id, "Second stop");
    await james.saveMomentDraft(other.id, { subject: "xiao long bao", start: "5:00", end: "5:20" });
    await james.saveMomentDraft(m.id, { linkOnly: true });
    await james.publishMoment(m.id);
    const rows = [await james.moment(m.id), await james.moment(other.id)].map((x) => ("row" in x ? (x as any).row : x));
    const pack = exportPack("https://s.test", rows);
    expect(pack.manifest.moments.map((x) => x.id)).toEqual([other.id]);
    expect(pack.description).toContain(`https://s.test/${m.description_code}`);
    expect(pack.description).toContain(`https://s.test/${other.description_code}`);
    for (const code of [m.video_code, m.description_code]) expect((await w.scan(`${code}?city=irvine&at=${DEMO_AT}`)).body).toContain("Near Irvine");
    await james.saveMomentDraft(m.id, { linkOnly: false });
    const back = exportPack("https://s.test", [("row" in (await james.moment(m.id)) ? ((await james.moment(m.id)) as any).row : await james.moment(m.id))]);
    expect(back.manifest.moments).toHaveLength(1);
  });
});
