import type { Account, Campaign, Destination, Placement, Role } from "./domain";
import type { IndexEntry, MomentDraft, MomentRow, ReviewStatus } from "./moment-domain";
import type { Moment } from "../moments/types";
import type { Outcome } from "./metrics";
import type { AiringRow } from "./airings";

export const API_SCOPES = ["moments:read", "moments:write", "moments:publish", "outcomes:write"] as const;
export type ApiScope = (typeof API_SCOPES)[number];
export interface ApiToken {
  id: string; account_id: string; name: string; token_hash: string; scopes: ApiScope[];
  created_by: string; created_at: string; last_used_at: string | null; revoked_at: string | null;
}

export class CodeTakenError extends Error {}
/** Someone else published first. Reload and try again. */
export class ConflictError extends Error {}

/** Everything the app needs from the database. Supabase in the Worker, memory in tests and local dev. */
/** One per campaign. `write_key` never leaves the server. */
export interface LiveChannel { id: string; account_id: string; campaign_id: string; read_key: string; write_key: string; created_by: string | null; created_at: string }

export interface Lead { id: string; account_id: string; campaign_id: string; placement_id: string; name: string; phone: string | null; email: string | null; message: string | null; created_at: string }
export interface Invitation { id: string; account_id: string; role: "editor" | "viewer"; token: string; created_by: string | null; created_at: string; expires_at: string; accepted_by: string | null; accepted_email: string | null; accepted_at: string | null }
export interface ReportLink { id: string; account_id: string; campaign_id: string; token: string; created_by: string | null; created_at: string }

export interface Db {
  liveChannelByCampaign(campaignId: string): Promise<LiveChannel | null>;
  /** Returns the existing channel when the campaign already has one. */
  createLiveChannel(c: Pick<LiveChannel, "id" | "account_id" | "campaign_id" | "read_key" | "write_key" | "created_by">): Promise<LiveChannel>;
  memberships(userId: string): Promise<{ account: Account; role: Role }[]>;
  /** A client workspace under an agency account, owned by the person who made it. The parent becomes an agency. */
  createClientAccount(name: string, parentId: string, userId: string): Promise<Account>;
  createAccountWithOwner(name: string, userId: string): Promise<Account>;
  setAccountDefault(accountId: string, d: Destination | null): Promise<void>;
  renameAccount(accountId: string, name: string): Promise<void>;
  campaigns(accountId: string): Promise<(Campaign & { placement_count: number })[]>;
  account(id: string): Promise<Account | null>;
  campaign(id: string): Promise<Campaign | null>;
  createCampaign(accountId: string, name: string): Promise<Campaign>;
  setCampaignEvergreen(id: string, d: Destination | null): Promise<void>;
  placementsByCampaign(campaignId: string): Promise<Placement[]>;
  placementsByAccount(accountId: string): Promise<Placement[]>;
  placement(id: string): Promise<Placement | null>;
  /** Throws CodeTakenError when the code exists. */
  createPlacement(p: Pick<Placement, "campaign_id" | "account_id" | "name" | "media" | "details" | "code"> & { destination?: Destination | null }): Promise<Placement>;
  setPlacementDestination(id: string, d: Destination | null): Promise<void>;
  recordPublication(placementId: string, version: number, source: string, d: Destination | null, by: string): Promise<void>;

  isReviewer(userId: string): Promise<boolean>;

