import { parseLatLng } from "./geo";
import { BULK, bulkKey } from "./bulk";
import type { MediaProfile } from "../qr/matrix";
import { FIXTURES } from "../../fixtures";
import type { EdgeGeo } from "../moments/markets";
import { renderMoment } from "../moments/render";
import type { Moment } from "../moments/types";
import { buildView } from "../moments/view";
import { LIVE, type operatorState } from "../live/state";
import { overlayCard } from "../overlay/card";
import { cardSpecFor } from "../overlay/pack";
import { API_SCOPES, CodeTakenError, ConflictError, type Db } from "./db";
import { hourOf, TALLY, toScanEvents, type MinuteRows, type TallyRow } from "../tally/buckets";
import { airingLift, AIRINGS, localDate, parseAiringLog, safeZone, zonedToUtc, type LiftReport } from "./airings";
import { summarize, type Summary } from "./metrics";
import {
  assembleMoment, cleanDraft, cleanIndexEdit, cleanIndexInput, cleanIndexPhoto, matchesSubject, momentHash, newDraft, publishProblems, publishWarnings,
  type IndexEntry, type MomentRow,
} from "./moment-domain";
import { LEAD_DAYS, parseLead, type PageModel } from "../pages/model";
import type { Lead } from "./db";
import {
  cleanDetails, forScan, generateCode, lasting, InputError, MEDIA_FIELDS, MEDIA_LABEL, parseDestination, parseExternalUrl, resolveDestination, untilOf, withoutEnd,
  type Account, type Campaign, type Destination, type Placement, type Role, type StoredDestination,
} from "./domain";

/** The part of KV the app writes. The scan Worker reads the same keys. */
export interface CodeStore {
  put(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
}

export class NotFoundError extends Error {}
export class ForbiddenError extends Error {}

export interface Session { userId: string; email: string; /** The workspace the person last switched to, if any. */ accountId?: string }
export interface Workspace { id: string; name: string; role: Role; client: boolean; current: boolean }
export const WORKSPACES = { maxClients: 200 } as const;
export const INVITES = { days: 7, maxOpen: 50 } as const;
export interface TeamInvite { id: string; role: "editor" | "viewer"; createdAt: string; expiresAt: string; state: "open" | "expired" | "joined"; /** Only while the link can still be used. */ token: string | null; joinedEmail: string | null; joinedAt: string | null }
export interface InvitePreview { workspace: string; role: "editor" | "viewer"; state: "open" | "expired" | "used" }

export type OperatorLive = ReturnType<typeof operatorState>;
/** How the app reaches a channel on the scan Worker. The write key travels only here, server to server. */
/** Reads a campaign's hourly counts from the scan Worker. */
export interface ResultsGateway {
  read(campaignId: string, sinceHour: string): Promise<TallyRow[]>;
  minutes(campaignId: string, sinceMinute: string): Promise<MinuteRows>;
}
export interface AiringView {
  /** Airings saved for this campaign. */
  count: number;
  /** Null when there are no airings or the counts could not be read. */
  report: LiftReport | null;
  available: boolean;
}
export const RESULT_WINDOWS = [7, 28, 90] as const;
/** The placement details worth comparing, per media type. */
const GROUP_BY: Record<string, string[]> = { tv: ["station", "daypart", "market"], print: ["publication", "issue"], ooh: ["operator", "location"], other: ["channel"] };
/** The campaign that holds codes made from the one-step start. */
export const QUICK_CAMPAIGN = "Quick codes";

export interface CampaignResults {
  /** False when the counts could not be read; the screen says so instead of showing zeros. */
  available: boolean;
  days: number;
  /** The zone the days are counted in. */
  zone: string;
  /** Everything in the campaign: moments and ordinary placements together. */
  total: Summary;
  moments: { id: string; label: string; published: boolean; summary: Summary }[];
  /** Ordinary placements (TV, print, billboard codes): requests per code. */
  placements: { id: string; name: string; media: string; code: string; arrivals: number }[];
  /** Placement requests grouped by what the buyer compares: station and daypart, publication and issue, operator and location. */
  groups: { media: string; key: string; label: string; rows: { value: string; placements: number; arrivals: number }[] }[];
  /** Billboard faces with where they are, when the campaign has any. `lat`/`lng` are null when the placement has no readable position. */
  faces: { id: string; name: string; operator: string; location: string; lat: number | null; lng: number | null; arrivals: number }[];
  /** Per calendar day in `zone`, oldest first, every day in the window present. */
  daily: { day: string; arrivals: number; taps: number }[];
}
export interface LiveGateway {
  read(channelId: string, writeKey: string): Promise<OperatorLive>;
  command(channelId: string, writeKey: string, body: unknown): Promise<{ ok: boolean; conflict: boolean; error?: string; state: OperatorLive }>;
}
export interface LiveView {
  /** Null until someone opens the channel. */
  overlayPath: string | null;
  /** Null when the channel could not be reached; the screen then disables its buttons. */
  state: OperatorLive | null;
  moments: { id: string; label: string; code: string; ready: boolean; why?: string }[];
}

/**
 * Every dashboard action. Each one finds the caller's membership first; a
 * row in another account is reported as not found, never as forbidden.
 */
export const NEW_ENTRY_DAYS = 7;
export interface NewEntries { placementId: string; name: string; count: number; latest: string }

export class Service {
  constructor(private db: Db, private codes: CodeStore, private session: Session, private live?: LiveGateway, private tally?: ResultsGateway) {}

  /** The caller's account; the first sign-in creates one. */
  async account(): Promise<{ account: Account; role: Role }> {
    const mine = await this.db.memberships(this.session.userId);
    // The workspace they switched to, if they still belong to it; else their first.
    const chosen = mine.find((m) => m.account.id === this.session.accountId) ?? mine[0];
    if (chosen) return chosen;
    const name = this.session.email.split("@")[0]?.slice(0, 80) || "My account";
    return { account: await this.db.createAccountWithOwner(`${name}'s account`, this.session.userId), role: "owner" };
  }

  private async can(accountId: string, write: boolean): Promise<Account> {
    const m = (await this.db.memberships(this.session.userId)).find((x) => x.account.id === accountId);
    if (!m) throw new NotFoundError("Not found.");
    if (write && m.role === "viewer") throw new ForbiddenError("Your role can view but not change this.");
    return m.account;
  }

