import { describe, expect, it } from "vitest";
import { MemoryDb } from "./db";
import { Service } from "./service";

function world() {
  const db = new MemoryDb(), kv = new Map<string, string>();
  const codes = { put: async (k: string, v: string) => void kv.set(k, v), delete: async (k: string) => void kv.delete(k) };
  return { db, as: (userId: string, accountId?: string) => new Service(db, codes, { userId, email: `${userId}@example.com`, accountId }) };
}
const NOW = new Date("2026-12-12T12:00:00Z"), LATER = new Date("2026-12-20T12:00:00Z");

describe("invitation links", () => {
  it("lets one person join as a viewer: they see the campaign and cannot change it", async () => {
    const w = world(), owner = w.as("owner");
    const { campaignId } = await owner.quickStart({ url: "example.com", media: "print" });
    const home = (await owner.account()).account;
    const { token } = await owner.createInvite("viewer", NOW);
    expect(token).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(await Service.invitePreview(w.db, token, NOW)).toEqual({ workspace: home.name, role: "viewer", state: "open" });
    const vera = w.as("vera");
    expect(await vera.acceptInvite(token, NOW)).toBe(home.id);
    // Joining before ever opening the dashboard does not also make her an account of her own.
    expect((await vera.workspaces()).map((x) => [x.name, x.role])).toEqual([[home.name, "viewer"]]);
    expect((await vera.campaign(campaignId)).campaign.id).toBe(campaignId);
    await expect(vera.createCampaign("Mine")).rejects.toThrow(/view/i);
    await expect(vera.createInvite("editor", NOW)).rejects.toThrow("Only the owner can manage who has access.");
    expect(await vera.team(NOW)).toBeNull();
    // The owner sees who joined, and the used link is no longer shown.
    expect(await owner.team(NOW)).toMatchObject([{ role: "viewer", state: "joined", token: null, joinedEmail: "vera@example.com" }]);
  });
  it("works once: a second person is refused, the first can open it again", async () => {
    const w = world(), owner = w.as("owner"); await owner.account();
    const { token } = await owner.createInvite("editor", NOW);
    const home = (await owner.account()).account;
    await w.as("ed").acceptInvite(token, NOW);
    expect(await w.as("ed").acceptInvite(token, NOW)).toBe(home.id);
    await expect(w.as("mallory").acceptInvite(token, NOW)).rejects.toThrow("already used");
    expect((await w.as("mallory").workspaces()).some((x) => x.id === home.id)).toBe(false);
    expect(await Service.invitePreview(w.db, token, NOW)).toMatchObject({ state: "used" });
    // An editor can change things.
    const ed = w.as("ed", home.id);
    expect((await ed.createCampaign("Spring")).account_id).toBe(home.id);
  });
  it("expires after seven days, and a wrong or malformed link is Not found", async () => {
    const w = world(), owner = w.as("owner"); await owner.account();
    const { token } = await owner.createInvite("viewer", NOW);
    await expect(w.as("late").acceptInvite(token, LATER)).rejects.toThrow("expired");
    expect(await Service.invitePreview(w.db, token, LATER)).toMatchObject({ state: "expired" });
    expect(await owner.team(LATER)).toMatchObject([{ state: "expired", token: null }]);
    for (const bad of ["x".repeat(32), "", null, token.slice(0, 31) + (token.endsWith("A") ? "B" : "A"), "'; drop table x; --"]) {
      await expect(Service.invitePreview(w.db, bad, NOW)).rejects.toThrow("Not found.");
      await expect(w.as("late").acceptInvite(bad, NOW)).rejects.toThrow("Not found.");
    }
    await expect(owner.createInvite("owner", NOW)).rejects.toThrow("Choose whether");
  });
  it("removing an invitation takes access away, and only the owner can", async () => {
    const w = world(), owner = w.as("owner");
    const { campaignId } = await owner.quickStart({ url: "example.com", media: "print" });
    const { token } = await owner.createInvite("viewer", NOW);
    const open = await owner.createInvite("editor", NOW);
    const vera = w.as("vera"); await vera.acceptInvite(token, NOW);
    const [a, b] = (await owner.team(NOW))!;
    const joined = [a!, b!].find((i) => i.state === "joined")!, pending = [a!, b!].find((i) => i.state === "open")!;
    await expect(w.as("mallory").removeInvite(joined.id)).rejects.toThrow("Not found.");
    await owner.removeInvite(joined.id);
    await expect(vera.campaign(campaignId)).rejects.toThrow("Not found.");
    // A removed pending link stops working at once.
    await owner.removeInvite(pending.id);
    await expect(w.as("ed").acceptInvite(open.token, NOW)).rejects.toThrow("Not found.");
    expect(await owner.team(NOW)).toEqual([]);
    // The owner is still the owner.
    expect((await owner.account()).role).toBe("owner");
  });
  it("invites to the client on screen, not to the agency's other clients", async () => {
    const w = world(), agency = w.as("agency"); await agency.account();
    const bistro = await agency.createClient("The Bistro"), garage = await agency.createClient("Garage Co");
    const inBistro = w.as("agency", bistro.id);
    const { token } = await inBistro.createInvite("viewer", NOW);
    const vera = w.as("vera"); await vera.acceptInvite(token, NOW);
    expect((await vera.workspaces()).map((x) => x.name)).toEqual(["The Bistro"]);
    await expect(vera.switchTo(garage.id)).rejects.toThrow("Not found.");
    // Someone already in the workspace opening a link is let through without using it up.
    expect(await inBistro.acceptInvite((await inBistro.createInvite("editor", NOW)).token, NOW)).toBe(bistro.id);
    expect((await inBistro.team(NOW))!.filter((i) => i.state === "open")).toHaveLength(1);
  });
});
