/**
 * Edge scan Worker: the hot path. GET /{code} -> one KV read -> the stored
 * page or a 302. The scan is logged after the response (waitUntil) and never
 * blocks it. No path returns a 404 or a dead page.
 */
import { renderDemoAction, renderMoment } from "../moments/render";
import type { EdgeGeo } from "../moments/markets";
import { ACTION_KEYS, type MomentEntry, type PublishedMoment, type Result } from "../moments/types";
import { buildView } from "../moments/view";
import { handleLive, type LiveEnv } from "./live";
import { pageCacheKey, readPage, storePage } from "./page-cache";
import { minuteOf, type TallyPoint } from "../tally/buckets";

export interface Env {
  /** code -> current destination. Written by publish, read here. */
  CODES: KVNamespace;
  /** Scan events (Analytics Engine). Optional so the Worker runs without it. */
  SCANS?: AnalyticsEngineDataset;
  /** Where "/" and the last-resort page's link go. */
  SITE_URL?: string;
  /** The dashboard's address: where a landing page's contact form is handed on to. */
  APP_URL?: string;
  /** "on" only on staging: lets ?at= and ?geo= simulate a time and an edge location for demos and previews. */
  SIMULATE?: string;
  /** Live channels (Durable Object). Optional so the Worker runs without it. */
  LIVE?: LiveEnv["LIVE"];
  /** "on" stores built moment pages at the edge, keyed by market, data and minute. Off unless measured to help. */
  EDGE_CACHE?: string;
  /** Hourly counts per campaign (Durable Object), read by the dashboard. Optional so the Worker runs without it. */
  TALLY?: { idFromName(name: string): unknown; get(id: never): { add(hour: string, p: TallyPoint): Promise<void> } };
  /** "on" lets a moment's labelled sponsored section show. Off by default: no paid placement appears anywhere. */
  SPONSORED?: string;
}

/** What a code opens once its own destination's end time has passed. */
type After = { kind: "url"; url: string } | { kind: "page"; html: string } | { kind: "none" };

/**
 * A destination with an end time gives way to what follows it, on this Worker's clock.
 * The placement and campaign stay on the record, so the scan is still counted for them.
 */
export function afterEnd(dest: StoredDestination | null, nowMs: number): { dest: StoredDestination | null; ended: boolean } {
  if (!dest || (dest.kind !== "url" && dest.kind !== "page") || !dest.until) return { dest, ended: false };
  const end = Date.parse(dest.until);
  if (Number.isNaN(end) || nowMs < end) return { dest, ended: false };
  return { dest: { ...(dest.after ?? { kind: "none" }), placementId: dest.placementId, campaignId: dest.campaignId, version: dest.version }, ended: true };
}

/** What publish stores under `p:{code}` (and under `default`). */
export type StoredDestination =
  | { kind: "page"; html: string; placementId?: string; campaignId?: string; version?: number; until?: string; after?: After }
  | { kind: "url"; url: string; placementId?: string; campaignId?: string; version?: number; until?: string; after?: After }
  /** A placement with no destination anywhere yet: it opens the default page, and its scans still count for its campaign. */
  | { kind: "none"; placementId?: string; campaignId?: string; version?: number }
  | MomentEntry;

