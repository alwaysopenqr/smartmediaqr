import { describe, expect, it } from "vitest";
import { MemoryDb } from "./db";
import { QUICK_CAMPAIGN, Service } from "./service";

function world() {
  const db = new MemoryDb(), kv = new Map<string, string>();
  const codes = { put: async (k: string, v: string) => void kv.set(k, v), delete: async (k: string) => void kv.delete(k) };
  return { db, kv, as: (userId: string) => new Service(db, codes, { userId, email: `${userId}@example.com` }) };
}

describe("one-step start", () => {
  it("makes the campaign, the placement and a published code that leads to the address", async () => {
    const w = world(), james = w.as("james");
    const { placementId, campaignId } = await james.quickStart({ url: "www.example.com/offer", media: "print" });
    const { placement, campaign, live } = await james.placement(placementId);
    expect(campaign.name).toBe(QUICK_CAMPAIGN);
    expect(placement).toMatchObject({ name: "example.com (Print)", media: "print", campaign_id: campaignId });
    expect(live).toEqual({ source: "placement", destination: { kind: "url", url: "https://www.example.com/offer" } });
    expect(JSON.parse(w.kv.get(`p:${placement.code}`)!)).toMatchObject({ kind: "url", url: "https://www.example.com/offer", placementId, campaignId });
  });
  it("puts a second code in the same campaign, with its own code", async () => {
    const w = world(), james = w.as("james");
    const a = await james.quickStart({ url: "https://example.com/a", media: "tv" }), b = await james.quickStart({ url: "https://example.com/b", media: "ooh" });
    expect(b.campaignId).toBe(a.campaignId);
    const made = await w.db.placementsByCampaign(a.campaignId);
    expect(made.length).toBe(2); expect(new Set(made.map((p) => p.code)).size).toBe(2);
  });
  it("creates nothing for a bad address or media", async () => {
    const w = world(), james = w.as("james");
    await james.account();
    for (const bad of [{ url: "", media: "print" }, { url: "ftp://example.com", media: "print" }, { url: "https://localhost/x", media: "print" }, { url: "https://example.com", media: "radio" }]) await expect(james.quickStart(bad)).rejects.toThrow();
    expect((await james.listCampaigns()).campaigns.length).toBe(0);
    expect(w.kv.size).toBe(0);
  });
  it("forgives how an address is typed", async () => {
    const w = world(), james = w.as("james");
    const { placementId } = await james.quickStart({ url: "  HTTP://Example.com/menu ", media: "tv" });
    expect((await james.placement(placementId)).live).toEqual({ source: "placement", destination: { kind: "url", url: "https://example.com/menu" } });
    await expect(james.quickStart({ url: "Storefrontqr", media: "print" })).rejects.toThrow("Add the full address, like storefrontqr.com.");
    await expect(james.quickStart({ url: "   ", media: "print" })).rejects.toThrow("Type where a scan should go, like yourbusiness.com.");
  });
  it("an agency gives each client its own workspace, kept apart, and switches between them", async () => {
    const w = world(), agency = w.as("agency");
    await agency.quickStart({ url: "agency.example.com", media: "print" });
    const home = (await agency.account()).account;
    const bistro = await agency.createClient("  The Bistro ");
    const garage = await agency.createClient("Garage Co");
    expect(bistro).toMatchObject({ name: "The Bistro", parent_account_id: home.id });
    await expect(agency.createClient("the bistro")).rejects.toThrow("You already have a client with that name.");
    await expect(agency.createClient("  ")).rejects.toThrow();
    expect((await agency.workspaces()).map((x) => [x.name, x.client, x.current])).toEqual([[home.name, false, true], ["Garage Co", true, false], ["The Bistro", true, false]]);
    // Switched to a client: a new code lands in that client, and its list shows only its own.
    const inBistro = new Service(w.db, { put: async (k, v) => void w.kv.set(k, v), delete: async (k) => void w.kv.delete(k) }, { userId: "agency", email: "agency@example.com", accountId: await agency.switchTo(bistro.id) });
    expect((await inBistro.account()).account.id).toBe(bistro.id);
    await inBistro.quickStart({ url: "bistro.example.com", media: "tv" });
    expect((await inBistro.listCampaigns()).campaigns).toHaveLength(1);
    expect((await agency.listCampaigns()).campaigns).toHaveLength(1);
    expect((await inBistro.listCampaigns()).campaigns[0]!.id).not.toBe((await agency.listCampaigns()).campaigns[0]!.id);
    expect((await inBistro.workspaces()).find((x) => x.current)!.name).toBe("The Bistro");
    // A client is added under the agency's own workspace even while looking at a client.
    expect((await inBistro.createClient("Third")).parent_account_id).toBe(home.id);
    // Renaming: the owner can, a clash with another client is refused, and the codes stay where they were.
    await agency.renameWorkspace(bistro.id, "  Bistro on Main ");
    expect((await inBistro.account()).account.name).toBe("Bistro on Main");
    expect((await inBistro.listCampaigns()).campaigns).toHaveLength(1);
    await expect(agency.renameWorkspace(bistro.id, "garage co")).rejects.toThrow("You already have a client with that name.");
    await expect(agency.renameWorkspace(bistro.id, " ")).rejects.toThrow();
    await expect(w.as("mallory").renameWorkspace(bistro.id, "Mine now")).rejects.toThrow("Not found.");
    await agency.renameWorkspace(home.id, "Agency Two");
    expect((await agency.workspaces())[0]!.name).toBe("Agency Two");
    // Someone else cannot switch into, see or be handed any of it; a stale choice falls back to their own.
    const other = w.as("mallory"); await other.account();
    await expect(other.switchTo(bistro.id)).rejects.toThrow("Not found.");
    await expect(other.switchTo("nope")).rejects.toThrow("Not found.");
    const stale = new Service(w.db, { put: async () => {}, delete: async () => {} }, { userId: "mallory", email: "mallory@example.com", accountId: bistro.id });
    expect((await stale.account()).account.id).toBe((await other.account()).account.id);
    expect((await other.workspaces())).toHaveLength(1);
    // The garage never sees the bistro's code.
    const inGarage = new Service(w.db, { put: async () => {}, delete: async () => {} }, { userId: "agency", email: "agency@example.com", accountId: garage.id });
    expect((await inGarage.listCampaigns()).campaigns).toHaveLength(0);
  });
  it("keeps accounts apart", async () => {
    const w = world();
    const a = await w.as("james").quickStart({ url: "https://example.com/a", media: "print" });
    const b = await w.as("mallory").quickStart({ url: "https://example.com/b", media: "print" });
    expect(b.campaignId).not.toBe(a.campaignId);
    await expect(w.as("mallory").placement(a.placementId)).rejects.toThrow();
  });
});
