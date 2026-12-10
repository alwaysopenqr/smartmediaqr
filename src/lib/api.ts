import { cardSpecFor, cardSvg, exportPack, frameSvg } from "../overlay/pack";
import type { ApiScope, ApiToken, Db } from "./db";
import { InputError } from "./domain";
import { cleanDraft, newDraft } from "./moment-domain";
import { ForbiddenError, NotFoundError, Service, sha256, type CodeStore } from "./service";

// The API for approved apps and editor integrations. A token belongs to one
// account, carries scopes, and acts as the member who created it: if that
// person loses access, so does the token. Every route goes through the same
// Service the dashboard uses, so the same checks apply.

export const API_RATE_PER_MINUTE = 120;
const MAX_BODY = 64_000;

export interface ApiDeps { db: Db; codes: CodeStore; scanBase: string; now?: () => Date }

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers } });
const fail = (status: number, code: string, message: string, headers?: Record<string, string>) => json(status, { error: { code, message } }, headers);

async function authenticate(req: Request, db: Db): Promise<ApiToken | null> {
  const m = /^Bearer (smqr_[0-9a-f]{48})$/.exec(req.headers.get("authorization") ?? "");
  if (!m) return null;
  const token = await db.apiTokenByHash(await sha256(m[1]!));
  return token && !token.revoked_at ? token : null;
}