const CODE = /^\/([A-Za-z0-9]{4,12})\/?$/;
const ACTION = /^\/a\/([A-Za-z0-9]{4,12})\/?$/;
const HTML_HEADERS = { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer" };
/** KV edge cache, seconds. A publish is live everywhere within this. */
export const KV_CACHE_TTL = 30;

const BOT_UA = /bot|crawl|spider|preview|scanner|facebookexternalhit|slurp|headless|curl|wget|python-requests|monitor|whatsapp|telegram|slack|discord|skype|linkexpanding|google-safety|bingpreview/i;

export function classify(req: Request): { bot: boolean; device: "ios" | "android" | "desktop" | "other" } {
  const ua = req.headers.get("user-agent") ?? "";
  const purpose = `${req.headers.get("purpose") ?? ""} ${req.headers.get("sec-purpose") ?? ""}`;
  const bot = !ua || BOT_UA.test(ua) || /prefetch|preview|prerender/i.test(purpose) || req.method === "HEAD";
  const device = /iphone|ipad|ipod/i.test(ua) ? "ios" : /android/i.test(ua) ? "android" : /windows|macintosh|linux/i.test(ua) ? "desktop" : "other";
  return { bot, device };
}

function safeUrl(u: string): string | null {
  try {
    const p = new URL(u);
    return p.protocol === "https:" || p.protocol === "http:" ? p.toString() : null;
  } catch { return null; }
}

function lastResortPage(site: string | undefined): string {
  const link = site && safeUrl(site) ? `<a href="${safeUrl(site)}">Visit our site</a>` : "";
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Thanks for scanning</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;font:17px/1.5 system-ui,sans-serif;background:#0f1115;color:#f4f4f5;text-align:center}main{padding:32px;max-width:420px}h1{font-size:28px;margin:0 0 8px}a{display:inline-block;margin-top:20px;padding:14px 22px;border-radius:12px;background:#f4f4f5;color:#0f1115;text-decoration:none;font-weight:600}</style><main><h1>Thanks for scanning</h1><p>This offer is being updated. Check back shortly for what's next.</p>${link}</main></html>`;
}

function respond(dest: Exclude<StoredDestination, MomentEntry> | null, env: Env, head: boolean): Response {
  if (dest?.kind === "url") {
    const url = safeUrl(dest.url);
    if (url) return new Response(null, { status: 302, headers: { location: url, "cache-control": "no-store" } });
  }
  const html = dest?.kind === "page" && dest.html ? dest.html : lastResortPage(env.SITE_URL);
  return new Response(head ? null : html, {
    status: 200,
    // no-store on the phone so every scan reaches the edge and is counted;
    // the page itself is served from KV's edge cache.
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" },
  });
}

interface MomentLog { event: "scan" | "action"; momentId: string; entry: string; market: string; marketHow: string; view: string; resultId: string; action?: string }

async function logScan(req: Request, env: Env, code: string, dest: StoredDestination | null, source: string, moment?: MomentLog): Promise<void> {
  const { bot, device } = classify(req);
  await tally(req, env, code, dest, bot, moment).catch(() => {});
  if (!env.SCANS) return;
  const cf = (req as Request & { cf?: Record<string, unknown> }).cf ?? {};
  // Coarse geo only. No IP address, no precise location.
  env.SCANS.writeDataPoint({
    indexes: [code],
    blobs: [
      moment?.event ?? "scan", dest?.placementId ?? "", dest?.campaignId ?? "", dest?.kind ?? "none", source, device,
      String(cf.city ?? ""), String(cf.region ?? ""), String(cf.country ?? ""), String(cf.timezone ?? ""),
      // Moment fields (blob11 on): which moment, which entry (on-video QR or description link), what was shown.
      moment?.momentId ?? "", moment?.entry ?? "", moment?.market ?? "", moment?.marketHow ?? "", moment?.view ?? "", moment?.resultId ?? "", moment?.action ?? "",
    ],
    doubles: [bot ? 1 : 0, dest?.version ?? 0],
  });
}

/** Adds one to the campaign's hourly count. Only a code that belongs to a campaign is counted. */
async function tally(req: Request, env: Env, code: string, dest: StoredDestination | null, bot: boolean, moment?: MomentLog): Promise<void> {
  const campaignId = dest?.campaignId;
  if (!env.TALLY || !campaignId || !/^[0-9a-f-]{36}$/.test(campaignId)) return;
  const q = new URL(req.url).searchParams;
  const preview = env.SIMULATE === "on" && (q.has("at") || q.has("geo"));
  await env.TALLY.get(env.TALLY.idFromName(campaignId) as never).add(minuteOf(new Date()), {
    code, placementId: dest.placementId ?? "", event: moment?.event ?? "scan", momentId: moment?.momentId ?? "",
    entry: (moment?.entry ?? "") as TallyPoint["entry"], market: moment?.market ?? "", marketHow: moment?.marketHow ?? "",
    view: moment?.view ?? "", action: moment?.action ?? "", bot, preview,
  });
}

const cookie = (req: Request, name: string) => new RegExp(`(?:^|;\\s*)${name}=([a-z-]{2,30})`).exec(req.headers.get("cookie") ?? "")?.[1] ?? null;

/** The visitor's own city choice (link or remembered), the edge's coarse estimate, and the time. */
function visitor(req: Request, env: Env): { chosen: string | null; picked: string | null; geo: EdgeGeo; at: Date; carry: string } {
  const url = new URL(req.url);
  const cf = (req as Request & { cf?: Record<string, unknown> }).cf ?? {};
  let geo: EdgeGeo = { city: cf.city as string, regionCode: cf.regionCode as string, metroCode: cf.metroCode as string, country: cf.country as string };
  let at = new Date();
  const carry: string[] = [];
  if (env.SIMULATE === "on") {
    const simAt = url.searchParams.get("at"), simGeo = url.searchParams.get("geo");
    if (simAt && !Number.isNaN(Date.parse(simAt))) { at = new Date(simAt); carry.push(`at=${encodeURIComponent(simAt)}`); }
    if (simGeo) {
      const [city, regionCode, metroCode] = simGeo.slice(0, 80).split("|");
      geo = { city, regionCode, metroCode, country: "US" };
      carry.push(`geo=${encodeURIComponent(simGeo.slice(0, 80))}`);
    }
  }
  const picked = /^[a-z-]{2,30}$/.test(url.searchParams.get("city") ?? "") ? url.searchParams.get("city") : null;
  return { chosen: picked ?? cookie(req, "smqr_city"), picked, geo, at, carry: carry.join("&") };
}

async function loadMoment(env: Env, id: string): Promise<PublishedMoment | null> {
  if (!/^[A-Za-z0-9_-]{4,64}$/.test(id)) return null;
  return env.CODES.get<PublishedMoment>(`m:${id}`, { type: "json", cacheTtl: KV_CACHE_TTL });
}

/**
 * The moment page. The view (market, results, states) is decided on every
 * request from the published snapshot, the visitor's market and the clock.
 * The phone always gets no-store. With EDGE_CACHE on, the built HTML may be
 * kept at the edge under a key that names the market, the exact data and the
 * minute (page-cache.ts), so Irvine's page is never served in Seattle.
 */
async function momentResponse(req: Request, env: Env, ctx: ExecutionContext, code: string, entry: MomentEntry, head: boolean): Promise<{ res: Response; log: MomentLog } | null> {
  const moment = await loadMoment(env, entry.momentId);
  if (!moment) return null;
  const who = visitor(req, env);
  const view = buildView(moment, { chosenCity: who.chosen, geo: who.geo, at: who.at, sponsored: env.SPONSORED === "on" });
  const headers = new Headers(HTML_HEADERS);
  // Remember only a city the visitor picked themselves. First-party, functional, 30 days.
  if (who.picked && view.market?.id === who.picked) headers.append("set-cookie", `smqr_city=${who.picked}; Path=/; Max-Age=2592000; SameSite=Lax; Secure`);
  let html: string | null = null;
  if (!head) {
    const key = env.EDGE_CACHE === "on" ? pageCacheKey({ code, view, at: who.at, carry: who.carry }) : null;
    const stored = key ? await readPage(key) : null;
    html = stored ?? renderMoment(view, { path: `/${code}`, carry: who.carry });
    headers.set("x-smqr-page", !key ? "built" : stored ? "stored" : "built-stored");
    if (key && !stored) { const page = html; ctx.waitUntil(storePage(key, page)); }
  }
  return {
    res: new Response(html, { status: 200, headers }),
    log: { event: "scan", momentId: moment.id, entry: entry.entry, market: view.market?.id ?? "", marketHow: view.marketHow, view: view.kind, resultId: view.best?.result.id ?? "" },
  };
}


/** A tap on a result's action: logged, then sent only to a URL stored in the published moment. */
async function momentAction(req: Request, env: Env, ctx: ExecutionContext, code: string): Promise<Response> {
  const url = new URL(req.url);
  const back = `/${code}${url.search ? `?${[...url.searchParams].filter(([k]) => k === "city" || k === "at" || k === "geo").map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&")}` : ""}`;
  const home = () => new Response(null, { status: 302, headers: { location: back, "cache-control": "no-store" } });
  let entry: StoredDestination | null = null, moment: PublishedMoment | null = null;
  try {
    entry = await env.CODES.get<StoredDestination>(`p:${code}`, { type: "json", cacheTtl: KV_CACHE_TTL });
    if (entry?.kind === "moment") moment = await loadMoment(env, entry.momentId);
  } catch { /* fall through to the result page */ }
  if (entry?.kind !== "moment" || !moment || moment.status !== "active") return home();
  const key = ACTION_KEYS.find((k) => k === url.searchParams.get("t"));
  const paid: Result[] = env.SPONSORED === "on" && moment.sponsored ? [...Object.values(moment.sponsored.markets ?? {}).flat(), ...(moment.sponsored.results ?? [])] : [];
  const all: Result[] = [...Object.values(moment.markets).flat(), ...(moment.results ?? []), ...paid];
  const result = all.find((r) => r.id === url.searchParams.get("r") && !r.itemRemovedOn);
  const target = key && result ? result.actions[key] : undefined;
  if (!key || !result || !target) return home();
  const who = visitor(req, env);
  const isPaid = paid.includes(result);
  const market = Object.entries(isPaid ? moment.sponsored?.markets ?? {} : moment.markets).find(([, rs]) => rs.includes(result))?.[0] ?? "";
  const e = entry;
  ctx.waitUntil(Promise.resolve().then(() => logScan(req, env, code, e, "placement", {
    event: "action", momentId: moment!.id, entry: e.entry, market, marketHow: who.chosen ? "chosen" : "estimated", view: isPaid ? "sponsored" : "results", resultId: result.id, action: key,
  })).catch(() => {}));
  if (target.startsWith("demo:")) return new Response(renderDemoAction(target.slice(5), result.name, back), { status: 200, headers: HTML_HEADERS });
  const safe = key === "call" && /^tel:\+?[0-9-]{7,20}$/.test(target) ? target : safeUrl(target);
  return safe ? new Response(null, { status: 302, headers: { location: safe, "cache-control": "no-store" } }) : home();
}

/** Buttons a landing page reports a tap on. Anything else is ignored. */
const PAGE_TAPS = new Set(["call", "website", "save", "directions", "book", "tickets", "buy", "watch", "app", "redeem"]);
/** A tap on a landing page's button, sent by the page after the fact. Always answers at once; counting never blocks. */
function pageTap(req: Request, env: Env, ctx: ExecutionContext, code: string, action: string): Response {
  if (PAGE_TAPS.has(action)) {
    ctx.waitUntil((async () => {
      const dest = await env.CODES.get<StoredDestination>(`p:${code}`, { type: "json", cacheTtl: KV_CACHE_TTL });
      if (!dest || dest.kind === "moment" || !dest.campaignId) return;
      await logScan(req, env, code, dest, "placement", { event: "action", momentId: "", entry: "", market: "", marketHow: "", view: "page", resultId: "", action });
    })().catch(() => {}));
  }
  return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
}

/**
 * A contact form on a landing page posts to the code's own address. This Worker holds no database, so the
 * browser is sent on (307 keeps the form) to the app, named by placement. Anything else goes back to the page.
 */
async function leadPost(env: Env, path: string): Promise<Response> {
  const refuse = new Response(null, { status: 405, headers: { allow: "GET, HEAD" } });
  const back = new Response(null, { status: 303, headers: { location: path, "cache-control": "no-store" } });
  const code = /^\/([A-Za-z0-9]{4,16})$/.exec(path)?.[1];
  const app = env.APP_URL ? safeUrl(env.APP_URL) : null;
  if (!code || !app) return refuse;
  try {
    const dest = await env.CODES.get<StoredDestination>(`p:${code}`, { type: "json", cacheTtl: KV_CACHE_TTL });
    if (!dest) return refuse;
    // The code no longer opens a page (its destination changed since the form was loaded): back to what it opens now.
    if (dest.kind !== "page" || !dest.placementId || !/^[0-9a-f-]{36}$/i.test(dest.placementId)) return back;
    return new Response(null, { status: 307, headers: { location: `${app.replace(/\/$/, "")}/api/lead/${dest.placementId}`, "cache-control": "no-store" } });
  } catch { return back; }
}

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const head = req.method === "HEAD";
    // Live overlay routes are apart from the scan path: a code is never "live".
    if (req.url.includes("/live/")) { const live = await handleLive(req, env); if (live) return live; }
    const path = new URL(req.url).pathname;
    if (req.method === "POST") {
      const tap = /^\/([A-Za-z0-9]{4,16})\/a\/([a-z]{3,12})$/.exec(path);
      if (tap) return pageTap(req, env, ctx, tap[1]!, tap[2]!);
      return leadPost(env, path);
    }
    if (req.method !== "GET" && !head) return new Response(null, { status: 405, headers: { allow: "GET, HEAD" } });
    if (path === "/" && env.SITE_URL && safeUrl(env.SITE_URL)) return Response.redirect(safeUrl(env.SITE_URL)!, 302);
    if (path === "/favicon.ico" || path === "/robots.txt") {
      return new Response(path === "/robots.txt" ? "User-agent: *\nDisallow: /\n" : null, { status: path === "/robots.txt" ? 200 : 204, headers: { "cache-control": "public, max-age=86400" } });
    }

    const actionCode = ACTION.exec(path)?.[1];
    if (actionCode) return momentAction(req, env, ctx, actionCode);

    const code = CODE.exec(path)?.[1];
    let dest: StoredDestination | null = null;
    /** Set when the code is a real placement that has no destination: it is logged as that placement. */
    let owner: StoredDestination | null = null;
    let source = "placement";
    try {
      if (code) dest = await env.CODES.get<StoredDestination>(`p:${code}`, { type: "json", cacheTtl: KV_CACHE_TTL });
      // Staging can ask "what would this open at that time?"; such requests are counted as simulations.
      const simAt = env.SIMULATE === "on" ? Date.parse(new URL(req.url).searchParams.get("at") ?? "") : NaN;
      const switched = afterEnd(dest, Number.isNaN(simAt) ? Date.now() : simAt);
      if (switched.ended) { dest = switched.dest; source = "after-end"; }
      if (dest?.kind === "none") { owner = dest; dest = null; }
      if (!dest) {
        // Unknown code, or a placement with nothing set: the default, then the built-in page.
        source = "default";
        dest = await env.CODES.get<StoredDestination>("default", { type: "json", cacheTtl: KV_CACHE_TTL });
        if (!dest) source = "last-resort";
      }
    } catch {
      source = "last-resort"; // KV trouble still answers with a page
    }
    if (code && dest?.kind === "moment") {
      const shown = await momentResponse(req, env, ctx, code, dest, head);
      if (shown) {
        ctx.waitUntil(Promise.resolve().then(() => logScan(req, env, code, dest, source, shown.log)).catch(() => {}));
        return shown.res;
      }
      dest = null; source = "last-resort"; // the moment's snapshot is missing: still a page, never a 404
    }
    const res = respond(dest as Exclude<StoredDestination, MomentEntry> | null, env, head);
    if (code) ctx.waitUntil(Promise.resolve().then(() => logScan(req, env, code, owner ?? dest, source)).catch(() => {}));
    return res;
  },
} satisfies ExportedHandler<Env>;
