import { notFound, redirect } from "@tanstack/react-router";
import { InputError } from "../../lib/domain";
import { ForbiddenError, NotFoundError } from "../../lib/service";
import { EXPORT_KINDS } from "../../qr/export";
import { buildMatrix } from "../../qr/matrix";
import { toSvg } from "../../qr/render";
import { MARKETS } from "../../moments/markets";
import { cardSpecFor, cardSvg, exportPack, frameSvg } from "../../overlay/pack";
import { authClient, currentSession, env, hasDatabase, localMode, NoDatabaseError, service, SignedOutError } from "./context";

export type Result<T = null> = { ok: true; data: T } | { ok: false; error: string };

/** Reads: signed out goes to the sign-in page, another account's row is a 404. */
async function read<T>(fn: () => Promise<T>): Promise<T> {
  try { return await fn(); } catch (e) {
    if (e instanceof SignedOutError || e instanceof NoDatabaseError) throw redirect({ to: "/" });
    if (e instanceof NotFoundError) throw notFound();
    throw e;
  }
}
/** Writes: a mistake in the input comes back as a sentence to show, not a crash. */
async function write<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try { return { ok: true, data: await fn() }; } catch (e) {
    if (e instanceof InputError || e instanceof ForbiddenError || e instanceof NotFoundError) return { ok: false, error: e.message };
    if (e instanceof SignedOutError) return { ok: false, error: "You are signed out." };
    // Unexpected: keep the kind of failure in the Worker's log (never the input) so it can be found.
    console.error("write failed", e instanceof Error ? `${e.name}: ${e.message}`.slice(0, 300) : "unknown");
    throw e;
  }
}

const obj = (d: unknown) => (d ?? {}) as Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v : "");

export async function getHome() {
  const session = await currentSession();
  // The front page's "try it" code: a real code for a sample moment, drawn here so the page ships no QR library.
  const code = typeof env.DEMO_CODE === "string" && /^[A-Za-z0-9]{4,12}$/.test(env.DEMO_CODE) ? env.DEMO_CODE : "";
  // Shown only while that code is really published: a sample that opens the default page is worse than no sample.
  const published = code ? await env.CODES.get(`p:${code}`, { cacheTtl: 300 }).catch(() => null) : null;
  const demo = published ? await (async () => {
    const [{ buildMatrix }, { toSvg }] = await Promise.all([import("../../qr/matrix"), import("../../qr/render")]);
    const url = `${env.SCAN_BASE_URL}/${code}`;
    return { url, svg: toSvg(buildMatrix(url, "tv")) };
  })() : null;
  return { signedIn: !!session, database: hasDatabase() || localMode(), google: env.GOOGLE_SIGNIN === "on", demo };
}

export const sendMagicLink = (input: unknown) => { const data = obj(input); return write(async () => {
  const email = str(data.email).trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new InputError("Enter your email address.");
  const { origin } = await import("./context");
  const { error } = await authClient().auth.signInWithOtp({ email, options: { emailRedirectTo: `${origin()}/auth/callback` } });
  if (error) throw new InputError(error.status === 429 ? "Too many sign-in emails. Wait a minute and try again." : "We could not send the email. Try again.");
  return null;
}); };

export const googleSignInUrl = () => { return write(async () => {
  const { origin } = await import("./context");
  const { data, error } = await authClient().auth.signInWithOAuth({ provider: "google", options: { redirectTo: `${origin()}/auth/callback`, skipBrowserRedirect: true } });
  if (error || !data.url) throw new InputError("Google sign-in is not available.");
  return data.url;
}); };

export async function finishSignIn(input: unknown) {
  const data = obj(input);
  const code = str(data.code);
  if (code && hasDatabase()) {
    const { error } = await authClient().auth.exchangeCodeForSession(code);
    if (!error) {
      // Signed in from an invitation link: carry on to it.
      const join = (await import("./context")).pendingJoin();
      if (join) throw redirect({ to: "/join/$token", params: { token: join } });
      throw redirect({ to: "/app" });
    }
  }
  throw redirect({ to: "/", search: { error: "link" } });
}

export async function signOut() {
  if (hasDatabase()) await authClient().auth.signOut();
  throw redirect({ to: "/" });
}