  /** Every workspace this person belongs to: their own first, then clients by name. */
  async workspaces(): Promise<Workspace[]> {
    const { account } = await this.account();
    const mine = await this.db.memberships(this.session.userId);
    return mine.map((m) => ({ id: m.account.id, name: m.account.name, role: m.role, client: !!m.account.parent_account_id, current: m.account.id === account.id }))
      .sort((a, b) => Number(a.client) - Number(b.client) || a.name.localeCompare(b.name));
  }
  /** Checks the person belongs to that workspace; the caller then remembers the choice. */
  async switchTo(accountId: unknown): Promise<string> {
    const mine = await this.db.memberships(this.session.userId);
    const m = typeof accountId === "string" ? mine.find((x) => x.account.id === accountId) : undefined;
    if (!m) throw new NotFoundError("Not found.");
    return m.account.id;
  }
  /** A separate workspace for one client: its own campaigns, codes, results and default. Nothing is shared between clients. */
  async createClient(nameInput: unknown): Promise<Account> {
    const name = requireName(typeof nameInput === "string" ? nameInput : "");
    const mine = await this.db.memberships(this.session.userId);
    // Clients hang off the person's own (non-client) workspace, whichever one they are looking at.
    const home = mine.find((m) => !m.account.parent_account_id && m.role === "owner");
    if (!home) throw new ForbiddenError("Only the owner of an account can add clients.");
    const clients = mine.filter((m) => m.account.parent_account_id === home.account.id);
    if (clients.some((m) => m.account.name.toLowerCase() === name.toLowerCase())) throw new InputError("You already have a client with that name.");
    if (clients.length >= WORKSPACES.maxClients) throw new InputError("That is the most clients one account holds for now.");
    return this.db.createClientAccount(name, home.account.id, this.session.userId);
  }

  private async ownedWorkspace(): Promise<Account> {
    const { account, role } = await this.account();
    if (role !== "owner") throw new ForbiddenError("Only the owner can manage who has access.");
    return account;
  }
  /** Who has been invited to the workspace on screen, and who joined. Owners only; others get null. */
  async team(now = new Date()): Promise<TeamInvite[] | null> {
    const { account, role } = await this.account();
    if (role !== "owner") return null;
    return (await this.db.invitationsByAccount(account.id)).map((i) => {
      const state = i.accepted_by ? "joined" as const : Date.parse(i.expires_at) <= now.getTime() ? "expired" as const : "open" as const;
      return { id: i.id, role: i.role, createdAt: i.created_at, expiresAt: i.expires_at, state, token: state === "open" ? i.token : null, joinedEmail: i.accepted_email, joinedAt: i.accepted_at };
    });
  }
  /** A link the owner sends themselves. It lets one person join the workspace on screen, once, within seven days. */
  async createInvite(roleInput: unknown, now = new Date()): Promise<{ token: string }> {
    const account = await this.ownedWorkspace();
    if (roleInput !== "editor" && roleInput !== "viewer") throw new InputError("Choose whether they can edit or only view.");
    const open = (await this.db.invitationsByAccount(account.id)).filter((i) => !i.accepted_by && Date.parse(i.expires_at) > now.getTime());
    if (open.length >= INVITES.maxOpen) throw new InputError("That is the most open invitations one workspace holds. Remove one you no longer need.");
    const bytes = crypto.getRandomValues(new Uint8Array(24));
    const token = btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_");
    await this.db.createInvitation({ account_id: account.id, role: roleInput, token, created_by: this.session.userId, expires_at: new Date(now.getTime() + INVITES.days * 86_400_000).toISOString() });
    return { token };
  }
  /** Takes an invitation back. If someone already joined with it, they lose access to this workspace. */
  async removeInvite(id: unknown): Promise<void> {
    const account = await this.ownedWorkspace();
    const invite = typeof id === "string" ? (await this.db.invitationsByAccount(account.id)).find((i) => i.id === id) : undefined;
    if (!invite) throw new NotFoundError("Not found.");
    // Never the person doing the removing: an owner cannot lock themselves out this way.
    if (invite.accepted_by && invite.accepted_by !== this.session.userId) await this.db.removeMember(account.id, invite.accepted_by);
    await this.db.deleteInvitation(invite.id, account.id);
  }
  /** What an invitation link says before anyone signs in: the workspace's name and the role, nothing else. */
  static async invitePreview(db: Db, token: unknown, now = new Date()): Promise<InvitePreview> {
    const invite = typeof token === "string" && /^[A-Za-z0-9_-]{24,64}$/.test(token) ? await db.invitationByToken(token) : null;
    const account = invite ? await db.account(invite.account_id) : null;
    if (!invite || !account) throw new NotFoundError("Not found.");
    return { workspace: account.name, role: invite.role, state: invite.accepted_by ? "used" : Date.parse(invite.expires_at) <= now.getTime() ? "expired" : "open" };
  }
  /** Joins the workspace. Returns its id so the caller can switch to it. Using your own link twice is harmless. */
  async acceptInvite(token: unknown, now = new Date()): Promise<string> {
    const invite = typeof token === "string" && /^[A-Za-z0-9_-]{24,64}$/.test(token) ? await this.db.invitationByToken(token) : null;
    if (!invite) throw new NotFoundError("Not found.");
    const mine = await this.db.memberships(this.session.userId);
    if (invite.accepted_by === this.session.userId || mine.some((m) => m.account.id === invite.account_id)) return invite.account_id;
    if (invite.accepted_by) throw new InputError("This invitation was already used. Ask for a new one.");
    if (Date.parse(invite.expires_at) <= now.getTime()) throw new InputError("This invitation has expired. Ask for a new one.");
    if (!(await this.db.acceptInvitation(invite.id, this.session.userId, this.session.email.slice(0, 320), now.toISOString()))) throw new InputError("This invitation was already used. Ask for a new one.");
    await this.db.addMember(invite.account_id, this.session.userId, invite.role);
    return invite.account_id;
  }

