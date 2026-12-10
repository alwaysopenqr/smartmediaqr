// One PageModel in, one self-contained HTML document out. Pure and
// deterministic: the editor preview and the published page are the same
// string. No external scripts, fonts or styles; the only request a phone
// makes after the document is the advertiser's own photo.
import { inkOn, type PageModel } from "./model";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const para = (s: string) => esc(s).split(/\n{2,}/).map((p) => `<p>${p.replace(/\n/g, "<br>")}</p>`).join("");

/** (949) 555-0100 for a US number; otherwise the digits as given. */
export function displayPhone(dial: string): string {
  const us = /^(?:\+?1)?(\d{3})(\d{3})(\d{4})$/.exec(dial);
  return us ? `(${us[1]}) ${us[2]}-${us[3]}` : dial;
}
/** "Sat, Dec 20" in UTC, for phones with scripts off; the page then shows the visitor's own date. */
const dayUtc = (iso: string) => new Date(iso).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });

// Shared by every look: reset, the share button, reduced motion.
const BASE = `*,*:before,*:after{box-sizing:border-box}html{-webkit-text-size-adjust:100%}body{margin:0;min-height:100vh;min-height:100dvh;line-height:1.5;-webkit-font-smoothing:antialiased}
img{display:block;width:100%;height:100%;object-fit:cover}h1,p{margin:0}a{color:inherit}
.wrap{max-width:480px;margin:0 auto}.btn{display:flex;align-items:center;justify-content:center;gap:.5em;min-height:56px;padding:0 20px;border:0;border-radius:16px;font:inherit;font-weight:700;font-size:18px;text-decoration:none;cursor:pointer;background:var(--a);color:var(--on)}
.btn:active{transform:scale(.985)}.quiet{background:none;color:inherit;border:1.5px solid currentColor;opacity:.85;font-weight:600;font-size:16px;min-height:50px}
:focus-visible{outline:3px solid var(--a);outline-offset:3px}.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
@media (prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}.btn:active{transform:none}}`;

// Share sheet where the phone has one, else copy the link. Dates become the visitor's own.
const SCRIPT = `<script>(function(){var b=document.getElementById("share");if(b)b.addEventListener("click",function(){var u=location.href.split("?")[0];if(navigator.share){navigator.share({title:document.title,url:u}).catch(function(){})}else if(navigator.clipboard){navigator.clipboard.writeText(u).then(function(){b.textContent="Link copied"})}});
[].forEach.call(document.querySelectorAll("time[datetime]"),function(t){var d=new Date(t.getAttribute("datetime"));if(!isNaN(d))t.textContent=d.toLocaleDateString(undefined,{weekday:"short",month:"short",day:"numeric"})})})();</script>`;

const share = `<button id="share" class="btn quiet" type="button">Save or share this</button>`;
const link = (p: PageModel) => (p.linkUrl ? `<a class="btn quiet" href="${esc(p.linkUrl)}" rel="noopener">${esc(p.linkLabel ?? "Visit our site")}</a>` : "");
const photo = (p: PageModel) => (p.photoUrl ? `<img src="${esc(p.photoUrl)}" alt="${esc(p.photoAlt ?? "")}" fetchpriority="high" decoding="async">` : "");

/** Offer or coupon: warm paper, a serif headline, and a ticket with the code to show at the counter. */
function offer(p: PageModel): { css: string; body: string } {
  const css = `body{background:#f4eee2;color:#1d1a16;font-family:ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
.hero{position:relative;aspect-ratio:4/5;max-height:62vh;width:100%;background:linear-gradient(160deg,var(--a),#1d1a16);border-radius:0 0 28px 28px;overflow:hidden}
.hero:after{content:"";position:absolute;inset:0;background:linear-gradient(180deg,rgba(0,0,0,.42) 0,rgba(0,0,0,0) 30%)}
.who{position:absolute;z-index:1;top:18px;left:20px;right:20px;color:#fff;font-size:13px;font-weight:700;letter-spacing:.16em;text-transform:uppercase;text-shadow:0 1px 8px rgba(0,0,0,.45)}
.nophoto .who{position:static;color:#1d1a16;text-shadow:none;padding:28px 20px 0}
main{padding:26px 20px 36px}h1{font-family:"Iowan Old Style","Palatino Linotype",Palatino,Georgia,serif;font-weight:700;font-size:clamp(34px,10vw,46px);line-height:1.04;letter-spacing:-.015em;text-wrap:balance}
.body{margin-top:14px;font-size:17px;color:#4a443b}.body p+p{margin-top:.8em}
.ticket{position:relative;margin-top:26px;padding:22px 20px 20px;background:#fffdf8;border-radius:18px;text-align:center;box-shadow:0 1px 0 rgba(29,26,22,.08),0 14px 30px -18px rgba(29,26,22,.45);
-webkit-mask:radial-gradient(circle 11px at 0 64%,#0000 98%,#000) left/51% 100% no-repeat,radial-gradient(circle 11px at 100% 64%,#0000 98%,#000) right/51% 100% no-repeat;mask:radial-gradient(circle 11px at 0 64%,#0000 98%,#000) left/51% 100% no-repeat,radial-gradient(circle 11px at 100% 64%,#0000 98%,#000) right/51% 100% no-repeat}
.ticket small{display:block;font-size:12px;font-weight:700;letter-spacing:.16em;text-transform:uppercase;color:var(--a)}
.code{margin-top:8px;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-weight:700;font-size:clamp(30px,10.5vw,44px);letter-spacing:.12em;line-height:1.1;overflow-wrap:anywhere}
.rule{margin:18px -20px 14px;border:0;border-top:2px dashed #d9d0bf}.good{font-size:15px;color:#4a443b}.good b{color:#1d1a16}
.terms{margin-top:14px;font-size:13px;line-height:1.45;color:#6b6457}.acts{display:grid;gap:10px;margin-top:22px}`;
  const ticket = p.code || p.ends || p.terms ? `<section class="ticket" aria-label="Your offer">
${p.code ? `<small>Show this at the counter</small><p class="code">${esc(p.code)}</p>` : `<small>Mention this offer when you order</small>`}
${p.ends ? `<hr class="rule"><p class="good">Good through <b><time datetime="${esc(p.ends)}">${dayUtc(p.ends)}</time></b></p>` : ""}
</section>` : "";
  const body = `<div class="wrap${p.photoUrl ? "" : " nophoto"}">
${p.photoUrl ? `<div class="hero"><p class="who">${esc(p.business)}</p>${photo(p)}</div>` : `<p class="who">${esc(p.business)}</p>`}
<main><h1>${esc(p.headline)}</h1>${p.body ? `<div class="body">${para(p.body)}</div>` : ""}
${ticket}${p.terms ? `<div class="terms">${para(p.terms)}</div>` : ""}
<div class="acts">${link(p)}${share}</div></main></div>`;
  return { css, body };
}

