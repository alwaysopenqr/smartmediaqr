import { MARKETS } from "./markets";
import { dayLabel } from "./status";
import type { ActionKey, ActionType, Result } from "./types";
import type { MomentView, RankedResult } from "./view";

// The scan page for a moment. One HTML string, no scripts, no external
// requests: the first useful screen is the whole response.

const ESC: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ESC[c]!);

export interface RenderContext {
  /** Path of this entry, e.g. "/Ab3dE9". */
  path: string;
  /** Extra query to carry on every internal link (simulation on staging). Already encoded, no leading "?" or "&". */
  carry?: string;
}

const ACTION_LABEL: Record<ActionKey, string> = { order: "Order pickup", directions: "Get directions", menu: "See the menu", book: "Book", call: "Call", site: "Visit website", buy: "See where to buy", manual: "Open the manual" };
const labelFor = (r: Result, k: ActionKey) => r.actionLabels?.[k]?.slice(0, 40) || ACTION_LABEL[k];
const isPlace = (r: Result) => (r.type ?? "place") === "place";

const stamp = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, "0")}`;
const q = (ctx: RenderContext, params: Record<string, string>) => {
  const own = Object.entries(params).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");
  return [own, ctx.carry].filter(Boolean).join("&");
};
const cityHref = (ctx: RenderContext, id: string) => `${ctx.path}?${q(ctx, { city: id })}`;
const actionHref = (ctx: RenderContext, r: Result, t: ActionKey) => `/a${ctx.path}?${q(ctx, { r: r.id, t })}`;

function statusLine(r: RankedResult): { text: string; tone: "good" | "wait" | "plain" } {
  if (!isPlace(r.result)) return { text: "", tone: "plain" };
  if (r.open.state === "open") return { text: `Open now · until ${r.open.closesAt}`, tone: "good" };
  if (r.open.state === "closed") return { text: r.open.opens ? `Closed · opens ${r.open.opens}` : "Closed right now", tone: "wait" };
  return { text: "Hours not verified", tone: "plain" };
}

/** One primary step: the most useful thing that works right now. */
function primaryAction(r: RankedResult, action: ActionType): ActionKey | null {
  const a = r.result.actions;
  // What the chapter is for leads: a booking chapter books, a shopping chapter buys.
  if (action === "book" && a.book) return "book";
  if (action === "shop" && a.buy) return "buy";
  if (!isPlace(r.result)) return (["book", "buy", "site", "manual", "order", "menu", "directions", "call"] as ActionKey[]).find((k) => a[k]) ?? null;
  const order: ActionKey[] = r.open.state === "open"
    ? (r.result.pickup ? ["order", "directions", "book", "menu", "site", "call"] : ["directions", "book", "menu", "order", "site", "call"])
    : ["menu", "book", "site", "directions", "call", "buy", "manual"];
  return order.find((k) => a[k]) ?? null;
}

function hero(r: Result): string {
  const hex = (c: string, d: string) => (/^#[0-9a-f]{3,8}$/i.test(c) ? c : d);
  const [a, b] = [hex(r.photo.palette[0], "#8a3d12"), hex(r.photo.palette[1], "#e0a458")];
  const note = r.photo.kind === "illustration" ? (isPlace(r) ? "Illustration, not a photo of this place" : "Illustration, not a photo") : r.photo.credit ? `Photo: ${esc(r.photo.credit)}` : "";
  // A permitted photo fills the same frame the illustration would, so the layout does not move.
  if (r.photo.kind !== "illustration" && r.photo.url && /^https:\/\//.test(r.photo.url)) return `<figure class="hero" style="background:linear-gradient(135deg,${esc(a)},${esc(b)})">
<img src="${esc(r.photo.url)}" alt="${esc(r.photo.alt ?? "")}" decoding="async" fetchpriority="high">
${note ? `<figcaption>${note}</figcaption>` : ""}</figure>`;
  return `<figure class="hero" style="background:linear-gradient(135deg,${esc(a)},${esc(b)})">
