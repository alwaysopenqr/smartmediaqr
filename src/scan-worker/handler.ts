/**
 * Edge scan Worker: the hot path. GET /{code} -> one KV read -> the stored
 * page or a 302. The scan is logged after the response (waitUntil) and never
 * blocks it. No path returns a 404 or a dead page.
 */
export interface Env {
  /** code -> current destination. Written by publish, read here. */
  CODES: KVNamespace;
  /** Scan events (Analytics Engine). Optional so the Worker runs without it. */
  SCANS?: AnalyticsEngineDataset;
  /** Where "/" and the last-resort page's link go. */
  SITE_URL?: string;
}

/** What publish stores under `p:{code}` (and under `default`). */
export type StoredDestination =
  | { kind: "page"; html: string; placementId?: string; campaignId?: string; version?: number }
  | { kind: "url"; url: string; placementId?: string; campaignId?: string; version?: number };

const CODE = /^\/([A-Za-z0-9]{4,12})\/?$/;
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

function respond(dest: StoredDestination | null, env: Env, head: boolean): Response {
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

function logScan(req: Request, env: Env, code: string, dest: StoredDestination | null, source: string): void {
  if (!env.SCANS) return;
  const { bot, device } = classify(req);
  const cf = (req as Request & { cf?: Record<string, unknown> }).cf ?? {};
  // Coarse geo only. No IP address, no precise location.
  env.SCANS.writeDataPoint({
    indexes: [code],
    blobs: [
      "scan", dest?.placementId ?? "", dest?.campaignId ?? "", dest?.kind ?? "none", source, device,
      String(cf.city ?? ""), String(cf.region ?? ""), String(cf.country ?? ""), String(cf.timezone ?? ""),
    ],
    doubles: [bot ? 1 : 0, dest?.version ?? 0],
  });
}

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const head = req.method === "HEAD";
    if (req.method !== "GET" && !head) return new Response(null, { status: 405, headers: { allow: "GET, HEAD" } });
    const path = new URL(req.url).pathname;
    if (path === "/" && env.SITE_URL && safeUrl(env.SITE_URL)) return Response.redirect(safeUrl(env.SITE_URL)!, 302);
    if (path === "/favicon.ico" || path === "/robots.txt") {
      return new Response(path === "/robots.txt" ? "User-agent: *\nDisallow: /\n" : null, { status: path === "/robots.txt" ? 200 : 204, headers: { "cache-control": "public, max-age=86400" } });
    }

    const code = CODE.exec(path)?.[1];
    let dest: StoredDestination | null = null;
    let source = "placement";
    try {
      if (code) dest = await env.CODES.get<StoredDestination>(`p:${code}`, { type: "json", cacheTtl: KV_CACHE_TTL });
      if (!dest) {
        // Unknown or unpublished code: the account-wide default, then the built-in page.
        source = "default";
        dest = await env.CODES.get<StoredDestination>("default", { type: "json", cacheTtl: KV_CACHE_TTL });
        if (!dest) source = "last-resort";
      }
    } catch {
      source = "last-resort"; // KV trouble still answers with a page
    }
    const res = respond(dest, env, head);
    if (code) ctx.waitUntil(Promise.resolve().then(() => logScan(req, env, code, dest, source)).catch(() => {}));
    return res;
  },
} satisfies ExportedHandler<Env>;
