import type { SupabaseClient } from "@supabase/supabase-js";
import { CodeTakenError, ConflictError, type ApiToken, type Db, type Invitation, type Lead, type LiveChannel, type ReportLink } from "./db";
import type { IndexEntry, MomentDraft, MomentRow, ReviewStatus } from "./moment-domain";
import type { Moment } from "../moments/types";
import type { Outcome } from "./metrics";
import type { AiringRow } from "./airings";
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
  async createClientAccount(name: string, parentId: string, userId: string) {
    const account = (ok(await this.sb.from("accounts").insert({ name, parent_account_id: parentId }).select("*")) as Account[])[0]!;
    const member = await this.sb.from("account_members").insert({ account_id: account.id, user_id: userId, role: "owner" }).select("account_id");
    // Two writes: if the second fails, take the first back so no workspace is left without an owner.
    if (member.error) { await this.sb.from("accounts").delete().eq("id", account.id); ok(member); }
    ok(await this.sb.from("accounts").update({ kind: "agency" }).eq("id", parentId).select("id"));
    return account;
  }
  async createAccountWithOwner(name: string, userId: string) {
    return ok(await this.sb.rpc("create_account_with_owner", { p_name: name, p_user_id: userId })) as Account;
  }
  async setAccountDefault(accountId: string, d: Destination | null) {
    ok(await this.sb.from("accounts").update({ default_destination: d }).eq("id", accountId).select("id"));
  }
  async renameAccount(accountId: string, name: string) { ok(await this.sb.from("accounts").update({ name }).eq("id", accountId).select("id")); }
  async account(id: string) { return (ok(await this.sb.from("accounts").select("*").eq("id", id).limit(1)) as Account[])[0] ?? null; }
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
  async createPlacement(p: Pick<Placement, "campaign_id" | "account_id" | "name" | "media" | "details" | "code"> & { destination?: Destination | null }) {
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

  async isReviewer(userId: string) {
    return !!ok(await this.sb.from("platform_reviewers").select("user_id").eq("user_id", userId).maybeSingle());
  }
  async createMoment(m: Pick<MomentRow, "id" | "account_id" | "campaign_id" | "draft" | "video_placement_id" | "video_code" | "description_placement_id" | "description_code">) {
    return ok(await this.sb.from("moments").insert(m).select("*").single()) as MomentRow;
  }
  async moment(id: string) {
    return ok(await this.sb.from("moments").select("*").eq("id", id).maybeSingle()) as MomentRow | null;
  }
  async momentsByCampaign(campaignId: string) {
    return ok(await this.sb.from("moments").select("*").eq("campaign_id", campaignId).order("created_at")) as MomentRow[];
  }
  async saveMomentDraft(id: string, draft: MomentDraft) {
    ok(await this.sb.from("moments").update({ draft, updated_at: new Date().toISOString() }).eq("id", id).select("id"));
  }
  async recordMomentPublication(id: string, expectedVersion: number, snapshot: Moment, by: string) {
    const res = await this.sb.rpc("record_moment_publication", { p_moment_id: id, p_expected_version: expectedVersion, p_snapshot: snapshot, p_by: by });
    if (res.error?.message.includes("version_conflict")) throw new ConflictError("version moved");
    ok(res);
  }
  async confirmMomentPublication(id: string, version: number, hash: string) {
    ok(await this.sb.from("moments").update({ published_hash: hash }).eq("id", id).eq("published_version", version).select("id"));
  }
  async createIndexEntry(e: Pick<IndexEntry, "subject" | "aliases" | "market" | "result" | "status" | "account_id" | "submitted_by">) {
    return ok(await this.sb.from("index_entries").insert(e).select("*").single()) as IndexEntry;
  }
  async indexEntry(id: string) {
    return ok(await this.sb.from("index_entries").select("*").eq("id", id).maybeSingle()) as IndexEntry | null;
  }
  async approvedIndex() { return this.indexByStatus("approved"); }
  async indexByStatus(status: ReviewStatus) {
    return ok(await this.sb.from("index_entries").select("*").eq("status", status).order("created_at").limit(2000)) as IndexEntry[];
  }
  async indexByAccount(accountId: string) {
    return ok(await this.sb.from("index_entries").select("*").eq("account_id", accountId).order("created_at").limit(500)) as IndexEntry[];
  }
  async reviewIndexEntry(id: string, status: ReviewStatus, by: string, note: string | null) {
    ok(await this.sb.from("index_entries").update({ status, reviewed_by: by, reviewed_at: new Date().toISOString(), review_note: note }).eq("id", id).select("id"));
  }
  async updateIndexResult(id: string, result: IndexEntry["result"], by: string) {
    ok(await this.sb.from("index_entries").update({ result, reviewed_by: by, reviewed_at: new Date().toISOString() }).eq("id", id).select("id"));
  }

  async airingsByCampaign(campaignId: string) {
    const rows = ok(await this.sb.from("airings").select("*").eq("campaign_id", campaignId).order("aired_at").limit(2000)) as AiringRow[];
    return rows.map((r) => ({ ...r, aired_at: new Date(r.aired_at).toISOString() }));
  }
  async addAirings(rows: Pick<AiringRow, "account_id" | "campaign_id" | "station" | "aired_at" | "spot_seconds" | "zone" | "created_by">[]) {
    if (!rows.length) return 0;
    // The unique index is on an expression, so duplicates are skipped by reading first rather than by upsert.
    const have = new Set((await this.airingsByCampaign(rows[0]!.campaign_id)).map((a) => `${a.station.toLowerCase()}|${a.aired_at}`));
    const fresh = rows.filter((r) => !have.has(`${r.station.toLowerCase()}|${new Date(r.aired_at).toISOString()}`));
    if (fresh.length) ok(await this.sb.from("airings").insert(fresh).select("id"));
    return fresh.length;
  }
  async deleteAirings(campaignId: string) { ok(await this.sb.from("airings").delete().eq("campaign_id", campaignId).select("id")); }
  async createInvitation(row: Pick<Invitation, "account_id" | "role" | "token" | "created_by" | "expires_at">) { return (ok(await this.sb.from("invitations").insert(row).select("*")) as Invitation[])[0]!; }
  async invitationsByAccount(accountId: string) { return ok(await this.sb.from("invitations").select("*").eq("account_id", accountId).order("created_at", { ascending: false })) as Invitation[]; }
  async invitationByToken(token: string) { return (ok(await this.sb.from("invitations").select("*").eq("token", token).limit(1)) as Invitation[])[0] ?? null; }
  async acceptInvitation(id: string, userId: string, email: string, at: string) {
    // The "is null" filter makes this a compare-and-set: two people with the same link cannot both get in.
    const rows = ok(await this.sb.from("invitations").update({ accepted_by: userId, accepted_email: email, accepted_at: at }).eq("id", id).is("accepted_by", null).select("id")) as { id: string }[];
    return rows.length === 1;
  }
  async deleteInvitation(id: string, accountId: string) { ok(await this.sb.from("invitations").delete().eq("id", id).eq("account_id", accountId).select("id")); }
  async addMember(accountId: string, userId: string, role: Role) { ok(await this.sb.from("account_members").upsert({ account_id: accountId, user_id: userId, role }, { onConflict: "account_id,user_id", ignoreDuplicates: true }).select("account_id")); }
  async removeMember(accountId: string, userId: string) { ok(await this.sb.from("account_members").delete().eq("account_id", accountId).eq("user_id", userId).select("account_id")); }
  async reportLinkByCampaign(campaignId: string) { return (ok(await this.sb.from("report_links").select("*").eq("campaign_id", campaignId).limit(1)) as ReportLink[])[0] ?? null; }
  async reportLinkByToken(token: string) { return (ok(await this.sb.from("report_links").select("*").eq("token", token).limit(1)) as ReportLink[])[0] ?? null; }
  async createReportLink(row: Pick<ReportLink, "account_id" | "campaign_id" | "token" | "created_by">) {
    // Two taps at once: the unique campaign_id keeps one row, and both callers get it.
    const res = await this.sb.from("report_links").upsert(row, { onConflict: "campaign_id", ignoreDuplicates: true }).select("*");
    const made = (ok(res) as ReportLink[])[0];
    return made ?? (await this.reportLinkByCampaign(row.campaign_id))!;
  }
  async createLead(row: Omit<Lead, "id" | "created_at">) { ok(await this.sb.from("leads").insert(row).select("id")); }
  async leadsByPlacement(placementId: string, limit: number) { return ok(await this.sb.from("leads").select("*").eq("placement_id", placementId).order("created_at", { ascending: false }).limit(limit)) as Lead[]; }
  async countLeadsSince(placementId: string, since: string) { const res = await this.sb.from("leads").select("id", { count: "exact", head: true }).eq("placement_id", placementId).gte("created_at", since); if (res.error) throw new Error(res.error.message); return res.count ?? 0; }
  async recentLeadTimes(accountId: string, since: string, limit: number) { return ok(await this.sb.from("leads").select("placement_id, created_at").eq("account_id", accountId).gte("created_at", since).order("created_at", { ascending: false }).limit(limit)) as { placement_id: string; created_at: string }[]; }
  async deleteLead(id: string, placementId: string) { ok(await this.sb.from("leads").delete().eq("id", id).eq("placement_id", placementId).select("id")); }
  async purgeLeads(before: string) { ok(await this.sb.from("leads").delete().lt("created_at", before).select("id")); }
  async deleteReportLink(campaignId: string) { ok(await this.sb.from("report_links").delete().eq("campaign_id", campaignId).select("id")); }

  async liveChannelByCampaign(campaignId: string) {
    return ok(await this.sb.from("live_channels").select("*").eq("campaign_id", campaignId).maybeSingle()) as LiveChannel | null;
  }
  async createLiveChannel(c: Pick<LiveChannel, "id" | "account_id" | "campaign_id" | "read_key" | "write_key" | "created_by">) {
    // Two people opening the channel at once: the first insert wins and both get that one.
    const made = await this.sb.from("live_channels").upsert(c, { onConflict: "campaign_id", ignoreDuplicates: true }).select("*").maybeSingle();
    return (ok(made) as LiveChannel | null) ?? (await this.liveChannelByCampaign(c.campaign_id))!;
  }

  async createApiToken(t: Pick<ApiToken, "account_id" | "name" | "token_hash" | "scopes" | "created_by">) {
    return ok(await this.sb.from("api_tokens").insert(t).select("*").single()) as ApiToken;
  }
  async apiTokens(accountId: string) {
    return ok(await this.sb.from("api_tokens").select("*").eq("account_id", accountId).order("created_at")) as ApiToken[];
  }
  async apiTokenByHash(hash: string) {
    return ok(await this.sb.from("api_tokens").select("*").eq("token_hash", hash).maybeSingle()) as ApiToken | null;
  }
  async revokeApiToken(id: string, accountId: string) {
    ok(await this.sb.from("api_tokens").update({ revoked_at: new Date().toISOString() }).eq("id", id).eq("account_id", accountId).is("revoked_at", null).select("id"));
  }
  async hitApiToken(id: string, minute: string) {
    return ok(await this.sb.rpc("hit_api_token", { p_token_id: id, p_minute: minute })) as number;
  }
  async apiReplay(tokenId: string, key: string) {
    const row = ok(await this.sb.from("api_idempotency").select("status, body, fingerprint").eq("token_id", tokenId).eq("key", key).maybeSingle()) as { status: number; body: unknown; fingerprint: string } | null;
    return row;
  }
  async saveApiReplay(tokenId: string, key: string, fingerprint: string, status: number, body: unknown) {
    const res = await this.sb.from("api_idempotency").insert({ token_id: tokenId, key, fingerprint, status, body });
    if (res.error && res.error.code !== "23505") throw new Error(`database: ${res.error.message}`);
  }

  async recordOutcome(o: Omit<Outcome, "id" | "created_at">) {
    const res = await this.sb.from("outcomes").insert(o).select("*").single();
    if (res.error?.code === "23505") {
      const had = ok(await this.sb.from("outcomes").select("*").eq("account_id", o.account_id).eq("external_id", o.external_id).eq("status", o.status).single()) as Outcome;
      return { outcome: had, duplicate: true };
    }
    return { outcome: ok(res) as Outcome, duplicate: false };
  }
  async outcomesByMoment(momentId: string) {
    return ok(await this.sb.from("outcomes").select("*").eq("moment_id", momentId).order("created_at").limit(5000)) as Outcome[];
  }
}
