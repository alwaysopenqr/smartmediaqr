import type { Account, Campaign, Destination, Placement, Role } from "./domain";

export class CodeTakenError extends Error {}

/** Everything the app needs from the database. Supabase in the Worker, memory in tests and local dev. */
export interface Db {
  memberships(userId: string): Promise<{ account: Account; role: Role }[]>;
  createAccountWithOwner(name: string, userId: string): Promise<Account>;
  setAccountDefault(accountId: string, d: Destination | null): Promise<void>;
  campaigns(accountId: string): Promise<(Campaign & { placement_count: number })[]>;
  campaign(id: string): Promise<Campaign | null>;
  createCampaign(accountId: string, name: string): Promise<Campaign>;
  setCampaignEvergreen(id: string, d: Destination | null): Promise<void>;
  placementsByCampaign(campaignId: string): Promise<Placement[]>;
  placementsByAccount(accountId: string): Promise<Placement[]>;
  placement(id: string): Promise<Placement | null>;
  /** Throws CodeTakenError when the code exists. */
  createPlacement(p: Pick<Placement, "campaign_id" | "account_id" | "name" | "media" | "details" | "code">): Promise<Placement>;
  setPlacementDestination(id: string, d: Destination | null): Promise<void>;
  recordPublication(placementId: string, version: number, source: string, d: Destination | null, by: string): Promise<void>;
}

export class MemoryDb implements Db {
  accounts: Account[] = [];
  members: { account_id: string; user_id: string; role: Role }[] = [];
  campaignRows: Campaign[] = [];
  placementRows: Placement[] = [];
  publications: { placement_id: string; version: number; source: string; destination: Destination | null; by: string }[] = [];
  private tick = 0;
  private now() { return new Date(Date.UTC(2026, 11, 10, 0, 0, this.tick++)).toISOString(); }

  async memberships(userId: string) {
    return this.members.filter((m) => m.user_id === userId).map((m) => ({ account: this.accounts.find((a) => a.id === m.account_id)!, role: m.role }));
  }
  async createAccountWithOwner(name: string, userId: string) {
    const account: Account = { id: crypto.randomUUID(), name, kind: "advertiser", default_destination: null };
    this.accounts.push(account);
    this.members.push({ account_id: account.id, user_id: userId, role: "owner" });
    return account;
  }
  async setAccountDefault(accountId: string, d: Destination | null) { this.accounts.find((a) => a.id === accountId)!.default_destination = d; }
  async campaigns(accountId: string) {
    return this.campaignRows.filter((c) => c.account_id === accountId).sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map((c) => ({ ...c, placement_count: this.placementRows.filter((p) => p.campaign_id === c.id).length }));
  }
  async campaign(id: string) { return this.campaignRows.find((c) => c.id === id) ?? null; }
  async createCampaign(accountId: string, name: string) {
    const c: Campaign = { id: crypto.randomUUID(), account_id: accountId, name, evergreen_destination: null, created_at: this.now() };
    this.campaignRows.push(c);
    return c;
  }
  async setCampaignEvergreen(id: string, d: Destination | null) { this.campaignRows.find((c) => c.id === id)!.evergreen_destination = d; }
  async placementsByCampaign(campaignId: string) { return this.placementRows.filter((p) => p.campaign_id === campaignId); }
  async placementsByAccount(accountId: string) { return this.placementRows.filter((p) => p.account_id === accountId); }
  async placement(id: string) { return this.placementRows.find((p) => p.id === id) ?? null; }
  async createPlacement(p: Pick<Placement, "campaign_id" | "account_id" | "name" | "media" | "details" | "code">) {
    if (this.placementRows.some((x) => x.code === p.code)) throw new CodeTakenError(p.code);
    const row: Placement = { ...p, id: crypto.randomUUID(), destination: null, published_version: 0, published_at: null, created_at: this.now() };
    this.placementRows.push(row);
    return row;
  }
  async setPlacementDestination(id: string, d: Destination | null) { this.placementRows.find((p) => p.id === id)!.destination = d; }
  async recordPublication(placementId: string, version: number, source: string, d: Destination | null, by: string) {
    const p = this.placementRows.find((x) => x.id === placementId)!;
    p.published_version = version;
    p.published_at = this.now();
    this.publications.push({ placement_id: placementId, version, source, destination: d, by });
  }
}