<svg viewBox="0 0 400 300" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><g fill="none" stroke="#fff" stroke-opacity=".28" stroke-width="2"><circle cx="300" cy="230" r="60"/><circle cx="300" cy="230" r="110"/><circle cx="300" cy="230" r="165"/><circle cx="300" cy="230" r="225"/></g><circle cx="300" cy="230" r="26" fill="#fff" fill-opacity=".9"/></svg>
${note ? `<figcaption>${note}</figcaption>` : ""}</figure>`;
}

function dealNote(v: MomentView): string {
  const d = v.deal;
  if (!d) return "";
  const tz = v.best?.result.timeZone;
  const text = esc(d.text);
  switch (d.state) {
    case "active": return `<p class="note good"><b>Deal from the video:</b> ${text}${d.endsAt ? ` Ends ${esc(dayLabel(d.endsAt, tz))}.` : ""}</p>`;
    case "not_started": return `<p class="note"><b>Deal from the video:</b> ${text} It starts ${esc(dayLabel(d.startsAt ?? "", tz))}.</p>`;
    case "paused": return `<p class="note"><b>The deal in the video is paused.</b> ${text} What is offered now is below.</p>`;
    case "sold_out": return `<p class="note"><b>The deal in the video sold out.</b> ${text} What is offered now is below.</p>`;
    case "ended": return `<p class="note"><b>The deal in the video ended${d.endsAt ? ` ${esc(dayLabel(d.endsAt, tz))}` : ""}.</b> ${text} What is offered now is below.</p>`;
    default: return `<p class="note"><b>Deal from the video:</b> ${text} We could not confirm it is still running, so check with the place.</p>`;
  }
}

function moreCard(ctx: RenderContext, r: RankedResult, action: ActionType): string {
  const s = statusLine(r);
  const key = primaryAction(r, action);
  return `<li class="card"><div><b>${esc(r.result.name)}</b>${r.result.branch ? ` <span class="dim">${esc(r.result.branch)}</span>` : ""}
<p>${esc(r.result.item.name)}${r.result.item.price ? ` · ${esc(r.result.item.price)}` : ""}${r.result.match === "close" ? ` <span class="tag alt">${esc(r.result.matchLabel ?? "Close match")}</span>` : ""}</p>
${s.text ? `<p class="st ${s.tone}">${esc(s.text)}</p>` : ""}</div>
${key ? `<a class="mini" href="${esc(actionHref(ctx, r.result, key))}" rel="nofollow">${esc(labelFor(r.result, key))}</a>` : ""}</li>`;
}

/** Paid placements: their own section, labelled on the section and on every card, below every organic result. */
function sponsored(v: MomentView, ctx: RenderContext): string {
  if (!v.sponsored.length) return "";
  const cards = v.sponsored.map((r) => {
    const s = statusLine(r), key = primaryAction(r, v.moment.action);
    return `<li class="card"><div><span class="tag ad">Sponsored</span><b>${esc(r.result.name)}</b>${r.result.branch ? ` <span class="dim">${esc(r.result.branch)}</span>` : ""}
