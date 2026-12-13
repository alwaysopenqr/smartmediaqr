import { MARKETS, marketById } from "../moments/markets";
import type { ActionType, Deal, Link, Moment, MomentStatus, Result } from "../moments/types";
import { validateMoment } from "../moments/validate";
import { InputError, parseExternalUrl } from "./domain";

/** What the creator edits. Nothing here reaches a scan until it is published. */
export interface MomentDraft {
  label: string;
  action: ActionType;
  /** Does the answer depend on where the viewer is? */
  local: boolean;
  startSec: number;
  endSec: number;
  /** The exact dish, item, venue or destination, in the creator's words. Matched to the reviewed index by name or alias. */
  subject: string;
  videoTitle: string;
  creator?: string;
  /** An already published video, to identify it. Never fetched. */
  videoUrl?: string;
  originalReference?: Moment["originalReference"];
  evergreen?: Link;
  deal?: Deal;
  status: MomentStatus;
  cardLabel?: string;
  cardHint?: string;
  /** No code is burned into the video: only the description link is exported. The video code still exists and is never reused. */
  linkOnly?: boolean;
}

export interface MomentRow {
  id: string; account_id: string; campaign_id: string;
  draft: MomentDraft;
  /** The snapshot scans read. Null until the first publish. */
  published: Moment | null;
  published_version: number;
  /** Hash of the published content, set once the scan store holds it. */
  published_hash: string | null;
  published_at: string | null;
  video_placement_id: string; video_code: string;
  description_placement_id: string; description_code: string;
  created_at: string; updated_at: string;
}

export type ReviewStatus = "pending" | "approved" | "rejected";
/** One reviewed fact: this exact item at this exact place (or a route, product or guide), with its evidence. */
export interface IndexEntry {
  id: string;
  subject: string; aliases: string[];
  /** A supported market id, or null for an answer that is the same everywhere. */
  market: string | null;
  result: Result;
  status: ReviewStatus;
  account_id: string | null; submitted_by: string | null;
  reviewed_by: string | null; reviewed_at: string | null; review_note: string | null;
  created_at: string;
}

export const ACTION_LABEL: Record<ActionType, string> = {
  find_nearby: "Find nearby", visit_featured: "Visit the featured place", shop: "Shop", book: "Book", learn: "Learn", save: "Save",
};

const norm = (s: string) => s.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
/** Soup dumplings match xiao long bao (a reviewed alias), not every dumpling. Exact names only. */
export const matchesSubject = (subject: string, e: Pick<IndexEntry, "subject" | "aliases">) => {
  const s = norm(subject);
  return !!s && (norm(e.subject) === s || e.aliases.some((a) => norm(a) === s));
};

const t = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const opt = (v: string) => v || undefined;
const iso = (v: unknown) => { const s = t(v, 40); return s && !Number.isNaN(Date.parse(s)) ? new Date(s).toISOString() : undefined; };

/** "2:14", "1:02:03" or plain seconds. */
export function parseStamp(input: unknown): number {
  if (typeof input === "number" && Number.isFinite(input)) return Math.max(0, Math.floor(input));
  const s = t(input, 12);
  if (!/^\d{1,5}(:[0-5]?\d){0,2}$/.test(s)) throw new InputError("Write times like 2:14.");
  return s.split(":").reduce((sum, part) => sum * 60 + Number(part), 0);
}
export const stamp = (sec: number) => (sec >= 3600 ? `${Math.floor(sec / 3600)}:${String(Math.floor((sec % 3600) / 60)).padStart(2, "0")}` : `${Math.floor(sec / 60)}`) + `:${String(sec % 60).padStart(2, "0")}`;

const VIDEO_HOSTS = /(^|\.)(youtube\.com|youtu\.be|vimeo\.com|tiktok\.com|instagram\.com|twitch\.tv)$/;

