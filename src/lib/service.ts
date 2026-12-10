import type { MediaProfile } from "../qr/matrix";
import { CodeTakenError, type Db } from "./db";
import {
  cleanDetails, generateCode, InputError, parseDestination, resolveDestination,
  type Account, type Campaign, type Destination, type Placement, type Role, type StoredDestination,
} from "./domain";

/** The part of KV the app writes. The scan Worker reads the same keys. */
export interface CodeStore {
  put(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
}

export class NotFoundError extends Error {}
export class ForbiddenError extends Error {}

export interface Session { userId: string; email: string }

/**
 * Every dashboard action. Each one finds the caller's membership first; a
 * row in another account is reported as not found, never as forbidden.
 */
export class Service {
  constructor(private db: Db, private codes: CodeStore, private session: Session) {}

  /** The caller's account; the first sign-in creates one. */
  async account(): Promise<{ account: Account; role: Role }> {
    const mine = await this.db.memberships(this.session.userId);
    if (mine[0]) return mine[0];
    const name = this.session.email.split("@")[0]?.slice(0, 80) || "My account";
    return { account: await this.db.createAccountWithOwner(`${name}'s account`, this.session.userId), role: "owner" };
  }

  private async can(accountId: string, write: boolean): Promise<Account> {
    const m = (await this.db.memberships(this.session.userId)).find((x) => x.account.id === accountId);
    if (!m) throw new NotFoundError("Not found.");
    if (write && m.role === "viewer") throw new ForbiddenError("Your role can view but not change this.");
    return m.account;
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

  async setPlacementDestination(id: string, input: unknown): Promise<void> {
    const { placement, campaign, account } = await this.placement(id);
    await this.can(account.id, true);
    const destination = parseDestination(input);
    await this.db.setPlacementDestination(id, destination);
    await this.publish({ ...placement, destination }, campaign, account);
  }

  /** Changing the evergreen republishes every placement that falls back to it. */
  async setCampaignEvergreen(id: string, input: unknown): Promise<void> {
    const campaign = await this.db.campaign(id);
    if (!campaign) throw new NotFoundError("Not found.");
    const account = await this.can(campaign.account_id, true);
    const evergreen_destination = parseDestination(input);
    await this.db.setCampaignEvergreen(id, evergreen_destination);
    const next = { ...campaign, evergreen_destination };
    for (const p of await this.db.placementsByCampaign(id)) if (!p.destination) await this.publish(p, next, account);
  }

  async setAccountDefault(input: unknown): Promise<void> {
    const { account } = await this.account();
    await this.can(account.id, true);
    const default_destination = parseDestination(input);
    await this.db.setAccountDefault(account.id, default_destination);
    const next = { ...account, default_destination };
    const campaigns = new Map((await this.db.campaigns(account.id)).map((c) => [c.id, c]));
    for (const p of await this.db.placementsByAccount(account.id)) {
      const c = campaigns.get(p.campaign_id)!;
      if (!p.destination && !c.evergreen_destination) await this.publish(p, c, next);
    }
  }

  private async publish(p: Placement, c: Campaign, a: Account): Promise<void> {
    const { source, destination } = resolveDestination(p, c, a);
    const version = p.published_version + 1;
    if (destination) {
      const stored: StoredDestination = { ...destination, placementId: p.id, campaignId: c.id, version };
      await this.codes.put(`p:${p.code}`, JSON.stringify(stored));
    } else {
      // Nothing set anywhere: the scan Worker shows its default page. Never a 404.
      await this.codes.delete(`p:${p.code}`);
    }
    await this.db.recordPublication(p.id, version, source, destination, this.session.userId);
    p.published_version = version;
  }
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
