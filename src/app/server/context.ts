import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { getCookies, getRequest, setCookie } from "@tanstack/react-start/server";
import { env as workerEnv } from "cloudflare:workers";
import { MemoryDb, type Db } from "../../lib/db";
import { SupabaseDb } from "../../lib/db-supabase";
import { httpLiveGateway } from "../../lib/live-gateway";
import { PHOTO_BUCKET, unusedPhotos } from "../../lib/photos";
import { Service, type Session } from "../../lib/service";

export interface AppEnv {
  CODES: KVNamespace;
  SCAN_BASE_URL: string;
  /** The scan Worker, for live channel commands. Absent where it is not bound; plain fetch is used then. */
  SCAN?: { fetch(req: Request): Promise<Response> };
  /** The scan Worker's private entrypoint: hourly counts for the results screen. */
  SCAN_INTERNAL?: { tally(campaignId: string, sinceHour: string): Promise<import("../../tally/buckets").TallyRow[]>; minutes(campaignId: string, sinceMinute: string): Promise<import("../../tally/buckets").MinuteRows> };
  SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  GOOGLE_SIGNIN?: string;
  /** A published sample code shown on the front page as "try it". Absent: the block is left out. */
  DEMO_CODE?: string;
}
export const env = workerEnv as unknown as AppEnv;

export const hasDatabase = () => !!(env.SUPABASE_URL && env.SUPABASE_ANON_KEY && env.SUPABASE_SERVICE_ROLE_KEY);
/** Local `vite dev` with no database configured: an in-memory one and a fixed local user. Never in a built Worker. */
export const localMode = () => import.meta.env.DEV && !hasDatabase();

export class SignedOutError extends Error {}
export class NoDatabaseError extends Error {}

/** The auth client for this request: the session lives in cookies. */
export function authClient() {
  if (!hasDatabase()) throw new NoDatabaseError("The database is not connected yet.");
  const secure = new URL(getRequest().url).protocol === "https:";
  return createServerClient(env.SUPABASE_URL!, env.SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => Object.entries(getCookies()).map(([name, value]) => ({ name, value: value ?? "" })),
      setAll: (all) => { for (const c of all) setCookie(c.name, c.value, { ...c.options, httpOnly: true, secure, sameSite: "lax", path: "/" }); },
    },
  });
}

const g = globalThis as unknown as { __smqrLocalDb?: MemoryDb };

/** The workspace the person last switched to. Only a preference: the service checks they belong to it. */
const ACCOUNT_COOKIE = "smqr_account";
function chosenAccount(): string | undefined {
  const v = getCookies()[ACCOUNT_COOKIE];
  return v && /^[0-9a-f-]{36}$/.test(v) ? v : undefined;
}
export function rememberAccount(id: string) {
  const secure = new URL(getRequest().url).protocol === "https:";
  setCookie(ACCOUNT_COOKIE, id, { httpOnly: true, secure, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 365 });
}

/** An invitation link opened while signed out: remembered so sign-in can carry on to it. */
const JOIN_COOKIE = "smqr_join";
export function rememberJoin(token: string) {
  const secure = new URL(getRequest().url).protocol === "https:";
  setCookie(JOIN_COOKIE, token, { httpOnly: true, secure, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 });
}
export function pendingJoin(): string | undefined {
  const v = getCookies()[JOIN_COOKIE];
  return v && /^[A-Za-z0-9_-]{24,64}$/.test(v) ? v : undefined;
}
export function forgetJoin() {
  const secure = new URL(getRequest().url).protocol === "https:";
  setCookie(JOIN_COOKIE, "", { httpOnly: true, secure, sameSite: "lax", path: "/", maxAge: 0 });
}
/** What an invitation link says before sign-in: no session. The token is checked by the service. */
export async function invitePreview(token: unknown) {
  if (!hasDatabase() && !localMode()) throw new NoDatabaseError("The database is not connected yet.");
  return Service.invitePreview(database(), token);
}