<p>${esc(r.result.item.name)}${r.result.item.price ? ` · ${esc(r.result.item.price)}` : ""}</p>
${s.text ? `<p class="st ${s.tone}">${esc(s.text)}</p>` : ""}</div>
${key ? `<a class="mini" href="${esc(actionHref(ctx, r.result, key))}" rel="nofollow sponsored">${esc(labelFor(r.result, key))}</a>` : ""}</li>`;
  }).join("");
  return `<section class="block" id="sponsored" aria-label="Sponsored"><h2>Sponsored</h2><p class="fine">Paid placement. ${v.sponsored.length === 1 ? "It is" : "These are"} not part of the results above and did not change their order. ${esc(v.moment.sponsored?.disclosure ?? "")}</p><ul class="list">${cards}</ul></section>`;
}

function original(v: MomentView): string {
  const o = v.moment.originalReference;
  if (!o) return "";
  const body = `<b>${esc(o.name)}</b>${o.where ? ` <span class="dim">${esc(o.where)}</span>` : ""}${o.closedOn ? `<p class="st wait">This place has closed (checked ${esc(dayLabel(o.closedOn))}).</p>` : ""}${o.note ? `<p>${esc(o.note)}</p>` : ""}`;
  return `<section class="block" id="original"><h2>${v.moment.local || o.closedOn ? "The place in the video" : "From the video"}</h2><div class="card col">${body}${o.url && !o.closedOn ? `<a class="mini" href="${esc(o.url)}" rel="noopener nofollow">See it</a>` : ""}</div></section>`;
}

function cityPicker(v: MomentView, ctx: RenderContext, heading: string): string {
  if (!v.moment.local) return "";
  const items = MARKETS.filter((m) => m.id in v.moment.markets).map((m) =>
    `<li><a href="${esc(cityHref(ctx, m.id))}"${v.market?.id === m.id ? ' aria-current="true"' : ""}>${esc(m.name)}, ${esc(m.region)}</a></li>`).join("");
  return `<section class="block" id="cities"><h2>${esc(heading)}</h2><ul class="cities">${items}</ul><p class="fine">We pick a city from your network's approximate area. Your exact location is never requested, and nothing about it is stored.</p></section>`;
}

const ACTION_VERB: Record<ActionType, string> = { find_nearby: "Find it near you", visit_featured: "Visit the featured place", shop: "Shop this", book: "Book this", learn: "Learn more", save: "Save this" };

