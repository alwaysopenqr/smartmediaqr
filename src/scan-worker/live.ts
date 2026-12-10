import { overlayPage } from "../live/overlay-page";
import { playerDemoPage } from "../player/demo-page";
import { operatorState, publicState, type Applied, type LiveState } from "../live/state";

// Live channels on the scan Worker. A channel is registered by the signed-in
// app (two KV keys); its state lives in one Durable Object so show and hide
// take effect at once everywhere. The overlay URL carries a read key that can
// only read. Commands need the channel's write key, which never appears in
// any URL: it is sent as a bearer token by the operator's server.

/** What the router needs from a channel's object. The real one is in live-object.ts. */
export interface ChannelStub { read(): Promise<LiveState>; command(input: unknown): Promise<Applied> }
export interface LiveEnv { CODES: KVNamespace; SIMULATE?: string; LIVE?: { idFromName(name: string): unknown; get(id: never): ChannelStub } }
/** `lc:{channelId}`: the write key's hash. `lr:{readKey}`: which channel a read key opens. */
export interface ChannelRecord { writeHash: string; readKey: string }

const JSON_HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" };
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
const READ = /^\/live\/o\/([0-9a-f]{32})(\/state)?\/?$/;
const WRITE = /^\/live\/c\/([0-9a-f-]{36})\/?$/;

async function sha256(text: string): Promise<string> {
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))].map((b) => b.toString(16).padStart(2, "0")).join("");
}
/** Compares in constant time so a wrong key learns nothing from how fast it was refused. */
function same(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

/** Returns null when the path is not a live route. */
export async function handleLive(req: Request, env: LiveEnv): Promise<Response | null> {
  const url = new URL(req.url);
  if (!url.pathname.startsWith("/live/")) return null;
  // Timelines for players we control. Published by the app under `t:{id}`; read-only here.
  const tl = /^\/live\/(t|player)\/([A-Za-z0-9_-]{4,64})\/?$/.exec(url.pathname);
  if (tl) {
    if (req.method !== "GET" && req.method !== "HEAD") return new Response(null, { status: 405, headers: { allow: "GET, HEAD" } });
    if (tl[1] === "player") {
      // The stand-in player is a staging demo, not a product page.
      if (env.SIMULATE !== "on") return json(404, { error: "No such live route." });
      return new Response(playerDemoPage(`/live/t/${tl[2]}`), { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'" } });
    }
    const timeline = await env.CODES.get(`t:${tl[2]}`, { type: "json", cacheTtl: 30 });
    return timeline ? json(200, timeline) : json(404, { error: "No such timeline." });
  }
  if (!env.LIVE) return json(503, { error: "Live overlays are not set up here." });

  const read = READ.exec(url.pathname);
  if (read) {
    if (req.method !== "GET" && req.method !== "HEAD") return new Response(null, { status: 405, headers: { allow: "GET, HEAD" } });
    const ref = await env.CODES.get<{ channelId: string }>(`lr:${read[1]}`, { type: "json", cacheTtl: 60 });
    // An unknown key gets an overlay that never shows anything, so a broadcast never displays an error.
    if (!read[2]) {
      return new Response(overlayPage(`/live/o/${read[1]}/state`, url.searchParams.get("frame") === "9x16" ? "9:16" : "16:9"), {
        headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'" },
      });
    }
    if (!ref) return json(200, { seq: 0, visible: false, expiresInMs: 0 });
    const state = await env.LIVE.get(env.LIVE.idFromName(ref.channelId) as never).read();
    return json(200, publicState(state, Date.now()));
  }

  const write = WRITE.exec(url.pathname);
  if (write) {
    if (req.method !== "GET" && req.method !== "POST") return new Response(null, { status: 405, headers: { allow: "GET, POST" } });
    const key = /^Bearer ([A-Za-z0-9_-]{32,128})$/.exec(req.headers.get("authorization") ?? "")?.[1];
    const record = await env.CODES.get<ChannelRecord>(`lc:${write[1]}`, { type: "json" });
    if (!key || !record || !same(await sha256(key), record.writeHash)) return json(401, { error: "Not authorised for this channel." });
    const stub = env.LIVE.get(env.LIVE.idFromName(write[1]!) as never);
    if (req.method === "GET") return json(200, operatorState(await stub.read(), Date.now()));
    let body: unknown;
    try { const text = await req.text(); if (text.length > 80_000) throw 0; body = JSON.parse(text); } catch { return json(400, { error: "The body must be JSON." }); }
    const res = await stub.command(body);
    const state = operatorState(res.state, Date.now());
    return res.ok ? json(200, { ok: true, state }) : json(res.reason === "conflict" ? 409 : 422, { ok: false, error: res.message, state });
  }
  return json(404, { error: "No such live route." });
}
