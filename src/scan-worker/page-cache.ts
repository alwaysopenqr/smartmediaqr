/**
 * Edge store for built moment pages. A page is stored under a key made of
 * everything that decides its HTML: the code, the exact published data, the
 * resolved market, how it was resolved, the minute, and any simulation
 * parameters. A page built for Irvine has a different key from Seattle's, so
 * one can never be served for the other. The phone still gets no-store.
 */
import type { MomentView } from "../moments/view";
import type { Moment } from "../moments/types";

/** FNV-1a over the published snapshot: a republish with the same version number still gets a new key. */
export function fingerprint(moment: Moment): string {
  const s = JSON.stringify(moment);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return `${moment.version}.${s.length}.${(h >>> 0).toString(36)}`;
}

const MINUTE = 60_000;

/**
 * Opening hours change on whole minutes, so every instant in one minute
 * builds the same page. A deal can start or end mid-minute: that minute is
 * not stored at all (null).
 */
export function pageCacheKey(input: { code: string; view: MomentView; at: Date; carry: string }): string | null {
  const { view, at } = input;
  const bucket = Math.floor(at.getTime() / MINUTE);
  const from = bucket * MINUTE, to = from + MINUTE;
  for (const iso of [view.moment.deal?.startsAt, view.moment.deal?.endsAt]) {
    const t = iso ? Date.parse(iso) : NaN;
    if (t > from && t < to) return null;
  }
  const q = new URLSearchParams({ near: view.near ?? "", carry: input.carry });
  return `https://page-cache.invalid/m/${input.code}/${fingerprint(view.moment)}/${view.market?.id ?? "-"}/${view.marketHow}/${view.kind}/s${view.sponsored.length}/${bucket}?${q}`;
}

interface EdgeCache { match(key: string): Promise<Response | undefined>; put(key: string, res: Response): Promise<void> }
const edge = (): EdgeCache | null => (globalThis as { caches?: { default?: EdgeCache } }).caches?.default ?? null;

export async function readPage(key: string): Promise<string | null> {
  try { const hit = await edge()?.match(key); return hit ? await hit.text() : null; } catch { return null; }
}

export async function storePage(key: string, html: string): Promise<void> {
  try { await edge()?.put(key, new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=60" } })); } catch { /* the page was already sent */ }
}
