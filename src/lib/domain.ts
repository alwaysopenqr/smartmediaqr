import type { MediaProfile } from "../qr/matrix";

/** What a placement, a campaign's evergreen or an account's default can point to. */
export type Destination =
  | { kind: "url"; url: string }
  | { kind: "page"; html: string }
  /** One entry (the on-video QR or the description link) of a moment. Set only by the moment service. */
  | { kind: "moment"; momentId: string; entry: "video" | "description" };

export type Role = "owner" | "editor" | "viewer";
export interface Account { id: string; name: string; kind: "advertiser" | "agency"; default_destination: Destination | null }
export interface Campaign { id: string; account_id: string; name: string; evergreen_destination: Destination | null; created_at: string }
export interface Placement {
  id: string; campaign_id: string; account_id: string; name: string; media: MediaProfile;
  details: Record<string, string>; code: string; destination: Destination | null;
  published_version: number; published_at: string | null; created_at: string;
}

/** What the scan Worker reads from KV under `p:{code}`. Keep in step with src/scan-worker/handler.ts. */
export type StoredDestination = (Destination | { kind: "none" }) & { placementId: string; campaignId: string; version: number };

// No 0/O, 1/l/I: a code may be read aloud or typed from a spec sheet.
const ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
export function generateCode(length = 6): string {
  const out: string[] = [];
  while (out.length < length) {
    const bytes = crypto.getRandomValues(new Uint8Array(length * 2));
    for (const b of bytes) {
      // Rejection sampling: no modulo bias.
      if (b < 256 - (256 % ALPHABET.length) && out.length < length) out.push(ALPHABET[b % ALPHABET.length]!);
    }
  }
  return out.join("");
}

export class InputError extends Error {}

const PRIVATE_HOST = /^(localhost|.*\.local|.*\.internal|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.|\[)/i;

/** External destinations: https only, a public host, no credentials in the URL. */
export function parseExternalUrl(input: string): string {
  let u: URL;
  const text = input.trim();
  try { u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`); } catch { throw new InputError("That is not a web address."); }
  if (u.protocol !== "https:") throw new InputError("The address must start with https://");
  if (u.username || u.password) throw new InputError("The address must not contain a user name or password.");
  if (PRIVATE_HOST.test(u.hostname) || !u.hostname.includes(".")) throw new InputError("The address must be a public website.");
  if (u.toString().length > 2000) throw new InputError("The address is too long.");
  return u.toString();
}

export function parseDestination(input: unknown): Destination | null {
  if (input == null) return null;
  const d = input as { kind?: string; url?: string; html?: string };
  if (d.kind === "url" && typeof d.url === "string") return { kind: "url", url: parseExternalUrl(d.url) };
  if (d.kind === "page" && typeof d.html === "string" && d.html.trim()) {
    if (d.html.length > 500_000) throw new InputError("The page is too large.");
    return { kind: "page", html: d.html };
  }
  throw new InputError("Choose a web address or a page.");
}

/** Fallback chain (brief 4.3): placement, then campaign evergreen, then account default. */
export function resolveDestination(p: Pick<Placement, "destination">, c: Pick<Campaign, "evergreen_destination">, a: Pick<Account, "default_destination">):
  { source: "placement" | "campaign" | "account" | "none"; destination: Destination | null } {
  if (p.destination) return { source: "placement", destination: p.destination };
  if (c.evergreen_destination) return { source: "campaign", destination: c.evergreen_destination };
  if (a.default_destination) return { source: "account", destination: a.default_destination };
  return { source: "none", destination: null };
}

export const MEDIA_LABEL: Record<MediaProfile, string> = { tv: "TV", print: "Print", ooh: "Billboard / OOH", other: "Other" };

/** The facts each media type records (brief 4.1). All optional: publish first, ask later. */
export const MEDIA_FIELDS: Record<MediaProfile, { key: string; label: string; hint?: string }[]> = {
  tv: [
    { key: "station", label: "Station or network", hint: "KTLA" },
    { key: "market", label: "Market", hint: "Los Angeles" },
    { key: "daypart", label: "Daypart", hint: "Early news" },
    { key: "spot_length", label: "Spot length", hint: "30 s" },
    { key: "flight", label: "Flight dates", hint: "Jan 6 to Feb 2" },
  ],
  print: [
    { key: "publication", label: "Publication", hint: "Orange Coast Magazine" },
    { key: "issue", label: "Issue", hint: "March 2027" },
    { key: "on_sale", label: "On-sale date", hint: "Feb 20" },
    { key: "position", label: "Page or position", hint: "Page 14, right hand" },
    { key: "ad_size", label: "Ad size", hint: "Full page" },
  ],
  ooh: [
    { key: "operator", label: "Operator", hint: "Outfront" },
    { key: "location", label: "Location", hint: "I-405 at Jamboree, northbound" },
    { key: "latlng", label: "Latitude, longitude", hint: "33.6846, -117.8265" },
    { key: "format", label: "Format", hint: "14 x 48 bulletin" },
    { key: "dates", label: "Dates", hint: "Jan 1 to Mar 31" },
  ],
  other: [
    { key: "channel", label: "Channel", hint: "Direct mail" },
    { key: "notes", label: "Notes" },
  ],
};

export function cleanDetails(media: MediaProfile, input: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  const src = (input ?? {}) as Record<string, unknown>;
  for (const f of MEDIA_FIELDS[media]) {
    const v = typeof src[f.key] === "string" ? (src[f.key] as string).trim().slice(0, 200) : "";
    if (v) out[f.key] = v;
  }
  return out;
}