export function renderMoment(v: MomentView, ctx: RenderContext): string {
  const m = v.moment;
  const where = v.market
    ? `<p class="where">Near ${esc(v.market.name)} · <a href="#cities">Change</a></p>`
    : m.local ? `<p class="where"><a href="#cities">Choose your city</a></p>` : "";
  const context = `<p class="ctx">From “${esc(m.campaign.title)}” · ${stamp(m.timeRange.startSec)}</p>`;
  const evergreen = m.evergreen ? `<a class="cta" href="${esc(m.evergreen.url)}" rel="noopener nofollow">${esc(m.evergreen.label)}</a>` : "";
  let main = "", cta = "";

  if (v.kind === "results" && v.best) {
    const r = v.best, s = statusLine(r), key = primaryAction(r, v.moment.action);
    const removed = v.removed.map((x) => `<p class="note">${esc(x.name)} ${x.removedNote ? esc(x.removedNote) : `no longer lists ${esc(m.subject.canonical.toLowerCase())}`}${x.itemRemovedOn ? ` (checked ${esc(dayLabel(x.itemRemovedOn))})` : ""}, so it is not shown as a match.</p>`).join("");
    main = `${hero(r.result)}
<div class="pad"><h1>${esc(r.result.name)}</h1>${r.result.branch ? `<p class="dim">${esc(r.result.branch)}</p>` : ""}
${s.text ? `<p class="st ${s.tone}">${esc(s.text)}${r.result.pickup && r.open.state === "open" ? " · Pickup available" : ""}</p>` : ""}
<div class="item"><span class="tag${r.result.match === "exact" ? "" : " alt"}">${r.result.match === "exact" ? "Exact match" : esc(r.result.matchLabel ?? "Close match")}</span><b>${esc(r.result.item.name)}</b>${r.result.item.detail ? `<p>${esc(r.result.item.detail)}</p>` : ""}${r.result.item.price ? `<p class="price">${esc(r.result.item.price)}</p>` : ""}</div>
<p class="fine">${r.stale ? "Last checked" : "Checked"} ${esc(dayLabel(r.result.verifiedOn))} · ${esc(r.result.source)}</p>
${v.more.length ? `<p><a class="more" href="#more">${m.local ? "More nearby matches" : "More options"} (${v.more.length})</a></p>` : ""}
${dealNote(v)}</div>
${v.more.length ? `<section class="block" id="more"><h2>${v.market ? `More near ${esc(v.market.name)}` : "More options"}</h2><ul class="list">${v.more.map((x) => moreCard(ctx, x, v.moment.action)).join("")}</ul></section>` : ""}
${removed ? `<div class="pad">${removed}</div>` : ""}`;
    cta = key ? `<a class="cta" href="${esc(actionHref(ctx, r.result, key))}" rel="nofollow">${esc(labelFor(r.result, key))}${isPlace(r.result) && r.open.state === "closed" && r.open.opens ? `<small>Opens ${esc(r.open.opens)}</small>` : ""}</a>` : evergreen;
  } else if (v.kind === "no_match") {
    const wider = v.marketsWithMatches.filter((x) => x.id !== v.market?.id);
    main = `<div class="pad top"><h1>No verified match for ${esc(m.subject.canonical)}${v.market ? ` near ${esc(v.market.name)}` : ""} yet</h1>
<p>We only show ${m.local ? "places where this exact item has been checked. We have not confirmed one here" : "what has been checked against its source. Nothing is confirmed for this chapter"}, and we will not guess.</p>
${v.removed.map((x) => `<p class="note">${esc(x.name)} used to offer it and no longer does.</p>`).join("")}
${wider.length ? `<h2>Try a wider area</h2><ul class="cities">${wider.map((x) => `<li><a href="${esc(cityHref(ctx, x.id))}">${esc(x.name)}, ${esc(x.region)}</a></li>`).join("")}</ul>` : ""}</div>`;
    cta = evergreen;
  } else if (v.kind === "pick_city") {
    main = `<div class="pad top"><h1>${esc(m.label)}</h1><p>${esc(ACTION_VERB[m.action])}: ${esc(m.subject.canonical.toLowerCase())}${m.subject.aliases[0] ? ` (${esc(m.subject.aliases[0])})` : ""}. Pick the city you are in.</p></div>`;
    cta = evergreen;
  } else {
    main = `<div class="pad top"><h1>${esc(m.label)}</h1><p>This chapter is not being updated right now. Here is the best next step from the video.</p></div>`;
    cta = evergreen;
  }

  const picker = v.kind === "inactive" ? "" : cityPicker(v, ctx, v.kind === "pick_city" ? "Choose your city" : "Change city");
  const pickerFirst = v.kind === "pick_city";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><meta name="referrer" content="no-referrer"><title>${esc(m.label)}</title><style>${CSS}</style></head><body>
<header>${where}${context}</header><main>${main}${pickerFirst ? picker : ""}${sponsored(v, ctx)}${original(v)}${pickerFirst ? "" : picker}
${m.synthetic ? `<p class="fine pad">Demo data: the businesses, listings, prices and hours here are invented samples.</p>` : ""}</main>
${cta ? `<div class="bar">${cta}</div>` : ""}</body></html>`;
}

/** Shown when a demo fixture's action is tapped: there is no real business to send anyone to. */
export function renderDemoAction(what: string, name: string, back: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Demo step</title><style>${CSS}</style></head><body><main><div class="pad top"><h1>Demo step</h1><p>On a real page this would open <b>${esc(what)}</b> for ${esc(name)}. This business is an invented sample, so there is nowhere to send you.</p><p><a class="more" href="${esc(back)}">Back to the result</a></p></div></main></body></html>`;
}