/** Cleans whatever the form or the API sent. Publish-first: only the shape is enforced here; publish checks the rest. */
export function cleanDraft(input: unknown, base: MomentDraft): MomentDraft {
  const d = (input ?? {}) as Record<string, unknown>;
  const has = (k: string) => Object.prototype.hasOwnProperty.call(d, k);
  const out: MomentDraft = { ...base };
  if (has("label")) out.label = t(d.label, 80);
  if (has("action")) {
    if (!(t(d.action, 20) in ACTION_LABEL)) throw new InputError("Choose what the moment leads to.");
    out.action = d.action as ActionType;
  }
  if (has("local")) out.local = d.local === true;
  if (has("start")) out.startSec = parseStamp(d.start);
  if (has("end")) out.endSec = parseStamp(d.end);
  if (has("subject")) out.subject = t(d.subject, 80);
  if (has("videoTitle")) out.videoTitle = t(d.videoTitle, 80);
  if (has("creator")) out.creator = opt(t(d.creator, 80));
  if (has("videoUrl")) {
    const v = t(d.videoUrl, 300);
    if (!v) out.videoUrl = undefined;
    else {
      const url = parseExternalUrl(v);
      if (!VIDEO_HOSTS.test(new URL(url).hostname)) throw new InputError("Paste a link to the published video (YouTube, Vimeo, TikTok, Instagram or Twitch).");
      out.videoUrl = url;
    }
  }
  if (has("status")) {
    if (!["active", "paused", "retired"].includes(t(d.status, 10))) throw new InputError("Unknown status.");
    out.status = d.status as MomentStatus;
  }
  if (has("originalReference")) {
    const r = (d.originalReference ?? {}) as Record<string, unknown>;
    const name = t(r.name, 80);
    out.originalReference = name ? { name, where: opt(t(r.where, 80)), note: opt(t(r.note, 240)), url: t(r.url, 300) ? parseExternalUrl(t(r.url, 300)) : undefined, closedOn: /^\d{4}-\d{2}-\d{2}$/.test(t(r.closedOn, 10)) ? t(r.closedOn, 10) : undefined } : undefined;
  }
  if (has("evergreen")) {
    const e = (d.evergreen ?? {}) as Record<string, unknown>;
    const url = t(e.url, 300);
    out.evergreen = url ? { label: t(e.label, 80) || "Watch the full video", url: parseExternalUrl(url) } : undefined;
  }
  if (has("deal")) {
    const g = (d.deal ?? {}) as Record<string, unknown>;
    const text = t(g.text, 240);
    out.deal = text ? { text, startsAt: iso(g.startsAt), endsAt: iso(g.endsAt), state: g.state === "paused" || g.state === "sold_out" ? g.state : undefined } : undefined;
  }
  if (has("linkOnly")) out.linkOnly = d.linkOnly === true ? true : undefined;
  if (has("cardLabel")) out.cardLabel = opt(t(d.cardLabel, 22));
  if (has("cardHint")) out.cardHint = opt(t(d.cardHint, 26));
  if (out.endSec <= out.startSec) out.endSec = out.startSec + 15;
  return out;
}

export function newDraft(label: string, videoTitle: string): MomentDraft {
  return { label, action: "find_nearby", local: true, startSec: 0, endSec: 15, subject: "", videoTitle, status: "active" };
}

/**
 * The snapshot a publish would store: the draft plus every approved index
 * entry that matches its subject. Pending and rejected entries never appear.
 * Preview and publish both build exactly this.
 */
export function assembleMoment(row: Pick<MomentRow, "id">, draft: MomentDraft, index: IndexEntry[], version: number): Moment {
  const matched = index.filter((e) => e.status === "approved" && matchesSubject(draft.subject, e))
    .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
  // The permission record is the reviewer's paperwork: it stays on the index entry.
  const result = (e: IndexEntry): Result => { const { photoPermission: _private, ...shown } = e.result; return { ...shown, id: e.id }; };
  const markets: Record<string, Result[]> = {};
  if (draft.local) {
    for (const m of MARKETS) markets[m.id] = [];
    for (const e of matched) if (e.market && marketById(e.market)) markets[e.market]!.push(result(e));
  }
  const aliases = [...new Set(matched.flatMap((e) => [e.subject, ...e.aliases]))].filter((a) => norm(a) !== norm(draft.subject)).slice(0, 8);
  return {
    id: row.id, version, status: draft.status, label: draft.label, action: draft.action, local: draft.local,
    campaign: { title: draft.videoTitle, ...(draft.creator ? { creator: draft.creator } : {}) },
    timeRange: { startSec: draft.startSec, endSec: draft.endSec },
    subject: { canonical: draft.subject, aliases },
    ...(draft.originalReference ? { originalReference: draft.originalReference } : {}),
    ...(draft.evergreen ? { evergreen: draft.evergreen } : {}),
    ...(draft.deal ? { deal: draft.deal } : {}),
    markets,
    ...(draft.local ? {} : { results: matched.filter((e) => !e.market).map(result) }),
    ...(matched.some((e) => e.result.synthetic) ? { synthetic: true } : {}),
  };
}