export const getCampaigns = () => { return read(async () => {
  const s = await service();
  return { ...(await s.listCampaigns()), workspaces: await s.workspaces(), entries: await s.newEntries().catch((e) => { console.error("entries unavailable", e instanceof Error ? e.message.slice(0, 200) : "unknown"); return []; }), team: await s.team().catch((e) => { console.error("team unavailable", e instanceof Error ? e.message.slice(0, 200) : "unknown"); return null; }), tokens: await s.listApiTokens(), apiBase: `${(await import("./context")).origin()}/api/v1` };
}); };
export const switchAccount = (input: unknown) => { const data = obj(input); return write(async () => {
  const id = await (await service()).switchTo(data.id);
  (await import("./context")).rememberAccount(id);
  return null;
}); };
/** Makes the client's workspace and switches to it, so the next thing on screen is that client's first code. */
export const createClient = (input: unknown) => { const data = obj(input); return write(async () => {
  const account = await (await service()).createClient(data.name);
  (await import("./context")).rememberAccount(account.id);
  return null;
}); };
export const createInvite = (input: unknown) => { const data = obj(input); return write(async () => (await service()).createInvite(data.role)); };
export const removeInvite = (input: unknown) => { const data = obj(input); return write(async () => { await (await service()).removeInvite(data.id); return null; }); };
/** The invitation page. Signed out, the link is remembered so that signing in carries on to it. */
export const getInvite = async (input: unknown) => {
  const token = str(obj(input).token);
  const ctx = await import("./context");
  try {
    const invite = await ctx.invitePreview(token);
    const session = await currentSession();
    if (!session && invite.state === "open") ctx.rememberJoin(token);
    return { invite, signedIn: !!session, email: session?.email ?? "", database: hasDatabase() || localMode(), google: env.GOOGLE_SIGNIN === "on" };
  } catch (e) { if (e instanceof NotFoundError || e instanceof NoDatabaseError) throw notFound(); throw e; }
};
/** Joins and switches to that workspace, so the next screen is the one they were invited to. */
export const acceptInvite = (input: unknown) => { const data = obj(input); return write(async () => {
  const id = await (await service()).acceptInvite(data.token);
  const ctx = await import("./context"); ctx.rememberAccount(id); ctx.forgetJoin();
  return null;
}); };
export const renameWorkspace = (input: unknown) => { const data = obj(input); return write(async () => { await (await service()).renameWorkspace(data.id, data.name); return null; }); };

export const createToken = (input: unknown) => { const data = obj(input); return write(async () => (await service()).createApiToken(str(data.name), data.scopes)); };
export const revokeToken = (input: unknown) => { const data = obj(input); return write(async () => { await (await service()).revokeApiToken(str(data.id)); return null; }); };

export const getCampaign = (input: unknown) => { const data = obj(input); return read(async () => {
  const s = await service();
  const [view, me] = [await s.campaign(str(data.id)), await s.account()];
  const moments = await s.listMoments(str(data.id));
  return {
    ...view, role: me.role, scanBase: env.SCAN_BASE_URL, reviewer: await s.isReviewer(),
    // A moment's two codes are shown with the moment, not as loose placements.
    placements: view.placements.filter((p) => p.destination?.kind !== "moment"),
    moments: moments.map((m) => ({ id: m.id, label: m.draft.label, startSec: m.draft.startSec, endSec: m.draft.endSec, action: m.draft.action, status: m.draft.status, version: m.published_version, live: m.published_version > 0 && !!m.published_hash })),
    description: exportPack(env.SCAN_BASE_URL, moments).description,
  };
}); };

export const getPlacement = (input: unknown) => { const data = obj(input); return read(async () => {
  const s = await service();
  const view = await s.placement(str(data.id));
  const scanUrl = `${env.SCAN_BASE_URL}/${view.placement.code}`;
  const m = buildMatrix(scanUrl, view.placement.media);
  return {
    ...view, role: (await s.account()).role, scanUrl,
    qr: { svg: toSvg(m), modules: m.size, ec: m.ec, kinds: EXPORT_KINDS[view.placement.media] },
  };
}); };

export const quickStart = (input: unknown) => write(async () => (await (await service()).quickStart(obj(input))).placementId);
export const createCampaign = (input: unknown) => { const data = obj(input); return write(async () => (await (await service()).createCampaign(str(data.name))).id); };

export const createPlacement = (input: unknown) => { const data = obj(input); return write(async () => (await (await service()).createPlacement(str(data.campaignId), { name: str(data.name), media: str(data.media), details: data.details })).id); };

export const getLeads = (input: unknown) => { const data = obj(input); return read(async () => (await service()).leads(str(data.id))); };
export const deleteLead = (input: unknown) => { const data = obj(input); return write(async () => { await (await service()).deleteLead(str(data.id), str(data.leadId)); return null; }); };

export const saveDestination = (input: unknown) => { const data = obj(input); return write(async () => {
  const s = await service();
  const dest = data.destination ?? null;
  if (data.scope === "placement") await s.setPlacementDestination(str(data.id), dest);
  else if (data.scope === "campaign") await s.setCampaignEvergreen(str(data.id), dest);
  else if (data.scope === "account") await s.setAccountDefault(dest);
  else throw new InputError("Unknown destination.");
  return null;
}); };

// ---- Moments ---------------------------------------------------------------

export const createMoment = (input: unknown) => { const data = obj(input); return write(async () => (await (await service()).createMoment(str(data.campaignId), str(data.label))).id); };

