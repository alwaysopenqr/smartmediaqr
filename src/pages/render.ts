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
const SCRIPT = `<script>(function(){var live=location.protocol==="https:"&&/^\\/[A-Za-z0-9]{4,16}$/.test(location.pathname);
document.addEventListener("click",function(e){var t=e.target&&e.target.closest?e.target.closest("[data-act]"):null;if(t&&live&&navigator.sendBeacon)navigator.sendBeacon(location.pathname+"/a/"+t.getAttribute("data-act"))},true);
var r=document.getElementById("redeem"),k="used:"+location.pathname;function used(at){var d=new Date(at);r.disabled=true;r.textContent="Used "+(isNaN(d)?"":d.toLocaleString(undefined,{month:"short",day:"numeric",hour:"numeric",minute:"2-digit"}));r.parentNode.className+=" isused"}
if(r){try{var u=localStorage.getItem(k);if(u)used(u)}catch(e){}r.addEventListener("click",function(){var n=new Date().toISOString();try{localStorage.setItem(k,n)}catch(e){}used(n)})}
var b=document.getElementById("share");if(b)b.addEventListener("click",function(){var u=location.href.split("?")[0];if(navigator.share){navigator.share({title:document.title,url:u}).catch(function(){})}else if(navigator.clipboard){navigator.clipboard.writeText(u).then(function(){b.textContent="Link copied"}).catch(function(){window.prompt("Copy this link",u)})}});
var os=/iPhone|iPad|iPod/.test(navigator.userAgent)?"ios":/Android/.test(navigator.userAgent)?"android":"",st=document.querySelectorAll("[data-os]");if(os&&st.length>1)[].forEach.call(st,function(x){if(x.getAttribute("data-os")!==os)x.style.display="none"});
[].forEach.call(document.querySelectorAll("time[datetime]"),function(t){var d=new Date(t.getAttribute("datetime"));if(!isNaN(d))t.textContent=d.toLocaleDateString(undefined,{weekday:"short",month:"short",day:"numeric"})})})();</script>`;