export async function handleApi(req: Request, deps: ApiDeps): Promise<Response> {
  const url = new URL(req.url);
  const path = url.pathname.replace(/^\/api\/v1/, "").replace(/\/$/, "") || "/";
  const token = await authenticate(req, deps.db);
  if (!token) return fail(401, "unauthorized", "Send a valid API token as: Authorization: Bearer smqr_…", { "www-authenticate": "Bearer" });

  const now = (deps.now ?? (() => new Date()))();
  const used = await deps.db.hitApiToken(token.id, now.toISOString().slice(0, 16));
  const rate = { "x-ratelimit-limit": String(API_RATE_PER_MINUTE), "x-ratelimit-remaining": String(Math.max(0, API_RATE_PER_MINUTE - used)) };
  if (used > API_RATE_PER_MINUTE) return fail(429, "rate_limited", `At most ${API_RATE_PER_MINUTE} requests a minute per token.`, { ...rate, "retry-after": String(60 - now.getUTCSeconds()) });

  const service = new Service(deps.db, deps.codes, { userId: token.created_by, email: "api@token" });
  const need = (scope: ApiScope) => { if (!token.scopes.includes(scope)) throw new ForbiddenError(`This token lacks the ${scope} permission.`); };
  /** The token's own account only, whatever else its creator belongs to. */
  const own = async (momentId: string) => {
    const view = await service.moment(momentId);
    if (view.row.account_id !== token.account_id) throw new NotFoundError("Not found.");
    return view;
  };
  const describe = async (momentId: string) => {
    const v = await own(momentId);
    return {
      id: v.row.id, campaignId: v.row.campaign_id, state: v.state, version: v.row.published_version, publishedAt: v.row.published_at,
      draft: v.row.draft, problems: v.problems, warnings: v.warnings,
      matches: v.matches.filter((e) => !e.result.itemRemovedOn).length,
      video: { url: `${deps.scanBase}/${v.row.video_code}` }, description: { url: `${deps.scanBase}/${v.row.description_code}` },
    };
  };

  let body: Record<string, unknown> = {};
  let raw = "";
  if (req.method === "POST" || req.method === "PATCH") {
    raw = await req.text();
    if (raw.length > MAX_BODY) return fail(413, "too_large", "The request body is too large.", rate);
    if (raw) { try { const parsed = JSON.parse(raw); if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw 0; body = parsed; } catch { return fail(400, "bad_json", "The body must be a JSON object.", rate); } }
  }

  // A retried create returns the first answer instead of making a second moment.
  const idemKey = req.method === "POST" ? req.headers.get("idempotency-key") : null;
  if (idemKey != null && !/^[\x21-\x7e]{8,128}$/.test(idemKey)) return fail(400, "bad_idempotency_key", "Idempotency-Key must be 8 to 128 printable characters.", rate);
  const fingerprint = idemKey ? await sha256(`${req.method} ${path}\n${raw}`) : "";
  if (idemKey) {
    const seen = await deps.db.apiReplay(token.id, idemKey);
    if (seen) return seen.fingerprint === fingerprint ? json(seen.status, seen.body, { ...rate, "idempotent-replay": "true" }) : fail(422, "idempotency_key_reused", "This Idempotency-Key was used for a different request.", rate);
  }
  const done = async (status: number, payload: unknown) => {
    if (idemKey) await deps.db.saveApiReplay(token.id, idemKey, fingerprint, status, payload);
    return json(status, payload, rate);
  };

  try {
    const seg = path.split("/").filter(Boolean);
    const id = seg[1] ?? "";

    // A confirmed order, redemption or booking, reported by the business's own system.
    // Sandbox only: every row is marked as test data until live reporting is approved.
    if (seg[0] === "outcomes" && seg.length === 1 && req.method === "POST") {
      need("outcomes:write");
      const t = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
      const externalId = t(body.externalId, 80), kind = t(body.kind, 12), status = t(body.status, 12), entry = t(body.entry, 12);
      if (!/^[\x21-\x7e]{3,80}$/.test(externalId)) throw new InputError("externalId must be 3 to 80 printable characters: your own id for the order or booking.");
      if (!["order", "redemption", "booking"].includes(kind)) throw new InputError("kind must be order, redemption or booking.");
      if (!["confirmed", "cancelled", "refunded"].includes(status)) throw new InputError("status must be confirmed, cancelled or refunded.");
      const amount = body.amountCents == null ? null : Number(body.amountCents);
      if (amount != null && !(Number.isInteger(amount) && amount >= 0 && amount <= 100_000_00)) throw new InputError("amountCents must be a whole number of cents.");
      const occurred = Date.parse(t(body.occurredAt, 40));
      if (Number.isNaN(occurred) || occurred > now.getTime() + 300_000) throw new InputError("occurredAt must be a time that has happened.");
      const v = await own(t(body.momentId, 40));
      const market = t(body.market, 30);
      const r = await deps.db.recordOutcome({
        account_id: token.account_id, moment_id: v.row.id, external_id: externalId, kind: kind as never, status: status as never,
        entry: entry === "video" || entry === "description" ? entry : null, market: /^[a-z-]{2,30}$/.test(market) ? market : null,
        amount_cents: amount, currency: amount == null ? null : "USD", sandbox: true, occurred_at: new Date(occurred).toISOString(), reported_by_token: token.id,
      });
      return done(r.duplicate ? 200 : 201, { id: r.outcome.id, duplicate: r.duplicate, sandbox: true, status: r.outcome.status });
    }
    if (seg[0] !== "moments" || seg.length > 3) return fail(404, "not_found", "No such route.", rate);

    if (seg.length === 1 && req.method === "POST") {
      need("moments:write");
      const campaign = await service.campaign(String(body.campaignId ?? ""));
      if (campaign.campaign.account_id !== token.account_id) throw new NotFoundError("Not found.");
      // Check the draft before anything is created, so a bad request leaves nothing behind.
      if (body.draft) cleanDraft(body.draft, newDraft("x", "x"));
      const row = await service.createMoment(campaign.campaign.id, String(body.label ?? ""));
      if (body.draft) await service.saveMomentDraft(row.id, body.draft);
      return done(201, await describe(row.id));
    }
    if (seg.length === 2 && req.method === "GET") { need("moments:read"); return json(200, await describe(id), rate); }
    if (seg.length === 2 && req.method === "PATCH") {
      need("moments:write");
      await own(id);
      await service.saveMomentDraft(id, body.draft ?? body);
      return json(200, await describe(id), rate);
    }
    if (seg[2] === "validate" && req.method === "POST") {
      need("moments:read");
      const v = await own(id);
      return json(200, { ok: v.problems.length === 0, problems: v.problems, warnings: v.warnings }, rate);
    }
    if (seg[2] === "preview" && req.method === "GET") {
      need("moments:read");
      await own(id);
      const p = await service.previewMoment(id, { source: url.searchParams.get("source") ?? "draft", city: url.searchParams.get("city") ?? "", at: url.searchParams.get("at") ?? "" });
      return json(200, { view: p.kind, sameAsLive: p.same, html: p.html }, rate);
    }
    if (seg[2] === "export" && req.method === "GET") {
      need("moments:read");
      const v = await own(id);
      const spec = cardSpecFor(deps.scanBase, v.row);
      const pack = exportPack(deps.scanBase, [v.row]);
      return json(200, { manifest: pack.manifest, description: pack.description, svg: { card: cardSvg(spec).svg, "16:9": frameSvg(spec, "16:9"), "9:16": frameSvg(spec, "9:16") } }, rate);
    }
    if (seg[2] === "publish" && req.method === "POST") {
      // Explicit and separate: creating or editing a draft never publishes.
      need("moments:publish");
      await own(id);
      const r = await service.publishMoment(id);
      return done(200, { ...r, ...(await describe(id)) });
    }
    return fail(405, "method_not_allowed", "That method is not supported on this route.", rate);
  } catch (e) {
    if (e instanceof InputError) return fail(422, "invalid", e.message, rate);
    if (e instanceof ForbiddenError) return fail(403, "forbidden", e.message, rate);
    if (e instanceof NotFoundError) return fail(404, "not_found", "Not found.", rate);
    throw e;
  }
}