const CSS = `*{box-sizing:border-box}html{-webkit-text-size-adjust:100%;scroll-padding-bottom:120px}body{margin:0;background:#faf6ef;color:#1d1a16;font:16px/1.5 ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;padding-bottom:104px}
header{padding:4px 20px 10px;max-width:560px;margin:0 auto}main{max-width:560px;margin:0 auto}
.where{margin:0;font-size:15px;font-weight:600}.where a{display:inline-flex;align-items:center;min-height:44px;padding:0 6px;margin:0 -6px}.where a,.more{color:#8a3d12;text-underline-offset:3px}.ctx{margin:2px 0 0;font-size:13px;color:#5d564c}.ctx:first-child{margin-top:10px}
.hero{margin:0 12px;border-radius:20px;overflow:hidden;position:relative;aspect-ratio:16/9;max-height:30vh;width:calc(100% - 24px)}.hero svg{position:absolute;inset:0;width:100%;height:100%}.hero img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block}
.hero figcaption{position:absolute;left:10px;bottom:10px;background:rgba(20,16,12,.72);color:#fff;font-size:12px;padding:3px 8px;border-radius:999px}
.pad{padding:0 20px}.top{padding-top:8px}h1{font:600 30px/1.12 ui-serif,Georgia,"Times New Roman",serif;margin:18px 0 4px;letter-spacing:-.01em;overflow-wrap:anywhere}
h2{font:600 19px/1.2 ui-serif,Georgia,serif;margin:0 0 10px}p{margin:8px 0}.dim{color:#5d564c}.fine{font-size:12.5px;color:#5d564c}
.st{font-weight:600;margin:8px 0 14px}.st.good{color:#17603a}.st.wait{color:#8a3d12}.st.plain{color:#5d564c}
.item,.card{background:#fff;border:1px solid #e6ded0;border-radius:16px;padding:14px 16px}.item b{display:block;font-size:18px;margin-top:6px}.item p{margin:4px 0 0;color:#3b352d}.price{font-weight:600}
.tag{display:inline-block;font-size:11.5px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#17603a;background:#e4f2e9;border-radius:999px;padding:2px 9px}.tag.alt{color:#7a4b00;background:#fdecc8}.tag.ad{color:#3b352d;background:#ece6da;margin-bottom:4px}.card .tag.ad+b{display:block}
.note{background:#fff4e2;border:1px solid #efd9b4;border-radius:14px;padding:11px 14px;font-size:14.5px}.note.good{background:#e4f2e9;border-color:#c2dfcd}
.block{padding:26px 20px 0;scroll-margin-top:8px}.list,.cities{list-style:none;margin:0;padding:0;display:grid;gap:10px}
.card{display:flex;align-items:center;justify-content:space-between;gap:12px}.card.col{display:block}.card p{margin:2px 0 0;font-size:14.5px}.card .st{margin:2px 0 0;font-size:14px}
.mini{flex:none;display:inline-flex;align-items:center;min-height:44px;padding:0 14px;border-radius:12px;border:1.5px solid #1d1a16;color:#1d1a16;font-weight:600;font-size:14.5px;text-decoration:none}.card.col .mini{margin-top:10px}
.cities{grid-template-columns:1fr 1fr}.cities a{display:flex;align-items:center;min-height:48px;padding:0 14px;border-radius:12px;border:1px solid #d8cdb9;background:#fff;color:#1d1a16;font-weight:600;text-decoration:none}.cities a[aria-current]{border:2px solid #1d1a16}
.more{font-weight:600;display:inline-flex;min-height:44px;align-items:center}.pad>p:has(.more){margin:0}
.bar{position:fixed;left:0;right:0;bottom:0;padding:12px 16px calc(12px + env(safe-area-inset-bottom));background:linear-gradient(#faf6ef00,#faf6ef 28%)}
.cta{display:flex;flex-direction:column;align-items:center;justify-content:center;min-height:56px;max-width:528px;margin:0 auto;border-radius:16px;background:#1d1a16;color:#fff;font-weight:700;font-size:17px;text-decoration:none}.cta small{font-weight:500;font-size:12.5px;opacity:.85}
a:focus-visible{outline:3px solid #8a3d12;outline-offset:2px}@media (prefers-reduced-motion:no-preference){html{scroll-behavior:smooth}}`;