  createApiToken(t: Pick<ApiToken, "account_id" | "name" | "token_hash" | "scopes" | "created_by">): Promise<ApiToken>;
  apiTokens(accountId: string): Promise<ApiToken[]>;
  apiTokenByHash(hash: string): Promise<ApiToken | null>;
  revokeApiToken(id: string, accountId: string): Promise<void>;
  /** Counts one request in the token's current minute and returns the count so far. */
  hitApiToken(id: string, minute: string): Promise<number>;
  /** Stores one report. The same partner id and status again returns the first row and stores nothing. */
  recordOutcome(o: Omit<Outcome, "id" | "created_at">): Promise<{ outcome: Outcome; duplicate: boolean }>;
  outcomesByMoment(momentId: string): Promise<Outcome[]>;
  airingsByCampaign(campaignId: string): Promise<AiringRow[]>;
  /** Adds airings; one that is already there (same station and time) is skipped. Returns how many were new. */
  addAirings(rows: Pick<AiringRow, "account_id" | "campaign_id" | "station" | "aired_at" | "spot_seconds" | "zone" | "created_by">[]): Promise<number>;
  deleteAirings(campaignId: string): Promise<void>;
  createInvitation(row: Pick<Invitation, "account_id" | "role" | "token" | "created_by" | "expires_at">): Promise<Invitation>;
  invitationsByAccount(accountId: string): Promise<Invitation[]>;
  invitationByToken(token: string): Promise<Invitation | null>;
  /** Marks it used, only if nobody has used it yet. False when someone got there first. */
  acceptInvitation(id: string, userId: string, email: string, at: string): Promise<boolean>;
  deleteInvitation(id: string, accountId: string): Promise<void>;
  /** Adds the person in that role. A person already in the workspace keeps the role they have. */
  addMember(accountId: string, userId: string, role: Role): Promise<void>;
  removeMember(accountId: string, userId: string): Promise<void>;
  reportLinkByCampaign(campaignId: string): Promise<ReportLink | null>;
  reportLinkByToken(token: string): Promise<ReportLink | null>;
  /** One link per campaign: a second create returns the first. */
  createReportLink(row: Pick<ReportLink, "account_id" | "campaign_id" | "token" | "created_by">): Promise<ReportLink>;
  deleteReportLink(campaignId: string): Promise<void>;
  /** People who filled in a lead form. Newest first. */
  createLead(row: Omit<Lead, "id" | "created_at">): Promise<void>;
  leadsByPlacement(placementId: string, limit: number): Promise<Lead[]>;
  countLeadsSince(placementId: string, since: string): Promise<number>;
  /** Which codes got entries since then, newest first. Only the code and the time: no personal details. */
  recentLeadTimes(accountId: string, since: string, limit: number): Promise<{ placement_id: string; created_at: string }[]>;
  deleteLead(id: string, placementId: string): Promise<void>;
  /** Retention: remove every lead older than this. */
  purgeLeads(before: string): Promise<void>;
  /** The stored answer for a retried request, if this token already made it. */
  apiReplay(tokenId: string, key: string): Promise<{ status: number; body: unknown; fingerprint: string } | null>;
  saveApiReplay(tokenId: string, key: string, fingerprint: string, status: number, body: unknown): Promise<void>;
  createMoment(m: Pick<MomentRow, "id" | "account_id" | "campaign_id" | "draft" | "video_placement_id" | "video_code" | "description_placement_id" | "description_code">): Promise<MomentRow>;
  moment(id: string): Promise<MomentRow | null>;
  momentsByCampaign(campaignId: string): Promise<MomentRow[]>;
  saveMomentDraft(id: string, draft: MomentDraft): Promise<void>;
  /** Stores the snapshot as version expected + 1 with no hash yet. Throws ConflictError when the version moved. */
  recordMomentPublication(id: string, expectedVersion: number, snapshot: Moment, by: string): Promise<void>;
  /** Called once the scan store holds that version. */
  confirmMomentPublication(id: string, version: number, hash: string): Promise<void>;
  createIndexEntry(e: Pick<IndexEntry, "subject" | "aliases" | "market" | "result" | "status" | "account_id" | "submitted_by">): Promise<IndexEntry>;
  indexEntry(id: string): Promise<IndexEntry | null>;
  approvedIndex(): Promise<IndexEntry[]>;
  indexByStatus(status: ReviewStatus): Promise<IndexEntry[]>;
  indexByAccount(accountId: string): Promise<IndexEntry[]>;
  reviewIndexEntry(id: string, status: ReviewStatus, by: string, note: string | null): Promise<void>;
  updateIndexResult(id: string, result: IndexEntry["result"], by: string): Promise<void>;
}

