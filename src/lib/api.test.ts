import { describe, expect, it } from "vitest";
import { DEMO_AT } from "../../fixtures/dumplings";
import scanWorker from "../scan-worker/handler";
import type { Env } from "../scan-worker/handler";
import { API_RATE_PER_MINUTE, handleApi } from "./api";
import { MemoryDb } from "./db";
import { Service } from "./service";

async function world() {
  const db = new MemoryDb();
  const kv = new Map<string, string>();
  const codes = { put: async (k: string, v: string) => void kv.set(k, v), delete: async (k: string) => void kv.delete(k) };
  const as = (userId: string) => new Service(db, codes, { userId, email: `${userId}@example.com` });
  db.reviewers.add("reviewer");
  await as("reviewer").seedDemoIndex();
  const james = as("james");
  const campaign = await james.createCampaign("Shanghai Soup Dumpling Crawl");
  let clock = new Date("2026-12-10T10:00:00Z");
  const call = async (token: string | null, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await handleApi(new Request(`https://app.test/api/v1${path}`, { method, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body), headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers } }), { db, codes, scanBase: "https://s.test", now: () => clock });
    return { status: res.status, headers: res.headers, body: (await res.json()) as any };
  };
  const scan = async (path: string) => {
    const env = { SIMULATE: "on", CODES: { get: async (k: string) => (kv.has(k) ? JSON.parse(kv.get(k)!) : null) } } as unknown as Env;
    const res = await scanWorker.fetch(new Request(`https://s.test/${path}`, { headers: { "user-agent": "iPhone" } }), env, { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext);
    return res.text();
  };
  const token = async (scopes: string[], who = james) => (await who.createApiToken("test", scopes)).token;
  return { db, kv, as, james, campaign, call, scan, token, setClock: (d: string) => { clock = new Date(d); } };
}

