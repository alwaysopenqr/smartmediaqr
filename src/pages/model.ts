// Landing pages a code can open. One typed model per page; the HTML a phone
// gets is always rendered from it by render.ts, in the editor preview and at
// publish alike, so what the advertiser sees is what a scan opens.
import { InputError, parseExternalUrl } from "../lib/domain";

export const PAGE_TYPES = ["offer", "call"] as const;
export type PageType = (typeof PAGE_TYPES)[number];
export const PAGE_TYPE_LABEL: Record<PageType, string> = { offer: "Offer or coupon", call: "Call now" };

export interface PageModel {
  type: PageType;
  /** The advertiser's name as customers know it. */
  business: string;
  headline: string;
  body?: string;
  /** The advertiser's own photo, by address. Shown large; never an AI image. */
  photoUrl?: string;
  photoAlt?: string;
  /** Brand colour for buttons and accents, #rrggbb. */
  accent: string;
  /** Offer: the code shown at the counter, the small print, and when it ends (ISO). */
  code?: string;
  terms?: string;
  ends?: string;
  /** Call: the number as dialled, and when someone answers. */
  phone?: string;
  hours?: string;
  /** An optional second step: the advertiser's site or booking page. */
  linkLabel?: string;
  linkUrl?: string;
}

export const PAGE = { business: 60, headline: 80, body: 400, code: 24, terms: 300, hours: 80, linkLabel: 30, alt: 140 } as const;
export const DEFAULT_ACCENT = "#c2410c";

const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const lines = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\r/g, "").replace(/[^\S\n]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, max) : "");

/** A phone number as a tel: target: digits with an optional leading +. */
export function dialable(input: string): string | null {
  const d = input.replace(/[^\d+]/g, "").replace(/(?!^)\+/g, "");
  return /^\+?\d{7,15}$/.test(d) ? d : null;
}

function luminance(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
}
/** Contrast of a colour against white, 1 to 21. */
export const contrastOnWhite = (hex: string) => 1.05 / (luminance(hex) + 0.05);
/** The text colour that reads on a button of this colour. */
export const inkOn = (hex: string) => (contrastOnWhite(hex) >= 3 ? "#ffffff" : "#111111");

/**
 * Reads what the editor sent. Only what would break the page is refused (no
 * business name, no headline, an unsafe address, a number that cannot be
 * dialled on a call page). Everything else publishes and comes back as a
 * warning: publish first, fix later.
 */
export function parsePage(input: unknown): { page: PageModel; warnings: string[] } {
  const d = (input ?? {}) as Record<string, unknown>;
  const type = PAGE_TYPES.find((t) => t === d.type);
  if (!type) throw new InputError("Choose what the page is for.");
  const business = text(d.business, PAGE.business), headline = text(d.headline, PAGE.headline);
  if (!business) throw new InputError("Add the business name.");
  if (!headline) throw new InputError("Add a headline.");
  const warnings: string[] = [];
  const page: PageModel = { type, business, headline, accent: DEFAULT_ACCENT };

  const accent = text(d.accent, 7).toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(accent)) page.accent = accent;
  if (contrastOnWhite(page.accent) < 3) warnings.push("The brand colour is light, so buttons use dark text on it. A deeper colour stands out more.");

  const body = lines(d.body, PAGE.body); if (body) page.body = body;
  const photo = text(d.photoUrl, 2000);
  if (photo) {
    page.photoUrl = parseExternalUrl(photo);
    const alt = text(d.photoAlt, PAGE.alt); if (alt) page.photoAlt = alt;
    else warnings.push("Describe the photo in a few words, for people who cannot see it.");
  } else warnings.push("No photo yet. A real photo of what customers come for sells the page.");

  if (type === "offer") {
    const code = text(d.code, PAGE.code).toUpperCase(); if (code) page.code = code;
    const terms = lines(d.terms, PAGE.terms); if (terms) page.terms = terms;
    const ends = text(d.ends, 40);
    if (ends) {
      const t = Date.parse(ends);
      if (Number.isNaN(t)) throw new InputError("That end date could not be read.");
      page.ends = new Date(t).toISOString();
    } else warnings.push("The offer has no end date. Add one and the code switches to your evergreen destination by itself when it ends.");
    if (!code) warnings.push("No code to show at the counter. Staff will have to take the customer's word for it.");
  }
  if (type === "call") {
    const phone = dialable(text(d.phone, 30));
    if (!phone) throw new InputError("Add a phone number people can call, with the area code.");
    page.phone = phone;
    const hours = text(d.hours, PAGE.hours); if (hours) page.hours = hours;
    else warnings.push("Say when someone answers, so nobody calls a closed line.");
  }

  const linkUrl = text(d.linkUrl, 2000), linkLabel = text(d.linkLabel, PAGE.linkLabel);
  if (linkUrl) { page.linkUrl = parseExternalUrl(linkUrl); page.linkLabel = linkLabel || "Visit our site"; }
  if (headline.length > 48) warnings.push("The headline is long. Under 48 characters reads at a glance.");
  return { page, warnings };
}