const share = `<button id="share" class="btn quiet" type="button" data-act="save">Save or share this</button>`;
const link = (p: PageModel) => (p.linkUrl ? `<a class="btn quiet" data-act="website" href="${esc(p.linkUrl)}" rel="noopener">${esc(p.linkLabel ?? "Visit our site")}</a>` : "");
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
.used{display:block;margin:14px auto 0;min-height:44px;padding:0 18px;border:1.5px solid #d9d0bf;border-radius:999px;background:none;color:#4a443b;font:inherit;font-size:14px;font-weight:650;cursor:pointer}.used[disabled]{border-color:transparent;color:#1d1a16;cursor:default}.isused .code{opacity:.35;text-decoration:line-through}
.terms{margin-top:14px;font-size:13px;line-height:1.45;color:#6b6457}.acts{display:grid;gap:10px;margin-top:22px}`;
  const ticket = p.code || p.ends || p.terms ? `<section class="ticket" aria-label="Your offer">
${p.code ? `<small>Show this at the counter</small><p class="code">${esc(p.code)}</p>` : `<small>Mention this offer when you order</small>`}
<button id="redeem" class="used" type="button" data-act="redeem">Staff: tap when used</button>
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
<a class="num" data-act="call" href="tel:${esc(dial)}">${esc(displayPhone(dial))}</a>${p.hours ? `<p class="hours">${esc(p.hours)}</p>` : ""}
<div class="acts">${link(p)}${share}</div></main></div>
<div class="dock"><a class="btn" data-act="call" href="tel:${esc(dial)}"><svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6.6 10.8a15.2 15.2 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.58 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1.02z"/></svg>Call now</a></div>`;
  return { css, body };
}

const SANS = `ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif`;
const SERIF = `"Iowan Old Style","Palatino Linotype",Palatino,Georgia,serif`;
/** What a tap on the main button is counted as. */
const ACT: Partial<Record<PageModel["type"], string>> = { book: "book", event: "tickets", shop: "buy", video: "watch" };
const main = (p: PageModel, cls = "btn") => (p.actionUrl ? `<a class="${cls}" data-act="${ACT[p.type] ?? "website"}" href="${esc(p.actionUrl)}" rel="noopener">${esc(p.actionLabel ?? "Continue")}</a>` : "");
const dock = (inner: string) => (inner ? `<div class="dock">${inner}</div>` : "");
const DOCK = (bg: string) => `.dock{position:fixed;left:0;right:0;bottom:0;padding:12px 16px calc(12px + env(safe-area-inset-bottom));background:linear-gradient(0deg,${bg} 62%,transparent)}.dock .btn{max-width:448px;margin:0 auto;min-height:60px;font-size:19px}`;

/** Book or reserve: the photo fills the first screen with the invitation set on it, details on linen below. */
function book(p: PageModel): { css: string; body: string } {
  const css = `body{background:#f6f3ec;color:#20231f;font-family:${SANS};padding-bottom:calc(96px + env(safe-area-inset-bottom))}
.hero{position:relative;min-height:min(74vh,560px);display:flex;flex-direction:column;justify-content:flex-end;padding:28px 22px;color:#fff;background:linear-gradient(165deg,var(--a),#20231f 85%);overflow:hidden}
.hero img{position:absolute;inset:0}.hero:after{content:"";position:absolute;inset:0;background:linear-gradient(0deg,rgba(15,17,14,.86) 0,rgba(15,17,14,.25) 52%,rgba(15,17,14,.38) 100%)}
.hero>*{position:relative;z-index:1}.hero img{z-index:0}.who{font-size:13px;font-weight:700;letter-spacing:.2em;text-transform:uppercase}
.who:after{content:"";display:block;width:36px;height:2px;margin-top:12px;background:#fff;opacity:.8}
h1{margin-top:14px;font-family:${SERIF};font-weight:500;font-size:clamp(36px,10.6vw,50px);line-height:1.02;letter-spacing:-.01em;text-wrap:balance}
main{padding:26px 22px 30px}.body{font-size:17px;color:#4b4f47}.body p+p{margin-top:.8em}
.facts{margin:22px 0 0;padding:0;list-style:none;border-top:1px solid #dcd6c8}.facts li{display:flex;justify-content:space-between;gap:16px;padding:14px 0;border-bottom:1px solid #dcd6c8;font-size:16px}
.facts span{color:#6d7066}.facts a,.facts b{font-weight:600;text-align:right;text-decoration:none}.acts{display:grid;gap:10px;margin-top:22px}${DOCK("#f6f3ec")}`;
  const facts = [p.hours ? `<li><span>Open</span><b>${esc(p.hours)}</b></li>` : "", p.phone ? `<li><span>Or call</span><a data-act="call" href="tel:${esc(p.phone)}">${esc(displayPhone(p.phone))}</a></li>` : ""].join("");
  const body = `<div class="wrap"><header class="hero">${photo(p)}<p class="who">${esc(p.business)}</p><h1>${esc(p.headline)}</h1></header>
<main>${p.body ? `<div class="body">${para(p.body)}</div>` : ""}${facts ? `<ul class="facts">${facts}</ul>` : ""}
<div class="acts">${link(p)}${share}</div></main></div>${dock(main(p))}`;
  return { css, body };
}

/** The event's own time and place, written out: the same words on every phone, whatever zone it is in. */
export function eventWhen(iso: string, zone: string): { month: string; day: string; line: string } {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: zone, weekday: "long", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", hour12: true }).formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  const time = `${parts.hour}${parts.minute === "00" ? "" : `:${parts.minute}`} ${parts.dayPeriod}`;
  return { month: parts.month!, day: parts.day!, line: `${parts.weekday}, ${time}` };
}

/** Event or tickets: a gig poster. The date is the loudest thing on the page. */
function event(p: PageModel): { css: string; body: string } {
  const when = p.starts ? eventWhen(p.starts, p.zone ?? "UTC") : null;
  const where = [p.venue, p.address].filter(Boolean).join(", ");
  const css = `body{background:#111;color:#f5f1e8;font-family:${SANS};padding-bottom:${p.actionUrl ? "calc(96px + env(safe-area-inset-bottom))" : "0"}}
.top{position:relative;background:var(--a);color:var(--on);padding:22px 22px 26px;overflow:hidden}
.who{font-size:13px;font-weight:800;letter-spacing:.2em;text-transform:uppercase}
.date{display:flex;align-items:flex-end;gap:14px;margin-top:18px;line-height:.82}.date b{font-size:clamp(96px,31vw,136px);font-weight:900;letter-spacing:-.05em}
.date span{padding-bottom:.5em;font-size:clamp(26px,8vw,34px);font-weight:900;text-transform:uppercase;letter-spacing:.02em}
.line{margin-top:14px;font-size:17px;font-weight:700}
.pic{aspect-ratio:16/10;max-height:40vh;width:100%;overflow:hidden;filter:grayscale(.15) contrast(1.05)}
main{padding:24px 22px 30px}h1{font-weight:900;font-size:clamp(36px,11vw,52px);line-height:.98;letter-spacing:-.02em;text-transform:uppercase;text-wrap:balance}
.body{margin-top:16px;font-size:17px;color:#cfc9bc}.body p+p{margin-top:.8em}
.where{display:block;margin-top:22px;padding:16px 0;border-top:2px solid #f5f1e8;border-bottom:2px solid #f5f1e8;text-decoration:none}
.where small{display:block;font-size:12px;font-weight:800;letter-spacing:.18em;text-transform:uppercase;color:#a8a294}.where b{display:block;margin-top:4px;font-size:18px;line-height:1.3}
.where i{display:block;margin-top:6px;font-style:normal;font-size:14px;font-weight:700;text-decoration:underline;text-underline-offset:4px}
.acts{display:grid;gap:10px;margin-top:22px}.quiet{color:#f5f1e8}${DOCK("#111")}`;
  const body = `<div class="wrap"><header class="top"><p class="who">${esc(p.business)}</p>
${when ? `<p class="date"><b>${esc(when.day)}</b><span>${esc(when.month)}</span></p><p class="line">${esc(when.line)}</p>` : ""}</header>
${p.photoUrl ? `<div class="pic">${photo(p)}</div>` : ""}
<main><h1>${esc(p.headline)}</h1>${p.body ? `<div class="body">${para(p.body)}</div>` : ""}
${where ? `<a class="where" data-act="directions" href="https://www.google.com/maps/search/?api=1&amp;query=${encodeURIComponent(where)}" rel="noopener"><small>Where</small><b>${esc(p.venue ?? p.address ?? "")}</b>${p.venue && p.address ? `<span>${esc(p.address)}</span>` : ""}<i>Get directions</i></a>` : ""}
<div class="acts">${link(p)}${share}</div></main></div>${dock(main(p))}`;
  return { css, body };
}

/** Shop a product: a clean shelf. The product on a quiet ground, its price, one way to buy. */
function shop(p: PageModel): { css: string; body: string } {
  const css = `body{background:#fff;color:#16181d;font-family:${SANS};padding-bottom:calc(96px + env(safe-area-inset-bottom))}
.who{padding:18px 20px 14px;font-size:13px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;text-align:center;color:#5b6170}
.shelf{aspect-ratio:1;max-height:58vh;margin:0 14px;border-radius:26px;background:#f1f2f4;overflow:hidden}
main{padding:22px 20px 30px}h1{font-weight:650;font-size:clamp(26px,7.6vw,34px);line-height:1.12;letter-spacing:-.015em;text-wrap:balance}
.price{display:flex;align-items:baseline;gap:10px;margin-top:10px;font-variant-numeric:tabular-nums}.price b{font-size:clamp(28px,8.4vw,36px);font-weight:800;letter-spacing:-.02em}
.price s{font-size:18px;color:#7a8090}.body{margin-top:14px;font-size:16px;color:#484d59}.body p+p{margin-top:.8em}
.acts{display:grid;gap:10px;margin-top:22px}${DOCK("#fff")}.dock .btn{border-radius:999px}`;
  const body = `<div class="wrap"><p class="who">${esc(p.business)}</p>${p.photoUrl ? `<div class="shelf">${photo(p)}</div>` : ""}
<main><h1>${esc(p.headline)}</h1>${p.price ? `<p class="price"><b>${esc(p.price)}</b>${p.wasPrice ? `<s><span class="sr">was </span>${esc(p.wasPrice)}</s>` : ""}</p>` : ""}
${p.body ? `<div class="body">${para(p.body)}</div>` : ""}<div class="acts">${link(p)}${share}</div></main></div>${dock(main(p))}`;
  return { css, body };
}

/** Watch a video: a dark screening room. The frame is the button. */
function video(p: PageModel): { css: string; body: string } {
  const css = `body{background:#050608;color:#eef0f3;font-family:${SANS}}
.who{padding:18px 20px;font-size:13px;font-weight:700;letter-spacing:.2em;text-transform:uppercase;color:#9aa1ad}
.frame{position:relative;display:block;aspect-ratio:16/9;width:100%;background:radial-gradient(120% 120% at 30% 20%,var(--a),#050608 70%);overflow:hidden}
.frame:after{content:"";position:absolute;inset:0;background:rgba(5,6,8,.28)}
.play{position:absolute;z-index:1;left:50%;top:50%;width:84px;height:84px;margin:-42px 0 0 -42px;border-radius:50%;background:rgba(255,255,255,.96);display:grid;place-items:center;box-shadow:0 12px 40px rgba(0,0,0,.5)}
.play:before{content:"";margin-left:7px;border-style:solid;border-width:16px 0 16px 27px;border-color:transparent transparent transparent #050608}
.run{position:absolute;z-index:1;right:12px;bottom:12px;padding:3px 8px;border-radius:6px;background:rgba(5,6,8,.82);font-size:13px;font-weight:700}
main{padding:22px 20px 36px}h1{font-weight:750;font-size:clamp(28px,8.2vw,38px);line-height:1.08;letter-spacing:-.02em;text-wrap:balance}
.body{margin-top:12px;font-size:17px;color:#b9bfc9}.body p+p{margin-top:.8em}.acts{display:grid;gap:10px;margin-top:24px}.quiet{color:#eef0f3}`;
  const body = `<div class="wrap"><p class="who">${esc(p.business)}</p>
<a class="frame" data-act="watch" href="${esc(p.actionUrl ?? "")}" rel="noopener" aria-label="${esc(p.actionLabel ?? "Watch now")}: ${esc(p.headline)}">${photo(p)}<span class="play"></span>${p.runtime ? `<span class="run">${esc(p.runtime)}</span>` : ""}</a>
<main><h1>${esc(p.headline)}</h1>${p.body ? `<div class="body">${para(p.body)}</div>` : ""}
<div class="acts">${main(p)}${link(p)}${share}</div></main></div>`;
  return { css, body };
}

/** Get the app: the icon, one line, and the store for the phone in hand. */
function app(p: PageModel): { css: string; body: string } {
  const css = `body{background:linear-gradient(180deg,color-mix(in srgb,var(--a) 16%,#fff) 0,#fff 58%);color:#14161b;font-family:${SANS};text-align:center}
main{padding:56px 24px 40px}.icon{width:112px;height:112px;margin:0 auto;border-radius:26px;background:linear-gradient(145deg,var(--a),color-mix(in srgb,var(--a) 55%,#000));overflow:hidden;box-shadow:0 18px 40px -16px color-mix(in srgb,var(--a) 70%,#000)}
.who{margin-top:18px;font-size:15px;font-weight:700;color:#5b6170}h1{margin-top:8px;font-weight:800;font-size:clamp(30px,8.8vw,40px);line-height:1.06;letter-spacing:-.025em;text-wrap:balance}
.body{margin:14px auto 0;max-width:32ch;font-size:17px;color:#484d59}.body p+p{margin-top:.8em}
.stores{display:grid;gap:10px;margin-top:30px}.store{background:#14161b;color:#fff;min-height:60px;border-radius:14px;flex-direction:column;gap:0;line-height:1.15}
.store small{font-size:12px;font-weight:500;opacity:.8}.store b{font-size:19px}.acts{display:grid;gap:10px;margin-top:10px}`;
  const body = `<div class="wrap"><main><div class="icon">${photo(p)}</div><p class="who">${esc(p.business)}</p><h1>${esc(p.headline)}</h1>
${p.body ? `<div class="body">${para(p.body)}</div>` : ""}<div class="stores">
${p.iosUrl ? `<a class="btn store" data-os="ios" data-act="app" href="${esc(p.iosUrl)}" rel="noopener"><small>Download on the</small><b>App Store</b></a>` : ""}
${p.androidUrl ? `<a class="btn store" data-os="android" data-act="app" href="${esc(p.androidUrl)}" rel="noopener"><small>Get it on</small><b>Google Play</b></a>` : ""}</div>
<div class="acts">${link(p)}${share}</div></main></div>`;
  return { css, body };
}

const LEAD_CSS = `body{background:color-mix(in srgb,var(--a) 9%,#f6f7f9);color:#15181e;font-family:${SANS}}
.band{height:6px;background:var(--a)}.pic{aspect-ratio:16/9;max-height:34vh;width:100%;overflow:hidden}
main{padding:26px 20px 40px}.who{font-size:13px;font-weight:700;letter-spacing:.16em;text-transform:uppercase;color:#596070}
h1{margin-top:10px;font-weight:800;font-size:clamp(30px,8.6vw,40px);line-height:1.06;letter-spacing:-.022em;text-wrap:balance}
.body{margin-top:12px;font-size:17px;color:#444a57}.body p+p{margin-top:.8em}
.card{margin-top:24px;padding:20px 18px 18px;background:#fff;border-radius:22px;box-shadow:0 1px 0 rgba(21,24,30,.06),0 18px 40px -24px rgba(21,24,30,.4)}
.card label{display:block;margin-top:14px;font-size:14px;font-weight:650;color:#2b303a}.card label:first-child{margin-top:0}.card label i{font-style:normal;font-weight:500;color:#6b7180}
.in{display:block;width:100%;margin-top:6px;min-height:54px;padding:12px 14px;border:1.5px solid #cfd4dc;border-radius:14px;background:#fff;color:inherit;font:inherit;font-size:17px;-webkit-appearance:none;appearance:none}
textarea.in{min-height:96px;resize:vertical}.in:focus{outline:0;border-color:var(--a);box-shadow:0 0 0 3px color-mix(in srgb,var(--a) 28%,transparent)}
.card .btn{width:100%;margin-top:18px}.hp{position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden}
.fine{margin-top:12px;font-size:13px;line-height:1.45;color:#6b7180;text-align:center}.acts{display:grid;gap:10px;margin-top:20px}
.done{margin-top:24px;padding:26px 20px;background:#fff;border-radius:22px;text-align:center}.done b{display:block;font-size:22px;letter-spacing:-.01em}.done p{margin-top:8px;font-size:16px;color:#444a57}
.tick{width:56px;height:56px;margin:0 auto 14px;border-radius:50%;background:var(--a);color:var(--on);display:grid;place-items:center}`;
const leadTop = (p: PageModel) => `<div class="band"></div>${p.photoUrl ? `<div class="pic">${photo(p)}</div>` : ""}<main><p class="who">${esc(p.business)}</p>`;

/** Contact form: a calm sheet of paper. Three fields, one button, and a plain line about what happens to the details. */
function lead(p: PageModel): { css: string; body: string } {
  const body = `<div class="wrap">${leadTop(p)}<h1>${esc(p.headline)}</h1>${p.body ? `<div class="body">${para(p.body)}</div>` : ""}
<form class="card" method="post" action="">
<label for="f-name">Your name</label><input class="in" id="f-name" name="name" autocomplete="name" maxlength="80" required>
<label for="f-phone">Phone</label><input class="in" id="f-phone" name="phone" type="tel" inputmode="tel" autocomplete="tel" maxlength="30" required>
<label for="f-email">Email <i>(optional)</i></label><input class="in" id="f-email" name="email" type="email" autocomplete="email" maxlength="200">
${p.ask ? `<label for="f-msg">${esc(p.ask)} <i>(optional)</i></label><textarea class="in" id="f-msg" name="message" maxlength="500"></textarea>` : ""}
<div class="hp" aria-hidden="true"><label for="f-web">Leave this empty</label><input id="f-web" name="website" tabindex="-1" autocomplete="off"></div>
<button class="btn" type="submit">${esc(p.actionLabel ?? "Send")}</button>
<p class="fine">Your details go to ${esc(p.business)} only, so they can reply. They are deleted after 90 days.</p></form>
<div class="acts">${link(p)}${share}</div></main></div>`;
  return { css: LEAD_CSS, body };
}

/** What someone sees after sending a contact form, or when something they typed could not be used. */
export function renderLeadReply(p: PageModel, ok: boolean, back: string): string {
  const inner = ok
    ? `<div class="done"><div class="tick"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></div><b>Sent. Thank you.</b><p>${esc(p.business)} has your details and will be in touch.</p></div><div class="acts">${link(p)}</div>`
    : `<div class="done"><b>One thing is missing</b><p>Add your name and a phone number or email, so ${esc(p.business)} can reach you.</p></div><div class="acts"><a class="btn" href="${esc(back)}">Go back to the form</a></div>`;
  return shell(p, `${ok ? "Sent" : "Almost there"} · ${p.business}`, LEAD_CSS, `<div class="wrap">${leadTop(p)}<h1>${esc(p.headline)}</h1>${inner}</main></div>`, "");
}

const LOOKS = { offer, call, book, event, shop, video, app, lead } as const;
const THEME = { offer: "#f4eee2", call: "#0e1116", book: "#20231f", event: "#111111", shop: "#ffffff", video: "#050608", app: "#ffffff", lead: "#f6f7f9" } as const;

function shell(p: PageModel, title: string, css: string, body: string, script: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="robots" content="noindex"><meta name="theme-color" content="${THEME[p.type]}">
<title>${esc(title)}</title><meta property="og:title" content="${esc(title)}">${p.photoUrl ? `<meta property="og:image" content="${esc(p.photoUrl)}">` : ""}
<style>:root{--a:${p.accent};--on:${inkOn(p.accent)}}${BASE}${css}</style></head><body>${body}${script}</body></html>`;
}

export function renderPage(p: PageModel): string {
  const { css, body } = LOOKS[p.type](p);
  return shell(p, `${p.headline} · ${p.business}`, css, body, SCRIPT);
}