/** Problems that stop a publish, as sentences for the creator. */
export function publishProblems(m: Moment): string[] {
  const out: string[] = [];
  if (!m.label) out.push("Give the moment a label.");
  if (!m.subject.canonical) out.push("Say what the moment is about (the dish, item, place or destination).");
  if (!m.campaign.title) out.push("Add the video's title.");
  if (out.length) return out;
  return validateMoment(m).map((e) => e[0]!.toUpperCase() + e.slice(1) + ".");
}

/** Things worth fixing that never block a publish. */
export function publishWarnings(m: Moment): string[] {
  const out: string[] = [];
  const count = m.local ? Object.values(m.markets).flat().filter((r) => !r.itemRemovedOn).length : (m.results ?? []).filter((r) => !r.itemRemovedOn).length;
  if (count === 0) out.push(m.evergreen ? "No reviewed match yet: viewers see your evergreen link and the original reference." : "No reviewed match and no evergreen link yet: viewers see only the chapter's context.");
  if (!m.evergreen) out.push("Add an evergreen link, the step that still works after everything else changes.");
  if (m.deal && !m.deal.endsAt) out.push("The deal has no end date, so the page cannot say when it ended.");
  return out;
}

/** Stable hash of the content, ignoring the version number. Equal hash means nothing to publish. */
export async function momentHash(m: Moment): Promise<string> {
  const stable = (v: unknown): unknown => Array.isArray(v) ? v.map(stable) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v as object).sort().map((k) => [k, stable((v as Record<string, unknown>)[k])])) : v;
  const bytes = new TextEncoder().encode(JSON.stringify(stable({ ...m, version: 0 })));
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** A suggested index entry from a creator. Always pending until a reviewer approves it. */
export function cleanIndexInput(input: unknown): Pick<IndexEntry, "subject" | "aliases" | "market" | "result"> {
  const d = (input ?? {}) as Record<string, unknown>;
  const subject = t(d.subject, 80), name = t(d.name, 80), item = t(d.item, 80), source = t(d.source, 80);
  if (!subject || !name || !item) throw new InputError("Give the subject, the place or product name, and the exact item.");
  if (!source) throw new InputError("Say where this was checked (for example: the restaurant's own menu page).");
  const market = t(d.market, 30) || null;
  if (market && !marketById(market)) throw new InputError("That area is not supported yet.");
  const type = (["place", "item", "route", "guide", "event"] as const).find((x) => x === d.type) ?? "place";
  const actions: Result["actions"] = {};
  for (const k of ["site", "menu", "directions", "order", "book", "buy", "manual"] as const) {
    const v = t((d.actions as Record<string, unknown> | undefined)?.[k], 300);
    if (v) actions[k] = parseExternalUrl(v);
  }
  const zone = t(d.timeZone, 40) || "America/Los_Angeles";
  try { new Intl.DateTimeFormat("en-US", { timeZone: zone }); } catch { throw new InputError("Unknown time zone."); }
  return {
    subject, market,
    aliases: (Array.isArray(d.aliases) ? d.aliases : t(d.aliases, 300).split(",")).map((a) => t(a, 60)).filter(Boolean).slice(0, 12),
    result: {
      id: "pending", name, branch: opt(t(d.branch, 80)), type,
      item: { name: item, detail: opt(t(d.detail, 240)), price: opt(t(d.price, 20)) },
      match: d.match === "close" ? "close" : "exact", matchLabel: opt(t(d.matchLabel, 30)),
      source, verifiedOn: /^\d{4}-\d{2}-\d{2}$/.test(t(d.verifiedOn, 10)) ? t(d.verifiedOn, 10) : new Date().toISOString().slice(0, 10),
      timeZone: zone,
      // No photo is taken from anywhere: an illustration until a permitted photo is supplied.
      photo: { kind: "illustration", palette: ["#3b4a5a", "#9fb3c8"] },
      actions,
    },
  };
}

export const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