describe("token API", () => {
  it("refuses a missing, malformed, unknown or revoked token", async () => {
    const w = await world();
    expect((await w.call(null, "GET", "/moments/x")).status).toBe(401);
    expect((await w.call("smqr_nope", "GET", "/moments/x")).status).toBe(401);
    expect((await w.call(`smqr_${"0".repeat(48)}`, "GET", "/moments/x")).status).toBe(401);
    const made = await w.james.createApiToken("temp", ["moments:read"]);
    await w.james.revokeApiToken(made.id);
    expect((await w.call(made.token, "GET", "/moments/x")).status).toBe(401);
    // Only the hash is stored.
    expect(JSON.stringify(w.db.tokenRows)).not.toContain(made.token);
  });

  it("creates a draft, validates, previews, and publishes only when asked with the publish permission", async () => {
    const w = await world();
    const editor = await w.token(["moments:read", "moments:write"]);
    const made = await w.call(editor, "POST", "/moments", { campaignId: w.campaign.id, label: "Soup dumplings near you", draft: { subject: "XLB", start: "2:14", end: "2:51" } });
    expect(made.status).toBe(201);
    expect(made.body.state).toBe("draft");
    expect(made.body.draft.startSec).toBe(134);
    expect(made.body.matches).toBe(5);
    const id = made.body.id as string;
    const code = (made.body.video.url as string).split("/").pop()!;

    const check = await w.call(editor, "POST", `/moments/${id}/validate`);
    expect(check.body.ok).toBe(true);
    expect(check.body.warnings.join(" ")).toContain("evergreen");

    const preview = await w.call(editor, "GET", `/moments/${id}/preview?city=seattle&at=${DEMO_AT}`);
    expect(preview.body.view).toBe("results");
    expect(preview.body.html).toContain("Pike Street Dumpling Co.");

    // Nothing is live yet, and this token cannot make it live.
    expect(await w.scan(code)).not.toContain("Pike Street");
    const denied = await w.call(editor, "POST", `/moments/${id}/publish`);
    expect(denied.status).toBe(403);
    expect(await w.scan(code)).not.toContain("Pike Street");

    const publisher = await w.token(["moments:read", "moments:publish"]);
    const first = await w.call(publisher, "POST", `/moments/${id}/publish`);
    expect(first.body).toMatchObject({ version: 1, changed: true, state: "published" });
    expect((await w.call(publisher, "POST", `/moments/${id}/publish`)).body).toMatchObject({ version: 1, changed: false });
    expect(await w.scan(`${code}?city=seattle&at=${DEMO_AT}`)).toContain("Pike Street Dumpling Co.");

    const pack = await w.call(publisher, "GET", `/moments/${id}/export`);
    expect(pack.body.manifest.moments[0].show).toEqual({ startSec: 134, endSec: 171 });
    expect(pack.body.svg["16:9"]).toContain("<svg");
    expect(pack.body.description).toMatch(/^2:14 Soup dumplings near you: https:\/\/s\.test\//);
  });

  it("a retried create with the same key returns the first answer and makes one moment", async () => {
    const w = await world();
    const t = await w.token(["moments:read", "moments:write"]);
    const body = { campaignId: w.campaign.id, label: "Once" };
    const a = await w.call(t, "POST", "/moments", body, { "idempotency-key": "retry-0001" });
    const b = await w.call(t, "POST", "/moments", body, { "idempotency-key": "retry-0001" });
    expect(b.status).toBe(201);
    expect(b.body.id).toBe(a.body.id);
    expect(b.headers.get("idempotent-replay")).toBe("true");
    expect(w.db.momentRows).toHaveLength(1);
    const c = await w.call(t, "POST", "/moments", { ...body, label: "Different" }, { "idempotency-key": "retry-0001" });
    expect(c.status).toBe(422);
    expect(w.db.momentRows).toHaveLength(1);
  });

  it("reaches only its own account, even when its creator belongs to others", async () => {
    const w = await world();
    const other = w.as("mallory");
    const theirs = await other.createCampaign("Other account");
    const theirMoment = await other.createMoment(theirs.id, "Private");
    const mine = await w.token(["moments:read", "moments:write", "moments:publish"]);
    for (const [method, path, body] of [["GET", `/moments/${theirMoment.id}`], ["PATCH", `/moments/${theirMoment.id}`, { label: "x" }], ["POST", `/moments/${theirMoment.id}/publish`], ["GET", `/moments/${theirMoment.id}/preview`], ["POST", "/moments", { campaignId: theirs.id, label: "x" }]] as const) {
      expect((await w.call(mine, method, path, body)).status).toBe(404);
    }
    // James is also a member of Mallory's account: his token is still bound to the account it was made in.
    w.db.members.push({ account_id: theirMoment.account_id, user_id: "james", role: "editor" });
    expect((await w.call(mine, "GET", `/moments/${theirMoment.id}`)).status).toBe(404);
    expect((await other.moment(theirMoment.id)).row.draft.label).toBe("Private");
  });

  it("stops working when its creator loses access, and only owners can make tokens", async () => {
    const w = await world();
    const t = await w.token(["moments:read", "moments:write"]);
    const made = await w.call(t, "POST", "/moments", { campaignId: w.campaign.id, label: "A" });
    w.db.members.find((m) => m.user_id === "james")!.role = "viewer";
    expect((await w.call(t, "PATCH", `/moments/${made.body.id}`, { label: "B" })).status).toBe(403);
    await expect(w.james.createApiToken("x", ["moments:read"])).rejects.toThrow("Only an owner");
    w.db.members.splice(w.db.members.findIndex((m) => m.user_id === "james"), 1);
    expect((await w.call(t, "GET", `/moments/${made.body.id}`)).status).toBe(404);
  });

  it("limits each token per minute and says when to retry", async () => {
    const w = await world();
    const t = await w.token(["moments:read"]);
    for (let i = 0; i < API_RATE_PER_MINUTE; i++) await w.call(t, "GET", "/moments/none");
    const over = await w.call(t, "GET", "/moments/none");
    expect(over.status).toBe(429);
    expect(Number(over.headers.get("retry-after"))).toBeGreaterThan(0);
    w.setClock("2026-12-10T10:01:00Z");
    expect((await w.call(t, "GET", "/moments/none")).status).toBe(404);
  });

  it("answers bad input with a clear error, never a crash", async () => {
    const w = await world();
    const t = await w.token(["moments:read", "moments:write"]);
    expect((await w.call(t, "POST", "/moments", "{not json")).status).toBe(400);
    expect((await w.call(t, "POST", "/moments", "x".repeat(70_000))).status).toBe(413);
    expect((await w.call(t, "POST", "/moments", { campaignId: w.campaign.id, label: "" })).status).toBe(422);
    expect((await w.call(t, "POST", "/moments", { campaignId: w.campaign.id, label: "A", draft: { videoUrl: "https://evil.example.com/v" } })).status).toBe(422);
    expect(w.db.momentRows).toHaveLength(0);
    expect((await w.call(t, "GET", "/nothing")).status).toBe(404);
    expect((await w.call(t, "DELETE", "/moments/abc")).status).toBe(405);
    expect((await w.call(t, "POST", "/moments", { campaignId: w.campaign.id, label: "A" }, { "idempotency-key": "short" })).status).toBe(400);
  });

  it("takes a partner's confirmed outcome once, in sandbox, for its own account's moment only", async () => {
    const w = await world();
    const editor = await w.token(["moments:read", "moments:write"]);
    const made = await w.call(editor, "POST", "/moments", { campaignId: w.campaign.id, label: "A" });
    const body = { momentId: made.body.id, externalId: "pos-1001", kind: "order", status: "confirmed", entry: "video", market: "irvine", amountCents: 2300, occurredAt: "2026-12-10T09:00:00Z" };
    expect((await w.call(editor, "POST", "/outcomes", body)).status).toBe(403);
    const partner = await w.token(["outcomes:write"]);
    const first = await w.call(partner, "POST", "/outcomes", body);
    expect(first).toMatchObject({ status: 201, body: { duplicate: false, sandbox: true } });
    expect((await w.call(partner, "POST", "/outcomes", body)).body).toMatchObject({ duplicate: true, id: first.body.id });
    expect((await w.call(partner, "POST", "/outcomes", { ...body, status: "refunded" })).status).toBe(201);
    expect(w.db.outcomeRows.map((o) => [o.status, o.sandbox])).toEqual([["confirmed", true], ["refunded", true]]);
    for (const bad of [{ ...body, kind: "tap" }, { ...body, amountCents: 1.5 }, { ...body, occurredAt: "2031-01-01T00:00:00Z" }, { ...body, externalId: "" }]) expect((await w.call(partner, "POST", "/outcomes", bad)).status).toBe(422);
    const other = await w.as("mallory").createMoment((await w.as("mallory").createCampaign("X")).id, "Theirs");
    expect((await w.call(partner, "POST", "/outcomes", { ...body, momentId: other.id })).status).toBe(404);
    expect(w.db.outcomeRows).toHaveLength(2);
  });
});