/** Call now: dark, direct, one large number and a call button that stays under the thumb. */
function call(p: PageModel): { css: string; body: string } {
  const dial = p.phone ?? "";
  const css = `body{background:#0e1116;color:#f3f4f6;font-family:ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;padding-bottom:calc(96px + env(safe-area-inset-bottom))}
.hero{position:relative;aspect-ratio:16/11;max-height:46vh;width:100%;background:linear-gradient(135deg,#1b2029,#0e1116);overflow:hidden}
.hero:after{content:"";position:absolute;inset:0;background:linear-gradient(0deg,#0e1116 0,rgba(14,17,22,0) 45%)}
.bar{height:5px;background:var(--a)}main{padding:22px 20px 28px}
.who{font-size:13px;font-weight:700;letter-spacing:.16em;text-transform:uppercase;color:#aeb4bf}
h1{margin-top:10px;font-weight:800;font-size:clamp(32px,9.4vw,44px);line-height:1.05;letter-spacing:-.02em;text-wrap:balance}
.body{margin-top:14px;font-size:17px;color:#c9ced6}.body p+p{margin-top:.8em}
.num{display:block;margin-top:24px;font-weight:800;font-size:clamp(34px,10.5vw,48px);letter-spacing:-.01em;line-height:1.1;text-decoration:none;font-variant-numeric:tabular-nums}
.hours{margin-top:8px;display:flex;align-items:center;gap:8px;font-size:15px;color:#aeb4bf}.hours:before{content:"";flex:none;width:8px;height:8px;border-radius:50%;background:var(--a)}
.acts{display:grid;gap:10px;margin-top:26px}.quiet{color:#f3f4f6}
.dock{position:fixed;left:0;right:0;bottom:0;padding:12px 16px calc(12px + env(safe-area-inset-bottom));background:linear-gradient(0deg,#0e1116 62%,rgba(14,17,22,0))}
.dock .btn{max-width:448px;margin:0 auto;min-height:60px;font-size:19px;box-shadow:0 10px 30px -10px var(--a)}`;
  const body = `<div class="wrap">
${p.photoUrl ? `<div class="hero">${photo(p)}</div>` : ""}<div class="bar"></div>
<main><p class="who">${esc(p.business)}</p><h1>${esc(p.headline)}</h1>${p.body ? `<div class="body">${para(p.body)}</div>` : ""}
<a class="num" href="tel:${esc(dial)}">${esc(displayPhone(dial))}</a>${p.hours ? `<p class="hours">${esc(p.hours)}</p>` : ""}
<div class="acts">${link(p)}${share}</div></main></div>
<div class="dock"><a class="btn" href="tel:${esc(dial)}"><svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6.6 10.8a15.2 15.2 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.58 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1.02z"/></svg>Call now</a></div>`;
  return { css, body };
}

const LOOKS = { offer, call } as const;

export function renderPage(p: PageModel): string {
  const { css, body } = LOOKS[p.type](p);
  const title = `${p.headline} · ${p.business}`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="robots" content="noindex"><meta name="theme-color" content="${p.type === "call" ? "#0e1116" : "#f4eee2"}">
<title>${esc(title)}</title><meta property="og:title" content="${esc(title)}">${p.photoUrl ? `<meta property="og:image" content="${esc(p.photoUrl)}">` : ""}
<style>:root{--a:${p.accent};--on:${inkOn(p.accent)}}${BASE}${css}</style></head><body>${body}${SCRIPT}</body></html>`;
}
