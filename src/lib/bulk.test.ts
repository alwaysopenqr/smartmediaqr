import { describe, expect, it } from "vitest";
import { BULK, parseBulkPlacements } from "./bulk";

const tv = `name,media,station,market,daypart,Spot length
KTLA early :30,TV,KTLA,Los Angeles,Early news,30 s
"KABC late, :15",tv,KABC,Los Angeles,Late news,15 s`;

describe("bulk placement CSV", () => {
  it("reads a TV buy, quoted commas and form labels as headings", () => {
    const plan = parseBulkPlacements(tv);
    expect(plan.rows).toEqual([
      { name: "KTLA early :30", media: "tv", details: { station: "KTLA", market: "Los Angeles", daypart: "Early news", spot_length: "30 s" } },
      { name: "KABC late, :15", media: "tv", details: { station: "KABC", market: "Los Angeles", daypart: "Late news", spot_length: "15 s" } },
    ]);
    expect(plan.counts).toEqual([{ media: "tv", label: "TV", n: 2 }]);
    expect(plan.ignoredColumns).toEqual([]);
  });
  it("takes one kind for every row when there is no media column, and tabs", () => {
    const plan = parseBulkPlacements("Name\tOperator\tLocation\tLatitude, longitude\nFace 1\tOutfront\tI-405 at Jamboree\t33.68, -117.82", "ooh");
    expect(plan.rows[0]).toEqual({ name: "Face 1", media: "ooh", details: { operator: "Outfront", location: "I-405 at Jamboree", latlng: "33.68, -117.82" } });
  });
  it("keeps only the fields that belong to the row's media and lists columns it did not use", () => {
    const plan = parseBulkPlacements("name,media,station,publication,budget\nA,print,KTLA,Orange Coast,900\nB,billboard,,,");
    expect(plan.rows[0]!.details).toEqual({ publication: "Orange Coast" });
    expect(plan.rows[1]).toEqual({ name: "B", media: "ooh", details: {} });
    expect(plan.ignoredColumns).toEqual(["budget"]);
  });
  it("names bad rows and creates nothing", () => {
    expect(() => parseBulkPlacements("name,media\nA,tv\n,tv\nC,radio\nA,TV")).toThrow('Row 3 has no name. Row 4: "radio" is not TV, print, billboard or other. Row 5 repeats "A". Nothing was created.');
  });
  it("refuses a file with no name column, no media, no rows, or too many rows", () => {
    expect(() => parseBulkPlacements("station,media\nKTLA,tv")).toThrow('"name"');
    expect(() => parseBulkPlacements("name,station\nA,KTLA")).toThrow('"media" column');
    expect(() => parseBulkPlacements("name,media")).toThrow("no placements");
    expect(() => parseBulkPlacements("")).toThrow("Paste the list");
    expect(() => parseBulkPlacements("name,media\n" + Array.from({ length: BULK.maxRows + 1 }, (_, i) => `P${i},tv`).join("\n"))).toThrow("more than 200");
  });
});

import { MemoryDb } from "./db";
import { Service } from "./service";

describe("bulk create, in batches", () => {
  function world() {
    const db = new MemoryDb(), kv = new Map<string, string>();
    const codes = { put: async (k: string, v: string) => void kv.set(k, v), delete: async (k: string) => void kv.delete(k) };
    return { db, kv, as: (userId: string) => new Service(db, codes, { userId, email: `${userId}@example.com` }) };
  }
  it("creates each row with its own published code, and a retry adds nothing", async () => {
    const w = world(), james = w.as("james");
    const c = await james.createCampaign("Spring buy");
    const { rows } = parseBulkPlacements("name,media,station\nKTLA early,tv,KTLA\nKABC late,tv,KABC\nPage 14,print,");
    expect(await james.createPlacementsBatch(c.id, rows)).toEqual({ added: 3, skipped: 0 });
    const made = await w.db.placementsByCampaign(c.id);
    expect(new Set(made.map((p) => p.code)).size).toBe(3);
    for (const p of made) expect(JSON.parse(w.kv.get(`p:${p.code}`)!)).toMatchObject({ placementId: p.id, campaignId: c.id });
    expect(made.find((p) => p.name === "KTLA early")!.details).toEqual({ station: "KTLA" });
    expect(await james.createPlacementsBatch(c.id, rows)).toEqual({ added: 0, skipped: 3 });
    expect((await w.db.placementsByCampaign(c.id)).length).toBe(3);
  });
  it("refuses another account, an oversized batch and a bad row", async () => {
    const w = world(), james = w.as("james");
    const c = await james.createCampaign("Spring buy");
    await expect(w.as("mallory").createPlacementsBatch(c.id, [{ name: "X", media: "tv" }])).rejects.toThrow();
    await expect(james.createPlacementsBatch(c.id, Array.from({ length: BULK.batch + 1 }, (_, i) => ({ name: `P${i}`, media: "tv" })))).rejects.toThrow("Reload");
    await expect(james.createPlacementsBatch(c.id, [{ name: "X", media: "radio" }])).rejects.toThrow("Choose TV");
    expect((await w.db.placementsByCampaign(c.id)).length).toBe(0);
  });
});