export class MemoryDb implements Db {
  accounts: Account[] = [];
  async account(id: string) { return this.accounts.find((a) => a.id === id) ?? null; }
  members: { account_id: string; user_id: string; role: Role }[] = [];
  campaignRows: Campaign[] = [];
  placementRows: Placement[] = [];
  publications: { placement_id: string; version: number; source: string; destination: Destination | null; by: string }[] = [];
  private tick = 0;
  private now() { return new Date(Date.UTC(2026, 11, 10, 0, 0, this.tick++)).toISOString(); }

  async memberships(userId: string) {
    return this.members.filter((m) => m.user_id === userId).map((m) => ({ account: this.accounts.find((a) => a.id === m.account_id)!, role: m.role }));
  }
  async createClientAccount(name: string, parentId: string, userId: string) {
    const account: Account = { id: crypto.randomUUID(), name, kind: "advertiser", default_destination: null, parent_account_id: parentId };
    this.accounts.push(account);
    this.members.push({ account_id: account.id, user_id: userId, role: "owner" });
    const parent = this.accounts.find((a) => a.id === parentId); if (parent) parent.kind = "agency";
    return { ...account };
  }
  async createAccountWithOwner(name: string, userId: string) {
    const account: Account = { id: crypto.randomUUID(), name, kind: "advertiser", default_destination: null };
    this.accounts.push(account);
    this.members.push({ account_id: account.id, user_id: userId, role: "owner" });
    return account;
  }
  async setAccountDefault(accountId: string, d: Destination | null) { this.accounts.find((a) => a.id === accountId)!.default_destination = d; }
  async renameAccount(accountId: string, name: string) { this.accounts.find((a) => a.id === accountId)!.name = name; }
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
  async createPlacement(p: Pick<Placement, "campaign_id" | "account_id" | "name" | "media" | "details" | "code"> & { destination?: Destination | null }) {
    if (this.placementRows.some((x) => x.code === p.code)) throw new CodeTakenError(p.code);
    const row: Placement = { ...p, id: crypto.randomUUID(), destination: p.destination ?? null, published_version: 0, published_at: null, created_at: this.now() };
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

  reviewers = new Set<string>();
  momentRows: MomentRow[] = [];
  indexRows: IndexEntry[] = [];
  momentPublications: { moment_id: string; version: number; by: string }[] = [];
  async isReviewer(userId: string) { return this.reviewers.has(userId); }
  async createMoment(m: Pick<MomentRow, "id" | "account_id" | "campaign_id" | "draft" | "video_placement_id" | "video_code" | "description_placement_id" | "description_code">) {
    const at = this.now();
    const row: MomentRow = { ...m, published: null, published_version: 0, published_hash: null, published_at: null, created_at: at, updated_at: at };
    this.momentRows.push(row);
    return structuredClone(row);
  }
  async moment(id: string) { const r = this.momentRows.find((m) => m.id === id); return r ? structuredClone(r) : null; }
  async momentsByCampaign(campaignId: string) { return structuredClone(this.momentRows.filter((m) => m.campaign_id === campaignId)); }
  async saveMomentDraft(id: string, draft: MomentDraft) { const r = this.momentRows.find((m) => m.id === id)!; r.draft = structuredClone(draft); r.updated_at = this.now(); }
  async recordMomentPublication(id: string, expectedVersion: number, snapshot: Moment, by: string) {
    const r = this.momentRows.find((m) => m.id === id)!;
    if (r.published_version !== expectedVersion) throw new ConflictError("version moved");
    r.published = structuredClone(snapshot); r.published_version = expectedVersion + 1; r.published_hash = null; r.published_at = this.now();
    this.momentPublications.push({ moment_id: id, version: r.published_version, by });
  }
  async confirmMomentPublication(id: string, version: number, hash: string) {
    const r = this.momentRows.find((m) => m.id === id)!;
    if (r.published_version === version) r.published_hash = hash;
  }
  async createIndexEntry(e: Pick<IndexEntry, "subject" | "aliases" | "market" | "result" | "status" | "account_id" | "submitted_by">) {
    const row: IndexEntry = { ...structuredClone(e), id: crypto.randomUUID(), reviewed_by: null, reviewed_at: null, review_note: null, created_at: this.now() };
    this.indexRows.push(row);
    return structuredClone(row);
  }
  async indexEntry(id: string) { const r = this.indexRows.find((e) => e.id === id); return r ? structuredClone(r) : null; }
  async approvedIndex() { return structuredClone(this.indexRows.filter((e) => e.status === "approved")); }
  async indexByStatus(status: ReviewStatus) { return structuredClone(this.indexRows.filter((e) => e.status === status)); }
  async indexByAccount(accountId: string) { return structuredClone(this.indexRows.filter((e) => e.account_id === accountId)); }
  async reviewIndexEntry(id: string, status: ReviewStatus, by: string, note: string | null) {
    const r = this.indexRows.find((e) => e.id === id)!;
    r.status = status; r.reviewed_by = by; r.reviewed_at = this.now(); r.review_note = note;
  }

  async updateIndexResult(id: string, result: IndexEntry["result"], by: string) {
    const r = this.indexRows.find((e) => e.id === id)!;
    r.result = structuredClone(result); r.reviewed_by = by; r.reviewed_at = this.now();
  }

  liveRows: LiveChannel[] = [];
  async liveChannelByCampaign(campaignId: string) { const r = this.liveRows.find((c) => c.campaign_id === campaignId); return r ? { ...r } : null; }
  async createLiveChannel(c: Pick<LiveChannel, "id" | "account_id" | "campaign_id" | "read_key" | "write_key" | "created_by">) {
    const have = this.liveRows.find((x) => x.campaign_id === c.campaign_id);
    if (have) return { ...have };
    const row = { ...c, created_at: this.now() };
    this.liveRows.push(row);
    return { ...row };
  }

  tokenRows: ApiToken[] = [];
  tokenHits = new Map<string, number>();
  replays = new Map<string, { status: number; body: unknown; fingerprint: string }>();
  async createApiToken(t: Pick<ApiToken, "account_id" | "name" | "token_hash" | "scopes" | "created_by">) {
    const row: ApiToken = { ...t, id: crypto.randomUUID(), created_at: this.now(), last_used_at: null, revoked_at: null };
    this.tokenRows.push(row);
    return { ...row };
  }
  async apiTokens(accountId: string) { return this.tokenRows.filter((t) => t.account_id === accountId).map((t) => ({ ...t })); }
  async apiTokenByHash(hash: string) { const t = this.tokenRows.find((x) => x.token_hash === hash); return t ? { ...t } : null; }
  async revokeApiToken(id: string, accountId: string) { const t = this.tokenRows.find((x) => x.id === id && x.account_id === accountId); if (t && !t.revoked_at) t.revoked_at = this.now(); }
  async hitApiToken(id: string, minute: string) {
    const k = `${id}|${minute}`, n = (this.tokenHits.get(k) ?? 0) + 1;
    this.tokenHits.set(k, n);
    const t = this.tokenRows.find((x) => x.id === id); if (t) t.last_used_at = this.now();
    return n;
  }
  async apiReplay(tokenId: string, key: string) { return this.replays.get(`${tokenId}|${key}`) ?? null; }
  async saveApiReplay(tokenId: string, key: string, fingerprint: string, status: number, body: unknown) { if (!this.replays.has(`${tokenId}|${key}`)) this.replays.set(`${tokenId}|${key}`, { status, body: structuredClone(body), fingerprint }); }

  airingRows: AiringRow[] = [];
  async airingsByCampaign(campaignId: string) { return this.airingRows.filter((a) => a.campaign_id === campaignId).sort((a, b) => a.aired_at.localeCompare(b.aired_at)).map((a) => ({ ...a })); }
  async addAirings(rows: Pick<AiringRow, "account_id" | "campaign_id" | "station" | "aired_at" | "spot_seconds" | "zone" | "created_by">[]) {
    let added = 0;
    for (const r of rows) {
      const at = new Date(r.aired_at).toISOString();
      if (this.airingRows.some((x) => x.campaign_id === r.campaign_id && x.station.toLowerCase() === r.station.toLowerCase() && x.aired_at === at)) continue;
      this.airingRows.push({ ...r, aired_at: at, id: crypto.randomUUID(), created_at: this.now() }); added++;
    }
    return added;
  }
  async deleteAirings(campaignId: string) { this.airingRows = this.airingRows.filter((a) => a.campaign_id !== campaignId); }
  invitations: Invitation[] = [];
  async createInvitation(row: Pick<Invitation, "account_id" | "role" | "token" | "created_by" | "expires_at">) {
    const made: Invitation = { ...row, id: crypto.randomUUID(), created_at: this.now(), accepted_by: null, accepted_email: null, accepted_at: null }; this.invitations.push(made); return { ...made };
  }
  async invitationsByAccount(accountId: string) { return this.invitations.filter((i) => i.account_id === accountId).map((i) => ({ ...i })).sort((a, b) => b.created_at.localeCompare(a.created_at)); }
  async invitationByToken(token: string) { const i = this.invitations.find((x) => x.token === token); return i ? { ...i } : null; }
  async acceptInvitation(id: string, userId: string, email: string, at: string) {
    const i = this.invitations.find((x) => x.id === id); if (!i || i.accepted_by) return false;
    i.accepted_by = userId; i.accepted_email = email; i.accepted_at = at; return true;
  }
  async deleteInvitation(id: string, accountId: string) { this.invitations = this.invitations.filter((i) => !(i.id === id && i.account_id === accountId)); }
  async addMember(accountId: string, userId: string, role: Role) { if (!this.members.some((m) => m.account_id === accountId && m.user_id === userId)) this.members.push({ account_id: accountId, user_id: userId, role }); }
  async removeMember(accountId: string, userId: string) { this.members = this.members.filter((m) => !(m.account_id === accountId && m.user_id === userId)); }
  reportLinks: ReportLink[] = [];
  async reportLinkByCampaign(campaignId: string) { return this.reportLinks.find((r) => r.campaign_id === campaignId) ?? null; }
  async reportLinkByToken(token: string) { return this.reportLinks.find((r) => r.token === token) ?? null; }
  async createReportLink(row: Pick<ReportLink, "account_id" | "campaign_id" | "token" | "created_by">) {
    const have = await this.reportLinkByCampaign(row.campaign_id); if (have) return have;
    const made = { ...row, id: crypto.randomUUID(), created_at: this.now() }; this.reportLinks.push(made); return made;
  }
  async deleteReportLink(campaignId: string) { this.reportLinks = this.reportLinks.filter((r) => r.campaign_id !== campaignId); }
  leads: Lead[] = [];
  async createLead(row: Omit<Lead, "id" | "created_at">) { this.leads.push({ ...row, id: crypto.randomUUID(), created_at: this.now() }); }
  async leadsByPlacement(placementId: string, limit: number) { return this.leads.filter((l) => l.placement_id === placementId).sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, limit); }
  async countLeadsSince(placementId: string, since: string) { return this.leads.filter((l) => l.placement_id === placementId && l.created_at >= since).length; }
  async recentLeadTimes(accountId: string, since: string, limit: number) { return this.leads.filter((l) => l.account_id === accountId && l.created_at >= since).sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, limit).map((l) => ({ placement_id: l.placement_id, created_at: l.created_at })); }
  async deleteLead(id: string, placementId: string) { this.leads = this.leads.filter((l) => !(l.id === id && l.placement_id === placementId)); }
  async purgeLeads(before: string) { this.leads = this.leads.filter((l) => l.created_at >= before); }

  outcomeRows: Outcome[] = [];
  async recordOutcome(o: Omit<Outcome, "id" | "created_at">) {
    const had = this.outcomeRows.find((x) => x.account_id === o.account_id && x.external_id === o.external_id && x.status === o.status);
    if (had) return { outcome: { ...had }, duplicate: true };
    const row: Outcome = { ...o, id: crypto.randomUUID(), created_at: this.now() };
    this.outcomeRows.push(row);
    return { outcome: { ...row }, duplicate: false };
  }
  async outcomesByMoment(momentId: string) { return this.outcomeRows.filter((o) => o.moment_id === momentId).map((o) => ({ ...o })); }
}