/** "11:00-21:00" or "11:00-14:30, 17:00-22:00". Blank means closed that day. */
export function parseHoursLine(line: unknown, day: string): [string, string][] {
  const s = t(line, 60);
  if (!s) return [];
  return s.split(",").map((part) => {
    const m = /^\s*([01]?\d|2[0-3]):([0-5]\d)\s*[-–]\s*([01]?\d|2[0-4]):([0-5]\d)\s*$/.exec(part);
    if (!m) throw new InputError(`${day}: write hours like 11:00-21:00.`);
    const open = `${m[1]!.padStart(2, "0")}:${m[2]}`, close = `${m[3]!.padStart(2, "0")}:${m[4]}`;
    if (close <= open || close > "24:00") throw new InputError(`${day}: closing has to be after opening on the same day. For a place open past midnight, end the day at 24:00 and start the next at 00:00.`);
    return [open, close] as [string, string];
  });
}
export const hoursLine = (ranges: [string, string][] | undefined) => (ranges ?? []).map(([a, b]) => `${a}-${b}`).join(", ");

/**
 * A reviewer's correction to the facts of one entry: hours, pickup, whether
 * the item is still offered, and when and where that was checked. The name,
 * the item and the links are not editable here: a different item is a
 * different entry. A photo is set separately, with its permission record (cleanIndexPhoto).
 */
export function cleanIndexEdit(input: unknown, current: Result, today = new Date().toISOString().slice(0, 10)): Result {
  const d = (input ?? {}) as Record<string, unknown>;
  const date = (v: unknown, what: string) => {
    const s = t(v, 10);
    if (!s) return undefined;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s))) throw new InputError(`${what}: write the date as YYYY-MM-DD.`);
    if (s > today) throw new InputError(`${what} cannot be in the future.`);
    return s;
  };
  const source = t(d.source, 80), verifiedOn = date(d.verifiedOn, "Checked on");
  if (!source || !verifiedOn) throw new InputError("Say where this was checked and on what date.");
  const zone = t(d.timeZone, 40) || current.timeZone;
  try { new Intl.DateTimeFormat("en-US", { timeZone: zone }); } catch { throw new InputError("Unknown time zone."); }
  const out: Result = { ...current, source, verifiedOn, timeZone: zone, item: { ...current.item, detail: opt(t(d.detail, 240)), price: opt(t(d.price, 20)) } };
  // Hours not verified means no hours at all: the page then says so and never shows open or closed.
  if (d.hoursVerified === true) {
    const lines = Array.isArray(d.hours) ? d.hours : [];
    const hours: NonNullable<Result["hours"]> = {};
    DAY_NAMES.forEach((name, i) => { const r = parseHoursLine(lines[i], name); if (r.length) hours[i as 0] = r; });
    out.hours = hours;
  } else delete out.hours;
  if (d.pickup === true) out.pickup = true; else delete out.pickup;
  const removed = date(d.itemRemovedOn, "No longer offered since");
  if (removed) { out.itemRemovedOn = removed; out.removedNote = opt(t(d.removedNote, 120)); } else { delete out.itemRemovedOn; delete out.removedNote; }
  return out;
}

/**
 * A reviewer attaches a permitted photo to an entry, or takes it off. A photo is accepted only from our own
 * storage (it was uploaded through the review screen), and only with who supplied it, a credit, a
 * description, and why it may be used. Without all of that the entry keeps its illustration.
 */
export function cleanIndexPhoto(input: unknown, current: Result, storagePrefix: string, reviewerId: string, today = new Date().toISOString().slice(0, 10)): Result {
  const d = (input ?? {}) as Record<string, unknown>;
  const { photoPermission: _old, ...rest } = current;
  if (d.remove === true) return { ...rest, photo: { kind: "illustration", palette: current.photo.palette } };
  const url = t(d.url, 400);
  if (!url.startsWith(`${storagePrefix}index/`) || !/^[0-9a-f-]{36}\.(jpg|png|webp)$/.test(url.slice(`${storagePrefix}index/`.length))) throw new InputError("Upload the photo here first. A photo from another site cannot be used.");
  if (d.kind !== "merchant" && d.kind !== "licensed") throw new InputError("Say whether the business supplied the photo or it is licensed.");
  const credit = t(d.credit, 60), alt = t(d.alt, 120), basis = t(d.basis, 240);
  if (!credit) throw new InputError("Credit the photo: whose it is.");
  if (!alt) throw new InputError("Describe the photo in a few words, for people who cannot see it.");
  if (basis.length < 10) throw new InputError("Record why this photo may be used: who gave permission and how, or the licence.");
  return { ...rest, photo: { kind: d.kind, credit, alt, url, palette: current.photo.palette }, photoPermission: { basis, recordedOn: today, recordedBy: reviewerId } };
}