  /** Renames a workspace the person owns: their own or a client. Codes, pages and results are untouched. */
  async renameWorkspace(accountId: unknown, nameInput: unknown): Promise<void> {
    const name = requireName(typeof nameInput === "string" ? nameInput : "");
    const mine = await this.db.memberships(this.session.userId);
    const m = typeof accountId === "string" ? mine.find((x) => x.account.id === accountId) : undefined;
    if (!m) throw new NotFoundError("Not found.");
    if (m.role !== "owner") throw new ForbiddenError("Only the owner can rename this.");
    if (m.account.name === name) return;
    const parent = m.account.parent_account_id;
    if (parent && mine.some((x) => x.account.id !== m.account.id && x.account.parent_account_id === parent && x.account.name.toLowerCase() === name.toLowerCase())) throw new InputError("You already have a client with that name.");
    await this.db.renameAccount(m.account.id, name);
  }

  async listCampaigns() {
    const { account, role } = await this.account();
    return { account, role, campaigns: await this.db.campaigns(account.id) };
  }

  async createCampaign(nameInput: string): Promise<Campaign> {
    const { account } = await this.account();
    await this.can(account.id, true);
    return this.db.createCampaign(account.id, requireName(nameInput));
  }

  async campaign(id: string): Promise<{ account: Account; campaign: Campaign; placements: (Placement & { live: ReturnType<typeof resolveDestination> })[] }> {
    const campaign = await this.db.campaign(id);
    if (!campaign) throw new NotFoundError("Not found.");
    const account = await this.can(campaign.account_id, false);
    const placements = await this.db.placementsByCampaign(id);
    return { account, campaign, placements: placements.map((p) => ({ ...p, live: resolveDestination(p, campaign, account) })) };
  }

  async placement(id: string) {
    const placement = await this.db.placement(id);
    if (!placement) throw new NotFoundError("Not found.");
    const account = await this.can(placement.account_id, false);
    const campaign = (await this.db.campaign(placement.campaign_id))!;
    return { account, campaign, placement, live: resolveDestination(placement, campaign, account) };
  }

  /** New placements are published at once, so a printed code never meets an empty store. */
  async createPlacement(campaignId: string, input: { name: string; media: string; details?: unknown }): Promise<Placement> {
    const campaign = await this.db.campaign(campaignId);
    if (!campaign) throw new NotFoundError("Not found.");
    const account = await this.can(campaign.account_id, true);
    const media = requireMedia(input.media);
    const base = { campaign_id: campaign.id, account_id: account.id, name: requireName(input.name), media, details: cleanDetails(media, input.details) };
    for (let attempt = 0; ; attempt++) {
      try {
        const placement = await this.db.createPlacement({ ...base, code: generateCode(attempt < 5 ? 6 : 8) });
        await this.publish(placement, campaign, account);
        return placement;
      } catch (e) {
        if (!(e instanceof CodeTakenError) || attempt >= 9) throw e;
      }
    }
  }