export const getMoment = (input: unknown) => { const data = obj(input); return read(async () => {
  const s = await service();
  const view = await s.moment(str(data.id));
  const spec = cardSpecFor(env.SCAN_BASE_URL, view.row);
  const siblings = await s.listMoments(view.row.campaign_id);
  const compact = (e: (typeof view.matches)[number]) => ({ id: e.id, market: e.market, name: e.result.name, branch: e.result.branch ?? "", item: e.result.item.name, source: e.result.source, verifiedOn: e.result.verifiedOn, status: e.status, removed: !!e.result.itemRemovedOn, synthetic: !!e.result.synthetic, match: e.result.match });
  return {
    account: view.account, campaign: view.campaign, role: (await s.account()).role,
    id: view.row.id, draft: view.row.draft, version: view.row.published_version, publishedAt: view.row.published_at, state: view.state,
    problems: view.problems, warnings: view.warnings,
    matches: view.matches.map(compact), suggestions: view.suggestions.map(compact),
    markets: MARKETS.map((m) => ({ id: m.id, name: `${m.name}, ${m.region}` })),
    videoUrl: `${env.SCAN_BASE_URL}/${view.row.video_code}`, descriptionUrl: `${env.SCAN_BASE_URL}/${view.row.description_code}`,
    card: cardSvg(spec), cardLabel: spec.label, frames: { "16:9": frameSvg(spec, "16:9"), "9:16": frameSvg(spec, "9:16") },
    pack: exportPack(env.SCAN_BASE_URL, siblings),
  };
}); };

export const saveMoment = (input: unknown) => { const data = obj(input); return write(async () => { await (await service()).saveMomentDraft(str(data.id), data.draft); return null; }); };

/** Save, then publish what was saved. One button, one request. */
export const publishMoment = (input: unknown) => { const data = obj(input); return write(async () => {
  const s = await service();
  if (data.draft) await s.saveMomentDraft(str(data.id), data.draft);
  return s.publishMoment(str(data.id));
}); };

export const previewMoment = (input: unknown) => { const data = obj(input); return write(async () => (await service()).previewMoment(str(data.id), { source: str(data.source), city: str(data.city), at: str(data.at) })); };

export const suggestEntry = (input: unknown) => { return write(async () => (await (await service()).suggestIndexEntry(input)).id); };

export const getReview = () => { return read(async () => {
  const s = await service();
  const { account } = await s.account();
  return { account, ...(await s.reviewQueue()) };
}); };

export const reviewEntry = (input: unknown) => { const data = obj(input); return write(async () => { await (await service()).reviewIndexEntry(str(data.id), str(data.decision), str(data.note)); return null; }); };

export const getLive = (input: unknown) => { const data = obj(input); return read(async () => {
  const s = await service();
  const [view, me, live] = [await s.campaign(str(data.id)), await s.account(), await s.liveView(str(data.id))];
  return { campaign: { id: view.campaign.id, name: view.campaign.name }, account: view.account, role: me.role, scanBase: env.SCAN_BASE_URL, ...live };
}); };

export const getResults = (input: unknown) => { const data = obj(input); return read(async () => {
  const s = await service();
  const [view, me, results, airings] = [await s.campaign(str(data.id)), await s.account(), await s.results(str(data.id), Number(data.days) || 28, new Date(), str(data.tz) || "UTC"), await s.airingReport(str(data.id))];
  return { campaign: { id: view.campaign.id, name: view.campaign.name }, account: view.account, role: me.role, hasTv: view.placements.some((p) => p.media === "tv"), ...results, airings, share: await s.reportLink(str(data.id)) };
}); };
export const createReportLink = (input: unknown) => { const data = obj(input); return write(async () => (await service()).createReportLink(str(data.id))); };
export const deleteReportLink = (input: unknown) => { const data = obj(input); return write(async () => { await (await service()).deleteReportLink(str(data.id)); return null; }); };
/** The public report page. A wrong or switched-off link is a plain 404. */
export const getSharedReport = async (input: unknown) => { const data = obj(input);
  try { const { sharedReport } = await import("./context"); return await sharedReport(data.token, Number(data.days) || 28, str(data.tz) || "UTC"); }
  catch (e) { if (e instanceof NotFoundError || e instanceof NoDatabaseError) throw notFound(); throw e; }
};
export const createPlacementsBatch = (input: unknown) => { const data = obj(input); return write(async () => (await service()).createPlacementsBatch(str(data.campaignId), data.rows)); };
export const uploadAirings = (input: unknown) => { const data = obj(input); return write(async () => (await service()).uploadAirings(str(data.id), data.text, data.zone)); };
export const clearAirings = (input: unknown) => { const data = obj(input); return write(async () => { await (await service()).clearAirings(str(data.id)); return null; }); };

export const openLive = (input: unknown) => { const data = obj(input); return write(async () => { await (await service()).openLiveChannel(str(data.id)); return null; }); };

export const liveCommand = (input: unknown) => { const data = obj(input); return write(async () => (await service()).liveCommand(str(data.id), data.command, env.SCAN_BASE_URL)); };

export const setEntryPhoto = (input: unknown) => { const data = obj(input); return write(async () => { await (await service()).setIndexPhoto(str(data.id), data.photo, (await import("./context")).photoPrefix()); return null; }); };
export const editEntry = (input: unknown) => { const data = obj(input); return write(async () => { await (await service()).editIndexEntry(str(data.id), data.edit); return null; }); };

export const seedDemo = () => { return write(async () => (await service()).seedDemoIndex()); };
