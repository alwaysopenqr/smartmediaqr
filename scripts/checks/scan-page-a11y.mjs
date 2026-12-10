import { createRequire } from "node:module";
import { execSync } from "node:child_process";
const { chromium } = createRequire(execSync("npm root -g").toString().trim() + "/x.js")("playwright");
const B = process.argv[2] ?? "https://smartmediaqr-scan-staging.calm-snow-089c.workers.dev";
const pages = ["/XLBtv1?geo=Irvine|CA", "/XLBtv1?geo=Seattle|WA", "/XLBtv1?geo=Chicago|IL&at=2026-12-10T15:00:00Z", "/XLBtv1?geo=Denver|CO", "/XLBtv1?geo=Boise|ID", "/ITAtv1", "/DIYtv1", "/BKGtv1?geo=Irvine|CA", "/EVTtv1"];
const b = await chromium.launch(); let bad = 0;
for (const w of [320, 390, 430]) {
  const ctx = await b.newContext({ viewport: { width: w, height: 760 }, reducedMotion: "reduce", userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1 smqr-monitor" });
  const p = await ctx.newPage();
  for (const path of pages) {
    await p.goto(B + path, { waitUntil: "load" });
    const audit = await p.evaluate(() => {
      const lum = ([r, g, b]) => { const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
      const parse = (s) => { const m = /rgba?\(([^)]+)\)/.exec(s); if (!m) return null; const [r, g, b, a = "1"] = m[1].split(/[, /]+/); return [+r, +g, +b, +a]; };
      const over = (fg, bg) => [0, 1, 2].map((i) => fg[i] * fg[3] + bg[i] * (1 - fg[3]));
      const bgOf = (el) => { let stack = []; for (let e = el; e; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.backgroundImage !== "none" && !e.classList.contains("bar")) return null; const c = parse(cs.backgroundColor); if (c && c[3] > 0) { stack.push(c); if (c[3] === 1) break; } } let base = [255, 255, 255]; for (const c of stack.reverse()) base = over(c, base); return base; };
      const issues = [];
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      const seen = new Set();
      for (let n; (n = walker.nextNode());) {
        if (!n.textContent.trim()) continue; const el = n.parentElement; if (seen.has(el) || el.closest("style,script,svg")) continue; seen.add(el);
        const cs = getComputedStyle(el); const bg = bgOf(el); if (!bg) { issues.push(`unmeasured (image behind): ${el.className || el.tagName}`); continue; }
        const fgc = parse(cs.color); const op = [...(function* () { for (let e = el; e; e = e.parentElement) yield +getComputedStyle(e).opacity; })()].reduce((a, x) => a * x, 1);
        const fg = over([fgc[0], fgc[1], fgc[2], fgc[3] * op], bg);
        const a = lum(fg), c = lum(bg), ratio = (Math.max(a, c) + 0.05) / (Math.min(a, c) + 0.05);
        const size = parseFloat(cs.fontSize), large = size >= 24 || (size >= 18.66 && +cs.fontWeight >= 700);
        if (ratio < (large ? 3 : 4.5)) issues.push(`contrast ${ratio.toFixed(2)} (${size}px): "${n.textContent.trim().slice(0, 30)}" .${el.className}`);
      }
      for (const a of document.querySelectorAll("a")) { const r = a.getBoundingClientRect(); if (r.height < 44 || r.width < 24) issues.push(`tap target ${Math.round(r.width)}×${Math.round(r.height)}: "${a.textContent.trim().slice(0, 24)}"`); if (!a.textContent.trim() && !a.getAttribute("aria-label")) issues.push("link without a name"); }
      for (const e of document.querySelectorAll("p,h1,h2,li")) if (!e.textContent.trim() && !e.querySelector("svg,img")) issues.push(`empty <${e.tagName.toLowerCase()} class="${e.className}">`);
      const hs = [...document.querySelectorAll("h1,h2,h3")].map((h) => +h.tagName[1]); if (hs[0] !== 1 || hs.filter((x) => x === 1).length !== 1) issues.push(`headings ${hs.join("")}`);
      if (document.documentElement.scrollWidth > innerWidth) issues.push("sideways scroll");
      if (!document.documentElement.lang || !document.title) issues.push("lang/title");
      return { issues, links: document.querySelectorAll("a").length, smooth: getComputedStyle(document.documentElement).scrollBehavior };
    });
    // Keyboard: every link is reached, has a visible focus ring, and is not hidden under the fixed bar.
    const kb = [];
    for (let i = 0; i < audit.links; i++) {
      await p.keyboard.press("Tab");
      const f = await p.evaluate(() => { const e = document.activeElement; if (!e || e === document.body) return null; const r = e.getBoundingClientRect(); const bar = document.querySelector(".bar")?.getBoundingClientRect(); const inBar = !!e.closest(".bar"); const cs = getComputedStyle(e);
        return { t: e.textContent.trim().slice(0, 20), ring: cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) >= 2, hidden: !inBar && bar && r.bottom > bar.top + 12 && r.top < bar.bottom, off: r.bottom < 0 || r.top > innerHeight }; });
      if (!f) { kb.push("focus lost"); break; }
      if (!f.ring) kb.push(`no focus ring: ${f.t}`); if (f.hidden) kb.push(`focused under the bar: ${f.t}`); if (f.off) kb.push(`focused off screen: ${f.t}`);
    }
    if (audit.smooth !== "auto") kb.push("smooth scroll with reduced motion");
    const all = [...new Set([...audit.issues, ...kb])]; bad += all.length;
    console.log(`${w} ${path} links=${audit.links} ${all.length ? "\n   - " + all.join("\n   - ") : "ok"}`);
  }
  await ctx.close();
}
await b.close(); console.log(bad ? `ISSUES ${bad}` : "ALL OK");
