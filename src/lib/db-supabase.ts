import type { SupabaseClient } from "@supabase/supabase-js";
import { CodeTakenError, type Db } from "./db";
import type { Account, Campaign, Destination, Placement, Role } from "./domain";

function ok<T>(res: { data: T | null; error: { message: string; code?: string } | null }): T {
  if (res.error) throw new Error(`database: ${res.error.message}`);
  return res.data as T;
}

/** Db over Supabase with the service role. Membership is checked by Service, not here. */
export class SupabaseDb implements Db {
  constructor(private sb: SupabaseClient) {}

  async memberships(userId: string) {
    const rows = ok(await this.sb.from("account_members").select("role, created_at, accounts(*)").eq("user_id", userId).order("created_at"));
    return (rows as unknown as { role: Role; accounts: Account }[]).map((r) => ({ account: r.accounts, role: r.role }));
  }
  async createAccountWithOwner(name: string, userId: string) {
    return ok(await this.sb.rpc("create_account_with_owner", { p_name: name, p_user_id: userId })) as Account;
  }
  async setAccountDefault(accountId: string, d: Destination | null) {
    ok(await this.sb.from("accounts").update({ default_destination: d }).eq("id", accountId).select("id"));
  }
  async campaigns(accountId: string) {
    const rows = ok(await this.sb.from("campaigns").select("*, placements(count)").eq("account_id", accountId).order("created_at", { ascending: false }));
    return (rows as unknown as (Campaign & { placements: { count: number }[] })[]).map(({ placements, ...c }) => ({ ...c, placement_count: placements[0]?.count ?? 0 }));
  }
  async campaign(id: string) {
    return ok(await this.sb.from("campaigns").select("*").eq("id", id).maybeSingle()) as Campaign | null;
  }
  async createCampaign(accountId: string, name: string) {
    return ok(await this.sb.from("campaigns").insert({ account_id: accountId, name }).select("*").single()) as Campaign;
  }
  async setCampaignEvergreen(id: string, d: Destination | null) {
    ok(await this.sb.from("campaigns").update({ evergreen_destination: d }).eq("id", id).select("id"));
  }
  async placementsByCampaign(campaignId: string) {
    return ok(await this.sb.from("placements").select("*").eq("campaign_id", campaignId).order("created_at")) as Placement[];
  }
  async placementsByAccount(accountId: string) {
    return ok(await this.sb.from("placements").select("*").eq("account_id", accountId)) as Placement[];
  }
  async placement(id: string) {
    return ok(await this.sb.from("placements").select("*").eq("id", id).maybeSingle()) as Placement | null;
  }
  async createPlacement(p: Pick<Placement, "campaign_id" | "account_id" | "name" | "media" | "details" | "code">) {
    const res = await this.sb.from("placements").insert(p).select("*").single();
    if (res.error?.code === "23505") throw new CodeTakenError(p.code);
    return ok(res) as Placement;
  }
  async setPlacementDestination(id: string, d: Destination | null) {
    ok(await this.sb.from("placements").update({ destination: d }).eq("id", id).select("id"));
  }
  async recordPublication(placementId: string, version: number, source: string, d: Destination | null, by: string) {
    ok(await this.sb.rpc("record_publication", { p_placement_id: placementId, p_version: version, p_source: source, p_destination: d, p_by: by }));
  }
}