  /**
   * One step from "where should it go" to a working code: checks the address,
   * then makes a placement that points to it in the account's "Quick codes"
   * campaign (created the first time). Nothing is created for a bad address.
   */
  async quickStart(input: unknown): Promise<{ placementId: string; campaignId: string }> {
    const d = (input ?? {}) as Record<string, unknown>;
    // People type addresses loosely. An http:// address is stored as https://, and a bare word gets a plain hint.
    const typed = (typeof d.url === "string" ? d.url : "").trim().replace(/^http:\/\//i, "https://");
    if (!typed) throw new InputError("Type where a scan should go, like yourbusiness.com.");
    if (!/^[a-z][a-z0-9+.-]*:/i.test(typed) && !typed.split(/[/?#]/)[0]!.includes(".")) throw new InputError(`Add the full address, like ${typed.split(/[\s/?#]/)[0]!.toLowerCase().slice(0, 40) || "yourbusiness"}.com.`);
    const url = parseExternalUrl(typed);
    const media = requireMedia(typeof d.media === "string" ? d.media : "");
    const { account } = await this.account();
    await this.can(account.id, true);
    const campaign = (await this.db.campaigns(account.id)).find((c) => c.name === QUICK_CAMPAIGN) ?? await this.db.createCampaign(account.id, QUICK_CAMPAIGN);
    const host = new URL(url).hostname.replace(/^www\./, "");
    const placement = await this.createPlacement(campaign.id, { name: `${host} (${MEDIA_LABEL[media]})`.slice(0, 160), media });
    await this.setPlacementDestination(placement.id, { kind: "url", url });
    return { placementId: placement.id, campaignId: campaign.id };
  }

  /**
   * One batch of a bulk upload. The browser sends the rows a few at a time, so
   * a long list never outruns one request. A row whose name and media already
   * exist in the campaign is skipped, which makes a retry after a dropped
   * connection safe.
   */
  async createPlacementsBatch(campaignId: string, input: unknown): Promise<{ added: number; skipped: number }> {
    const campaign = await this.db.campaign(campaignId);
    if (!campaign) throw new NotFoundError("Not found.");
    await this.can(campaign.account_id, true);
    if (!Array.isArray(input) || input.length === 0 || input.length > BULK.batch) throw new InputError("Reload the page and try the upload again.");
    const have = new Set((await this.db.placementsByCampaign(campaignId)).map((p) => bulkKey(p.media, p.name)));
    let added = 0, skipped = 0;
    for (const raw of input) {
      const r = (raw ?? {}) as Record<string, unknown>;
      const name = requireName(typeof r.name === "string" ? r.name : ""), media = requireMedia(typeof r.media === "string" ? r.media : "");
      if (have.has(bulkKey(media, name))) { skipped++; continue; }
      await this.createPlacement(campaignId, { name, media, details: r.details });
      have.add(bulkKey(media, name)); added++;
    }
    return { added, skipped };
  }

  async setPlacementDestination(id: string, input: unknown): Promise<void> {
    const { placement, campaign, account } = await this.placement(id);
    await this.can(account.id, true);
    // A moment's code belongs to that moment for good: it is never pointed anywhere else.
    if (placement.destination?.kind === "moment") throw new InputError("This code belongs to a moment. Change the moment instead.");
    const destination = parseDestination(input);
    await this.db.setPlacementDestination(id, destination);
    await this.publish({ ...placement, destination }, campaign, account);
  }

  /** Changing the evergreen republishes every placement that falls back to it. */
  async setCampaignEvergreen(id: string, input: unknown): Promise<void> {
    const campaign = await this.db.campaign(id);
    if (!campaign) throw new NotFoundError("Not found.");
    const account = await this.can(campaign.account_id, true);
    const evergreen_destination = lasting(parseDestination(input));
    await this.db.setCampaignEvergreen(id, evergreen_destination);
    const next = { ...campaign, evergreen_destination };
    // Also a placement whose own destination ends: what follows the end is stored with its code.
    for (const p of await this.db.placementsByCampaign(id)) if (!p.destination || untilOf(p.destination)) await this.publish(p, next, account);
  }

  async setAccountDefault(input: unknown): Promise<void> {
    const { account } = await this.account();
    await this.can(account.id, true);
    const default_destination = lasting(parseDestination(input));
    await this.db.setAccountDefault(account.id, default_destination);
    const next = { ...account, default_destination };
    const campaigns = new Map((await this.db.campaigns(account.id)).map((c) => [c.id, c]));
    for (const p of await this.db.placementsByAccount(account.id)) {
      const c = campaigns.get(p.campaign_id)!;
      if ((!p.destination || untilOf(p.destination)) && !c.evergreen_destination) await this.publish(p, c, next);
    }
  }

  // ---- Moments -----------------------------------------------------------

  private async momentRow(id: string, write: boolean): Promise<{ row: MomentRow; account: Account }> {
    const row = /^[0-9a-f-]{36}$/.test(id) ? await this.db.moment(id) : null;
    if (!row) throw new NotFoundError("Not found.");
    return { row, account: await this.can(row.account_id, write) };
  }

  async listMoments(campaignId: string): Promise<MomentRow[]> {
    const campaign = await this.db.campaign(campaignId);
    if (!campaign) throw new NotFoundError("Not found.");
    await this.can(campaign.account_id, false);
    return this.db.momentsByCampaign(campaignId);
  }

  /**
   * A moment and its two entries. Each entry is a placement with its own
   * permanent code, published at once; until the moment's first publish a
   * scan of either code gets the default page.
   */
  async createMoment(campaignId: string, labelInput: string): Promise<MomentRow> {
    const campaign = await this.db.campaign(campaignId);
    if (!campaign) throw new NotFoundError("Not found.");
    const account = await this.can(campaign.account_id, true);
    const label = requireName(labelInput).slice(0, 80);
    const id = crypto.randomUUID();
    const entry = async (kind: "video" | "description") => {
      const base = {
        campaign_id: campaign.id, account_id: account.id, media: kind === "video" ? ("tv" as const) : ("other" as const),
        name: `${label} · ${kind === "video" ? "on-video code" : "description link"}`.slice(0, 160),
        details: { entry: kind }, destination: { kind: "moment" as const, momentId: id, entry: kind },
      };
      for (let attempt = 0; ; attempt++) {
        try {
          const placement = await this.db.createPlacement({ ...base, code: generateCode(attempt < 5 ? 6 : 8) });
          await this.publish(placement, campaign, account);
          return placement;
        } catch (e) { if (!(e instanceof CodeTakenError) || attempt >= 9) throw e; }
      }
    };
    const [video, description] = [await entry("video"), await entry("description")];
    return this.db.createMoment({
      id, account_id: account.id, campaign_id: campaign.id, draft: newDraft(label, campaign.name.slice(0, 80)),
      video_placement_id: video.id, video_code: video.code, description_placement_id: description.id, description_code: description.code,
    });
  }

  /** Saves the draft only. Scans keep getting the published snapshot. */
  async saveMomentDraft(id: string, input: unknown): Promise<void> {
    const { row } = await this.momentRow(id, true);
    await this.db.saveMomentDraft(id, cleanDraft(input, row.draft));
  }

  private async candidate(row: MomentRow): Promise<{ moment: Moment; hash: string; index: IndexEntry[] }> {
    const index = await this.db.approvedIndex();
    const moment = assembleMoment(row, row.draft, index, row.published_version + 1);
    return { moment, hash: await momentHash(moment), index };
  }

  async moment(id: string) {
    const { row, account } = await this.momentRow(id, false);
    const campaign = (await this.db.campaign(row.campaign_id))!;
    const { moment, hash, index } = await this.candidate(row);
    const mine = (await this.db.indexByAccount(account.id)).filter((e) => e.status !== "approved" && matchesSubject(row.draft.subject, e));
    return {
      account, campaign, row, candidate: moment,
      matches: index.filter((e) => matchesSubject(row.draft.subject, e)),
      suggestions: mine,
      problems: publishProblems(moment), warnings: publishWarnings(moment),
      state: (row.published_version === 0 ? "draft" : hash === row.published_hash ? "published" : "changed") as "draft" | "published" | "changed",
    };
  }

  /**
   * Publish: authenticated, checked, and idempotent. The same content
   * published twice changes nothing and keeps its version. The snapshot is
   * written to the scan store before its hash is recorded, so a failed write
   * is retried by the next publish instead of being mistaken for done.
   */
  async publishMoment(id: string): Promise<{ version: number; changed: boolean }> {
    const { row } = await this.momentRow(id, true);
    const { moment, hash } = await this.candidate(row);
    const problems = publishProblems(moment);
    if (problems.length) throw new InputError(problems.join(" "));
    if (row.published_hash === hash) return { version: row.published_version, changed: false };
    try { await this.db.recordMomentPublication(id, row.published_version, moment, this.session.userId); } catch (e) {
      if (e instanceof ConflictError) throw new InputError("Someone else just published this moment. Reload to see their version.");
      throw e;
    }
    await this.codes.put(`m:${id}`, JSON.stringify(moment));
    await this.db.confirmMomentPublication(id, moment.version, hash);
    return { version: moment.version, changed: true };
  }

  /** The page for a city and time, built by the same code the scan Worker runs, from the draft or from what is live. */
  async previewMoment(id: string, input: { source?: string; city?: string; at?: string }): Promise<{ html: string; kind: string; same: boolean | null }> {
    const { row } = await this.momentRow(id, false);
    const { moment } = await this.candidate(row);
    const at = input.at && !Number.isNaN(Date.parse(input.at)) ? new Date(input.at) : new Date();
    const who = { chosenCity: /^[a-z-]{2,30}$/.test(input.city ?? "") ? input.city : null, geo: {} as EdgeGeo, at };
    // Links inside a preview go nowhere: the frame is sandboxed and the path is a placeholder.
    const page = (m: Moment) => { const view = buildView(m, who); return { kind: view.kind, html: renderMoment(view, { path: `/${row.video_code}` }) }; };
    const draft = page(moment);
    const live = row.published ? page(row.published) : null;
    const shown = input.source === "published" && live ? live : draft;
    return { ...shown, same: live ? live.html === draft.html : null };
  }

  // ---- The reviewed index -------------------------------------------------

  /** A creator's suggestion. It is pending and appears on no page until a reviewer approves it. */
  async suggestIndexEntry(input: unknown): Promise<IndexEntry> {
    const { account } = await this.account();
    await this.can(account.id, true);
    return this.db.createIndexEntry({ ...cleanIndexInput(input), status: "pending", account_id: account.id, submitted_by: this.session.userId });
  }

  private async reviewer(): Promise<void> {
    if (!(await this.db.isReviewer(this.session.userId))) throw new NotFoundError("Not found.");
  }
  async isReviewer(): Promise<boolean> { return this.db.isReviewer(this.session.userId); }

  async reviewQueue(): Promise<{ pending: IndexEntry[]; approved: IndexEntry[] }> {
    await this.reviewer();
    return { pending: await this.db.indexByStatus("pending"), approved: await this.db.approvedIndex() };
  }

  async reviewIndexEntry(id: string, decision: string, note?: string): Promise<void> {
    await this.reviewer();
    if (decision !== "approved" && decision !== "rejected" && decision !== "pending") throw new InputError("Approve or reject.");
    if (!(await this.db.indexEntry(id))) throw new NotFoundError("Not found.");
    await this.db.reviewIndexEntry(id, decision, this.session.userId, note?.trim().slice(0, 300) || null);
  }

  /** Loads the three demo fixtures into the index as approved, labelled samples. Skips what is already there. */
  private async liveCampaign(campaignId: string, write: boolean) {
    const campaign = /^[0-9a-f-]{36}$/.test(campaignId) ? await this.db.campaign(campaignId) : null;
    if (!campaign) throw new NotFoundError("Not found.");
    await this.can(campaign.account_id, write);
    return campaign;
  }

  /**
   * The campaign's results for the last 7, 28 or 90 days. Counts come from the
   * scan Worker's hourly buckets; confirmed outcomes from the partner reports.
   * Bots and staging simulations are reported apart, never inside a count.
   */
  async results(campaignId: string, days: number, now = new Date(), zoneInput: unknown = "UTC"): Promise<CampaignResults> {
    await this.liveCampaign(campaignId, false);
    return this.resultsOf(campaignId, days, now, zoneInput);
  }

  /** The campaign's read-only report link, if it has one. Any member may see it. */
  async reportLink(campaignId: string): Promise<{ token: string; createdAt: string } | null> {
    await this.liveCampaign(campaignId, false);
    const link = await this.db.reportLinkByCampaign(campaignId);
    return link ? { token: link.token, createdAt: link.created_at } : null;
  }
  /** Turns the report link on. Doing it twice gives the same link. */
  async createReportLink(campaignId: string): Promise<{ token: string; createdAt: string }> {
    const campaign = await this.liveCampaign(campaignId, true);
    const bytes = crypto.getRandomValues(new Uint8Array(24));
    const token = btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_");
    const link = await this.db.createReportLink({ account_id: campaign.account_id, campaign_id: campaignId, token, created_by: this.session.userId });
    return { token: link.token, createdAt: link.created_at };
  }
  /** Turns the report link off: the old address stops working at once. */
  async deleteReportLink(campaignId: string): Promise<void> {
    await this.liveCampaign(campaignId, true);
    await this.db.deleteReportLink(campaignId);
  }
  /**
   * What a report link shows: the campaign's name and the same numbers the results
   * screen shows. No sign-in; the link itself is the permission, for this one campaign.
   */
  /**
   * Someone sent a contact form. No session: the placement must currently open a contact-form page.
   * Returns that page so the reply can be drawn in its look, and whether the details were usable.
   * Nothing about the sender is kept beyond what they typed.
   */
  static async submitLead(db: Db, placementId: string, form: Record<string, unknown>, now = new Date()): Promise<{ page: PageModel; code: string; ok: boolean } | null> {
    const placement = /^[0-9a-f-]{36}$/i.test(placementId) ? await db.placement(placementId) : null;
    // What the code opens now: its own page, or the evergreen or default page it falls back to.
    const campaign = placement ? await db.campaign(placement.campaign_id) : null;
    const account = placement ? await db.account(placement.account_id) : null;
    const now_ = placement && campaign && account ? resolveDestination(placement, campaign, account, now).destination : null;
    const page = now_?.kind === "page" ? now_.page : undefined;
    if (!placement || !page || page.type !== "lead") return null;
    // A filled hidden field is a script, not a person: answer as if sent, keep nothing.
    if (typeof form.website === "string" && form.website.trim()) return { page, code: placement.code, ok: true };
    const lead = parseLead(form);
    if (!lead) return { page, code: placement.code, ok: false };
    await db.purgeLeads(new Date(now.getTime() - LEAD_DAYS * 86_400_000).toISOString());
    // A flood is not stored: at most 1,000 a day per code.
    if (await db.countLeadsSince(placement.id, new Date(now.getTime() - 86_400_000).toISOString()) < 1000) {
      await db.createLead({ account_id: placement.account_id, campaign_id: placement.campaign_id, placement_id: placement.id, ...lead });
    }
    return { page, code: placement.code, ok: true };
  }

  /** People who sent this code's contact form, newest first. Owners and editors only: these are personal details. */
  async leads(placementId: string, now = new Date()): Promise<Lead[]> {
    const { placement, account } = await this.placement(placementId);
    await this.can(account.id, true);
    await this.db.purgeLeads(new Date(now.getTime() - LEAD_DAYS * 86_400_000).toISOString());
    return this.db.leadsByPlacement(placement.id, 500);
  }
  /**
   * Codes in this workspace whose contact form was sent in the last 7 days, newest first, so the owner
   * sees new entries on the home screen without an email. Counts and times only; the details stay on the
   * code's own screen. Viewers get nothing.
   */
  async newEntries(now = new Date()): Promise<NewEntries[]> {
    const { account, role } = await this.account();
    if (role === "viewer") return [];
    await this.db.purgeLeads(new Date(now.getTime() - LEAD_DAYS * 86_400_000).toISOString());
    const times = await this.db.recentLeadTimes(account.id, new Date(now.getTime() - NEW_ENTRY_DAYS * 86_400_000).toISOString(), 2000);
    if (!times.length) return [];
    const names = new Map((await this.db.placementsByAccount(account.id)).map((p) => [p.id, p.name]));
    const by = new Map<string, NewEntries>();
    for (const t of times) {
      const row = by.get(t.placement_id);
      if (row) row.count += 1;
      else if (names.has(t.placement_id)) by.set(t.placement_id, { placementId: t.placement_id, name: names.get(t.placement_id)!, count: 1, latest: t.created_at });
    }
    return [...by.values()];
  }
  /** The workspace a photo upload belongs to. Owners and editors only. */
  async photoWorkspace(): Promise<string> {
    const { account } = await this.account();
    await this.can(account.id, true);
    return account.id;
  }
  async deleteLead(placementId: string, leadId: string): Promise<void> {
    const { placement, account } = await this.placement(placementId);
    await this.can(account.id, true);
    await this.db.deleteLead(leadId, placement.id);
  }

  static async sharedReport(db: Db, tally: ResultsGateway | undefined, token: unknown, days: number, now = new Date(), zone: unknown = "UTC"): Promise<{ name: string; results: CampaignResults; airings: AiringView }> {
    const link = typeof token === "string" && /^[A-Za-z0-9_-]{24,64}$/.test(token) ? await db.reportLinkByToken(token) : null;
    const campaign = link ? await db.campaign(link.campaign_id) : null;
    if (!link || !campaign) throw new NotFoundError("Not found.");
    const reader = new Service(db, { put: async () => {}, delete: async () => {} }, { userId: "", email: "" }, undefined, tally);
    return { name: campaign.name, results: await reader.resultsOf(campaign.id, days, now, zone), airings: await reader.airingsOf(campaign.id, now) };
  }

  private async resultsOf(campaignId: string, days: number, now: Date, zoneInput: unknown): Promise<CampaignResults> {
    const window = (RESULT_WINDOWS as readonly number[]).includes(days) ? days : 28;
    // Days are calendar days in the viewer's zone: the window ends today there and starts at that zone's midnight.
    const zone = safeZone(zoneInput);
    const [ty, tm, td] = localDate(now, zone).split("-").map(Number) as [number, number, number];
    const dayAt = (i: number) => new Date(Date.UTC(ty, tm - 1, td - (window - 1) + i)).toISOString().slice(0, 10);
    const [sy, sm, sd] = dayAt(0).split("-").map(Number) as [number, number, number];
    const start = zonedToUtc(sy, sm, sd, 0, 0, 0, zone) ?? new Date(Date.UTC(sy, sm - 1, sd));
    const [moments, placements] = [await this.db.momentsByCampaign(campaignId), await this.db.placementsByCampaign(campaignId)];
    let rows: TallyRow[] = [], available = false;
    if (this.tally) { try { rows = await this.tally.read(campaignId, hourOf(start)); available = true; } catch { rows = []; } }
    const days_ = new Map<string, { arrivals: number; taps: number }>();
    for (let i = 0; i < window; i++) days_.set(dayAt(i), { arrivals: 0, taps: 0 });
    const dayOfHour = new Map<string, string>();
    const dayOf = (hour: string) => { let d = dayOfHour.get(hour); if (!d) { d = localDate(new Date(`${hour}:00:00Z`), zone); dayOfHour.set(hour, d); } return d; };
    // An hour that falls on a local day outside the window is left out of everything, so totals and the chart agree.
    rows = rows.filter((r) => days_.has(dayOf(r.hour)));
    const outcomes = (await Promise.all(moments.map((m) => this.db.outcomesByMoment(m.id)))).flat().filter((o) => o.occurred_at >= start.toISOString());
    const events = toScanEvents(rows);
    const perCode = new Map<string, number>();
    for (const r of rows) {
      if (r.bot || r.preview) continue;
      const d = days_.get(dayOf(r.hour));
      if (d) { if (r.event === "action") d.taps += r.n; else d.arrivals += r.n; }
      if (r.event === "scan") perCode.set(r.code, (perCode.get(r.code) ?? 0) + r.n);
    }
    const momentCodes = new Set(moments.flatMap((m) => [m.video_code, m.description_code]));
    const ordinary = placements.filter((p) => !momentCodes.has(p.code));
    const groups: CampaignResults["groups"] = [];
    for (const [media, keys] of Object.entries(GROUP_BY)) {
      for (const key of keys) {
        const by = new Map<string, { placements: number; arrivals: number }>();
        for (const p of ordinary) {
          if (p.media !== media) continue;
          const value = p.details[key]?.trim() || "Not set";
          const g = by.get(value) ?? { placements: 0, arrivals: 0 };
          g.placements++; g.arrivals += perCode.get(p.code) ?? 0; by.set(value, g);
        }
        // A grouping is worth showing only when it compares at least two named things.
        if ([...by.keys()].filter((v) => v !== "Not set").length >= 2) {
          const label = MEDIA_FIELDS[media as MediaProfile].find((f) => f.key === key)?.label ?? key;
          groups.push({ media, key, label, rows: [...by].map(([value, g]) => ({ value, ...g })).sort((a, b) => b.arrivals - a.arrivals || a.value.localeCompare(b.value)) });
        }
      }
    }
    const faces = ordinary.filter((p) => p.media === "ooh").map((p) => {
      const at = parseLatLng(p.details.latlng);
      return { id: p.id, name: p.name, operator: p.details.operator ?? "", location: p.details.location ?? "", lat: at?.lat ?? null, lng: at?.lng ?? null, arrivals: perCode.get(p.code) ?? 0 };
    }).sort((a, b) => b.arrivals - a.arrivals || a.name.localeCompare(b.name));
    return {
      groups, faces,
      available, days: window, zone,
      total: summarize(events, outcomes),
      moments: moments.sort((a, b) => a.draft.startSec - b.draft.startSec).map((m) => ({
        id: m.id, label: m.draft.label, published: m.published_version > 0,
        summary: summarize(events.filter((e) => e.momentId === m.id), outcomes.filter((o) => o.moment_id === m.id)),
      })),
      placements: ordinary.map((p) => ({ id: p.id, name: p.name, media: p.media, code: p.code, arrivals: perCode.get(p.code) ?? 0 })),
      daily: [...days_].map(([day, v]) => ({ day, ...v })),
    };
  }

  /** Reads an airing log and saves it. Nothing is saved unless every row reads cleanly. */
  async uploadAirings(campaignId: string, text: unknown, zone: unknown): Promise<{ added: number; skipped: number; total: number }> {
    const campaign = await this.liveCampaign(campaignId, true);
    const z = typeof zone === "string" ? zone : "";
    const rows = parseAiringLog(typeof text === "string" ? text : "", z);
    const have = (await this.db.airingsByCampaign(campaignId)).length;
    if (have + rows.length > AIRINGS.maxRows) throw new InputError(`A campaign holds up to 2,000 airings. This one has ${have}; remove the old log first or upload fewer rows.`);
    const added = await this.db.addAirings(rows.map((r) => ({ account_id: campaign.account_id, campaign_id: campaignId, station: r.station, aired_at: r.airedAt, spot_seconds: r.spotSeconds, zone: z, created_by: this.session.userId })));
    return { added, skipped: rows.length - added, total: have + added };
  }

  async clearAirings(campaignId: string): Promise<void> {
    await this.liveCampaign(campaignId, true);
    await this.db.deleteAirings(campaignId);
  }

  /** Requests after each saved airing, against the hour before it, on the placements that name its station. */
  async airingReport(campaignId: string, now = new Date()): Promise<AiringView> {
    await this.liveCampaign(campaignId, false);
    return this.airingsOf(campaignId, now);
  }
  private async airingsOf(campaignId: string, now: Date): Promise<AiringView> {
    const airings = await this.db.airingsByCampaign(campaignId);
    if (!airings.length) return { count: 0, report: null, available: true };
    const oldest = Math.max(Date.parse(airings[0]!.aired_at) - 2 * 3_600_000, now.getTime() - TALLY.minuteDays * 86_400_000);
    let minutes: MinuteRows;
    try { if (!this.tally) throw new Error("no counts"); minutes = await this.tally.minutes(campaignId, new Date(oldest).toISOString().slice(0, 16)); }
    catch { return { count: airings.length, report: null, available: false }; }
    const tv = (await this.db.placementsByCampaign(campaignId)).filter((p) => p.media === "tv");
    const codes = (station: string) => tv.filter((p) => (p.details.station ?? "").trim().toLowerCase() === station.trim().toLowerCase()).map((p) => p.code);
    const report = airingLift(airings.map((a) => ({ station: a.station, airedAt: a.aired_at, spotSeconds: a.spot_seconds, zone: a.zone })), minutes.rows, codes, { zone: "UTC", now, countingSince: minutes.since ? `${minutes.since}:00.000Z` : null });
    return { count: airings.length, report, available: true };
  }

  /** What the operator screen shows. Never includes the write key. */
  async liveView(campaignId: string): Promise<LiveView> {
    await this.liveCampaign(campaignId, false);
    const channel = await this.db.liveChannelByCampaign(campaignId);
    const rows = (await this.db.momentsByCampaign(campaignId)).sort((a, b) => a.draft.startSec - b.draft.startSec);
    const moments = rows.map((r) => {
      const why = !(r.published_version > 0 && r.published_hash) ? "Not published yet" : r.published?.status !== "active" ? "Paused or retired" : r.draft.linkOnly ? "Link only" : undefined;
      return { id: r.id, label: r.draft.label, code: r.video_code, ready: !why, ...(why ? { why } : {}) };
    });
    let state: OperatorLive | null = null;
    if (channel && this.live) { try { state = await this.live.read(channel.id, channel.write_key); } catch { state = null; } }
    return { overlayPath: channel ? `/live/o/${channel.read_key}` : null, state, moments };
  }

  /** Creates the campaign's channel, or registers the existing one again. Safe to repeat. */
  async openLiveChannel(campaignId: string): Promise<void> {
    const campaign = await this.liveCampaign(campaignId, true);
    const hex = (n: number) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, "0")).join("");
    const channel = (await this.db.liveChannelByCampaign(campaignId)) ?? (await this.db.createLiveChannel({
      id: crypto.randomUUID(), account_id: campaign.account_id, campaign_id: campaignId, read_key: hex(16), write_key: hex(32), created_by: this.session.userId,
    }));
    // The scan Worker keeps only a hash of the write key.
    await this.codes.put(`lc:${channel.id}`, JSON.stringify({ writeHash: await sha256(channel.write_key), readKey: channel.read_key }));
    await this.codes.put(`lr:${channel.read_key}`, JSON.stringify({ channelId: channel.id }));
  }

  /**
   * Show a published moment's card, hide it, or keep it up longer. Every
   * command names the sequence number the operator's screen was showing, so
   * a stale screen or a second operator cannot overwrite what is on air.
   */
  async liveCommand(campaignId: string, input: unknown, scanBase: string): Promise<{ ok: boolean; conflict: boolean; error?: string; state: OperatorLive }> {
    await this.liveCampaign(campaignId, true);
    const channel = await this.db.liveChannelByCampaign(campaignId);
    if (!channel || !this.live) throw new InputError("Open the live channel first.");
    const d = (input ?? {}) as Record<string, unknown>;
    if (!Number.isInteger(d.expectSeq)) throw new InputError("Reload the screen and try again.");
    const ttlSec = Number.isFinite(d.ttlSec) ? Math.min(LIVE.maxTtlSec, Math.max(LIVE.minTtlSec, Math.floor(d.ttlSec as number))) : LIVE.defaultTtlSec;
    let body: Record<string, unknown>;
    if (d.type === "hide") body = { type: "hide", expectSeq: d.expectSeq };
    else if (d.type === "extend") body = { type: "extend", expectSeq: d.expectSeq, ttlSec };
    else if (d.type === "show") {
      const row = typeof d.momentId === "string" ? await this.db.moment(d.momentId) : null;
      // Only this campaign's own published, active moments can go on air.
      if (!row || row.campaign_id !== campaignId) throw new NotFoundError("Not found.");
      if (!(row.published_version > 0 && row.published_hash) || row.published?.status !== "active") throw new InputError("Publish this moment before showing it.");
      if (row.draft.linkOnly) throw new InputError("This moment is link only and has no on-screen code.");
      const card = overlayCard(cardSpecFor(scanBase, row));
      body = { type: "show", expectSeq: d.expectSeq, code: row.video_code, label: row.draft.label, svg: card.svg, width: card.width, height: card.height, ttlSec };
    } else throw new InputError("Unknown command.");
    try { return await this.live.command(channel.id, channel.write_key, body); }
    catch { throw new InputError("The live channel could not be reached. Nothing changed; check the screen and try again."); }
  }

  /** A reviewer corrects an entry's facts. Like approval, this changes no live page: each creator publishes when ready. */
  async editIndexEntry(id: string, input: unknown): Promise<IndexEntry> {
    await this.reviewer();
    const entry = await this.db.indexEntry(id);
    if (!entry) throw new NotFoundError("Not found.");
    await this.db.updateIndexResult(id, cleanIndexEdit(input, entry.result), this.session.userId);
    return (await this.db.indexEntry(id))!;
  }

  /** Everything this workspace's codes can open, as text: a photo that is on a page is named in it. */
  async destinationsText(): Promise<string> {
    const { account } = await this.account();
    await this.can(account.id, true);
    const [campaigns, placements] = [await this.db.campaigns(account.id), await this.db.placementsByAccount(account.id)];
    const full = await Promise.all(campaigns.map((c) => this.db.campaign(c.id)));
    return JSON.stringify([account.default_destination, full.map((c) => c?.evergreen_destination), placements.map((p) => p.destination)]);
  }
  /** Reviewers only: where an index photo upload goes. */
  async indexPhotoFolder(): Promise<string> { await this.reviewer(); return "index"; }
  /** Attaches a permitted photo to an entry, or removes it. Reaches scans when a creator next publishes. */
  async setIndexPhoto(id: string, input: unknown, storagePrefix: string | null): Promise<IndexEntry> {
    await this.reviewer();
    const entry = await this.db.indexEntry(id);
    if (!entry) throw new NotFoundError("Not found.");
    if (!storagePrefix) throw new InputError("Photo storage is not set up here.");
    await this.db.updateIndexResult(id, cleanIndexPhoto(input, entry.result, storagePrefix, this.session.userId), this.session.userId);
    return (await this.db.indexEntry(id))!;
  }

  async seedDemoIndex(): Promise<number> {
    await this.reviewer();
    const have = new Set((await this.db.approvedIndex()).map((e) => `${e.subject}|${e.market}|${e.result.name}|${e.result.item.name}`));
    let added = 0;
    for (const { moment } of Object.values(FIXTURES)) {
      const rows = [...Object.entries(moment.markets).flatMap(([market, rs]) => rs.map((result) => ({ market: market as string | null, result }))), ...(moment.results ?? []).map((result) => ({ market: null, result }))];
      for (const { market, result } of rows) {
        const key = `${moment.subject.canonical}|${market}|${result.name}|${result.item.name}`;
        if (have.has(key)) continue;
        have.add(key);
        await this.db.createIndexEntry({ subject: moment.subject.canonical, aliases: moment.subject.aliases, market, result: { ...result, synthetic: true }, status: "approved", account_id: null, submitted_by: this.session.userId });
        added++;
      }
    }
    return added;
  }

  // ---- API tokens ----------------------------------------------------------

  async listApiTokens() {
    const { account } = await this.account();
    return (await this.db.apiTokens(account.id)).map(({ token_hash: _hash, ...t }) => t);
  }

  /** The token is returned once and only its hash is kept. Owners only. */
  async createApiToken(nameInput: string, scopesInput: unknown): Promise<{ id: string; token: string }> {
    const { account, role } = await this.account();
    if (role !== "owner") throw new ForbiddenError("Only an owner can create API tokens.");
    const scopes = API_SCOPES.filter((s) => Array.isArray(scopesInput) && scopesInput.includes(s));
    if (!scopes.length) throw new InputError("Choose at least one permission.");
    if ((await this.db.apiTokens(account.id)).filter((t) => !t.revoked_at).length >= 10) throw new InputError("At most 10 active tokens. Revoke one first.");
    const token = `smqr_${[...crypto.getRandomValues(new Uint8Array(24))].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
    const row = await this.db.createApiToken({ account_id: account.id, name: requireName(nameInput).slice(0, 60), token_hash: await sha256(token), scopes, created_by: this.session.userId });
    return { id: row.id, token };
  }

  async revokeApiToken(id: string): Promise<void> {
    const { account, role } = await this.account();
    if (role !== "owner") throw new ForbiddenError("Only an owner can revoke API tokens.");
    await this.db.revokeApiToken(id, account.id);
  }

  private async publish(p: Placement, c: Campaign, a: Account): Promise<void> {
    const { source, destination } = resolveDestination(p, c, a);
    const version = p.published_version + 1;
    const own = p.destination && p.destination.kind !== "moment" && p.destination.until ? p.destination : null;
    if (own) {
      // An end time: the code carries both what it opens now and what follows, so the switch
      // happens on the scan Worker's clock at that moment, with nothing to run or forget.
      const next = withoutEnd(c.evergreen_destination ?? a.default_destination);
      const after = next && next.kind !== "moment" ? forScan(next) : { kind: "none" as const };
      const stored: StoredDestination = { ...forScan(own), after, placementId: p.id, campaignId: c.id, version };
      await this.codes.put(`p:${p.code}`, JSON.stringify(stored));
    } else if (destination) {
      const stored: StoredDestination = { ...forScan(destination), placementId: p.id, campaignId: c.id, version };
      await this.codes.put(`p:${p.code}`, JSON.stringify(stored));
    } else {
      // Nothing set anywhere: the scan Worker shows its default page (never a 404) and still counts the scan for this campaign.
      const stored: StoredDestination = { kind: "none", placementId: p.id, campaignId: c.id, version };
      await this.codes.put(`p:${p.code}`, JSON.stringify(stored));
    }
    await this.db.recordPublication(p.id, version, source, destination, this.session.userId);
    p.published_version = version;
  }
}

export async function sha256(text: string): Promise<string> {
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function requireName(input: string): string {
  const name = (input ?? "").trim();
  if (!name) throw new InputError("Give it a name.");
  return name.slice(0, 160);
}
function requireMedia(input: string): MediaProfile {
  if (input === "tv" || input === "print" || input === "ooh" || input === "other") return input;
  throw new InputError("Choose TV, print, billboard or other.");
}
export type { Destination };
