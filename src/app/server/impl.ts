import { notFound, redirect } from "@tanstack/react-router";
import { InputError } from "../../lib/domain";
import { ForbiddenError, NotFoundError } from "../../lib/service";
import { EXPORT_KINDS } from "../../qr/export";
import { buildMatrix } from "../../qr/matrix";
import { toSvg } from "../../qr/render";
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
    if (e instanceof SignedOutError) return { ok: false, error: "You are signed out. Reload the page and sign in." };
    throw e;
  }
}

const obj = (d: unknown) => (d ?? {}) as Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v : "");

export async function getHome() {
  const session = await currentSession();
  return { signedIn: !!session, database: hasDatabase() || localMode(), google: env.GOOGLE_SIGNIN === "on" };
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
    if (!error) throw redirect({ to: "/app" });
  }
  throw redirect({ to: "/", search: { error: "link" } });
}

export async function signOut() {
  if (hasDatabase()) await authClient().auth.signOut();
  throw redirect({ to: "/" });
}

export const getCampaigns = () => { return read(async () => (await service()).listCampaigns()); };

export const getCampaign = (input: unknown) => { const data = obj(input); return read(async () => {
  const s = await service();
  const [view, me] = [await s.campaign(str(data.id)), await s.account()];
  return { ...view, role: me.role, scanBase: env.SCAN_BASE_URL };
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

export const createCampaign = (input: unknown) => { const data = obj(input); return write(async () => (await (await service()).createCampaign(str(data.name))).id); };

export const createPlacement = (input: unknown) => { const data = obj(input); return write(async () => (await (await service()).createPlacement(str(data.campaignId), { name: str(data.name), media: str(data.media), details: data.details })).id); };

export const saveDestination = (input: unknown) => { const data = obj(input); return write(async () => {
  const s = await service();
  const dest = data.destination ?? null;
  if (data.scope === "placement") await s.setPlacementDestination(str(data.id), dest);
  else if (data.scope === "campaign") await s.setCampaignEvergreen(str(data.id), dest);
  else if (data.scope === "account") await s.setAccountDefault(dest);
  else throw new InputError("Unknown destination.");
  return null;
}); };