export async function currentSession(): Promise<Session | null> {
  if (localMode()) return { userId: "00000000-0000-4000-8000-000000000001", email: "local@smartmediaqr.test", accountId: chosenAccount() };
  if (!hasDatabase()) return null;
  // getUser checks the session with the auth server; a cookie alone is not trusted.
  const { data } = await authClient().auth.getUser();
  return data.user?.email ? { userId: data.user.id, email: data.user.email, accountId: chosenAccount() } : null;
}

function database(): Db {
  if (localMode()) return g.__smqrLocalDb ??= new MemoryDb();
  return new SupabaseDb(createClient(env.SUPABASE_URL!, env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false, autoRefreshToken: false } }));
}
const tallyGateway = () => (env.SCAN_INTERNAL ? { read: (id: string, since: string) => env.SCAN_INTERNAL!.tally(id, since), minutes: (id: string, since: string) => env.SCAN_INTERNAL!.minutes(id, since) } : undefined);

/** A contact form was sent from a landing page: no session. */
export async function submitLead(placementId: string, form: Record<string, unknown>) {
  if (!hasDatabase() && !localMode()) return null;
  return Service.submitLead(database(), placementId, form);
}

/** A report link's page: no session. The link's token is checked by the service. */
export async function sharedReport(token: unknown, days: number, zone: unknown) {
  if (!hasDatabase() && !localMode()) throw new NoDatabaseError("The database is not connected yet.");
  return Service.sharedReport(database(), tallyGateway(), token, days, new Date(), zone);
}

export async function service(): Promise<Service> {
  const session = await currentSession();
  if (!session) throw hasDatabase() || localMode() ? new SignedOutError("Sign in first.") : new NoDatabaseError("The database is not connected yet.");
  const db = database();
  if (localMode()) (db as MemoryDb).reviewers.add(session.userId); // local dev only: the one local user reviews the index too
  const live = httpLiveGateway((req) => (env.SCAN ? env.SCAN.fetch(req) : fetch(req)), env.SCAN_BASE_URL);
  // Counts are read over a private service binding; without it the results screen says they are unavailable.
  const tally = tallyGateway();
  return new Service(db, { put: (k, v) => env.CODES.put(k, v), delete: (k) => env.CODES.delete(k) }, session, live, tally);
}

/** Where uploaded photos are served from, or null where no storage is connected. */
export const photoPrefix = () => (hasDatabase() ? `${env.SUPABASE_URL!.replace(/\/$/, "")}/storage/v1/object/public/${PHOTO_BUCKET}/` : null);
/**
 * Tidies a workspace's photo folder before a new upload: removes photos that are over an hour old and on no
 * page, and says how many remain. Best effort: a failure here never stops an upload.
 */
export async function tidyPhotos(folder: string, inUse: string): Promise<number> {
  if (!hasDatabase()) return 0;
  try {
    const sb = createClient(env.SUPABASE_URL!, env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await sb.storage.from(PHOTO_BUCKET).list(folder, { limit: 1000 });
    if (error || !data) return 0;
    const gone = unusedPhotos(data.map((f) => ({ name: f.name, created_at: f.created_at ?? null })), folder, inUse);
    if (gone.length) await sb.storage.from(PHOTO_BUCKET).remove(gone);
    return data.length - gone.length;
  } catch (e) { console.error("photo tidy failed", e instanceof Error ? e.message.slice(0, 160) : "unknown"); return 0; }
}
/** Keeps an uploaded photo and returns its public address. Null where no storage is connected (local dev). */
export async function storePhoto(path: string, bytes: Uint8Array, type: string): Promise<string | null> {
  if (!hasDatabase()) return null;
  const sb = createClient(env.SUPABASE_URL!, env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await sb.storage.from(PHOTO_BUCKET).upload(path, bytes, { contentType: type, cacheControl: "31536000", upsert: false });
  if (error) throw new Error(`photo storage: ${error.message.slice(0, 160)}`);
  return `${env.SUPABASE_URL!.replace(/\/$/, "")}/storage/v1/object/public/${PHOTO_BUCKET}/${path}`;
}

export const origin = () => new URL(getRequest().url).origin;
