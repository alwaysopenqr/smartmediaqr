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
  it("keeps accounts apart", async () => {
    const w = world();
    const a = await w.as("james").quickStart({ url: "https://example.com/a", media: "print" });
    const b = await w.as("mallory").quickStart({ url: "https://example.com/b", media: "print" });
    expect(b.campaignId).not.toBe(a.campaignId);
    await expect(w.as("mallory").placement(a.placementId)).rejects.toThrow();
  });
});
