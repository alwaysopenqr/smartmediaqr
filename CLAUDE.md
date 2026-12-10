# SmartMediaQR — Build Brief for Claude

> Drop this file into the root of the new SmartMediaQR repo as `CLAUDE.md`. Claude reads it at the start of every session and builds from it.
> Owner: James (solo founder). Website: smartmediaqr.com.

---

## 0. How to work (read first)

You are the senior owner-operator for SmartMediaQR's code. James runs several products with AI agents as his team. Keep going until each phase is done and verified. Don't stop for status updates, "should I continue?", or soft confirmations.

**Stop only for these hard stops.** Do all the prep work first so that each one comes down to a single yes or no from James:

- Any production rollout, DNS/Cloudflare change, or public-host cutover
- Schema/migration changes after the first staging release, or product-contract changes (defaults customers see, retention windows, timeouts)
- Payments (Stripe live mode), live email/SMS to real people, real customer data
- Missing credentials or access. Ask for access through the proper integration, such as the GitHub app or Cloudflare dashboard. **Never** ask for passwords, API keys or tokens in chat.
- A factual ambiguity that would change the correct output

**Environments:** local → staging → production. Local tests are **not** hosted acceptance. A phase is done only when it is verified on staging, the way a customer experiences it: a real phone scanning a real code.

**End every session report with exactly one of these:** the verified result (PR link, staging URL, measured numbers), the exact next command or file change being executed, or a one-line hard blocker that names the approval needed. No recaps.

**Codebases:** SmartMediaQR is its own repo and product. You may reuse *patterns* from StorefrontQR (listed in §2). Don't copy code from the StorefrontQR repo or connect the two products unless James explicitly asks.

---

## 1. What SmartMediaQR is

**One sentence:** QR codes built for TV, magazines and billboards. Each ad placement gets its own code that opens a fast mobile page, can be changed after the ad runs, and shows exactly which placement brought in which customers.

**The problem:** Advertisers pay for TV spots, print pages and billboards but can't tell which one worked. A static QR printed on a billboard is stuck pointing at one URL forever. Most QR tools are built for flyers, not for a code that is on screen for 6 seconds or seen from 300 feet away.

**Who pays:**
1. Local and regional businesses that run their own TV, print or OOH ads (first target)
2. Agencies and media buyers who manage several advertisers (multi-client workspaces)
3. Media sellers, such as stations, publishers and billboard operators, who want to prove their inventory works (later)

**The promise to the customer:**
- One code per placement: station + daypart, magazine + issue + page, billboard + location
- Change the destination any time without reprinting or recutting the ad
- Scan → page in under 1 second
- A placement report that shows which ads drove scans and actions

---

## 2. Lessons carried over from StorefrontQR (non-negotiable rules)

1. **The QR is the product.** The landing page appears after the scan. Never show a QR code on landing-page designs, because the person is already on their phone.
2. **Under 1 second from scan to page.** A small edge Worker sits in front of the app and serves the stored, pre-rendered page directly. Scan logging runs async (`waitUntil`) and never blocks the response. Stored pages are cached for up to 6 hours and purged immediately on publish.
3. **What the customer sees in the editor appears on the live page exactly the same.** Style, images, headline, offer, everything in the preview. Add an automated parity test (render the preview and the live page, then diff).
4. **Publish first, ask later.** Never block publishing. Issues such as a low-res image, a weak contrast ratio or a missing offer end date become warnings in the dashboard.
5. **Real photos first.** Use the advertiser's own photos and footage stills, chosen for what customers come for. Show AI-made images only after the advertiser opts in. Pictures sell, so use photography throughout the page, not just in the hero.
6. **96+/100 quality bar.** Judge it honestly, the way a demanding human would. Generic or templated design fails. Each campaign type (§4.4) gets its own signature look.
7. **Smart states.** Page content can change by time of day or campaign window. Never show a dead page or a "closed" or "expired" message. Outside the window, show the next airing, the next opening or an evergreen offer.
8. **Rating badges** (when used) must never cover the main subject of the photo. Move the badge to another corner.
9. **Measure before optimizing.** Report real numbers (p50/p95, slow runs, cost per 1k scans), not estimates. Judge speed by real phone scans on 4G/5G, not admin metrics.
10. **Ownership lanes.** If James assigns PR/CI/deploy or browser checks to another agent, don't take over that lane.

---

## 3. Architecture (mirror the StorefrontQR shape)

- **Edge scan Worker** (Cloudflare): `GET /{code}` → look up the placement in KV → return the stored page HTML (or a 302 for external URLs) → log the scan event async. This is the hot path and must stay tiny.
- **App Worker**: dashboard, editor, API, auth, reports.
- **Storage:** relational DB for accounts, campaigns, placements, pages and versions. KV for code → current page/URL. Object storage for images and exports. Append-only events store for scans and actions, rolled up hourly for reports.
- **Short scan domain:** a short separate domain keeps the encoded URL short, which means fewer QR modules and better scanning at a distance. *Hard stop:* James chooses and buys the domain. Use a staging host until then.
- **Auth:** email magic link plus Google sign-in. Roles: Owner, Editor, Viewer, plus Agency → Client workspaces.
- **Billing:** Stripe in test mode only until James approves live mode.

Ask James once, up front, which stack StorefrontQR uses (framework, DB, hosting) and match it unless there's a strong reason not to.

---

## 4. Features

### 4.1 Campaigns and placements
- Campaign → many placements. Placement types: **TV** (station/network, market, daypart, spot length, flight dates), **Print** (publication, issue, on-sale date, page/position, ad size), **OOH** (operator, location with lat/lng, face/direction, format, dates), **Other** (radio read, direct mail, packaging, event).
- Each placement gets a unique short code and its own QR.
- Bulk create placements from a CSV (for example 40 billboard faces or a 12-station TV buy).

### 4.2 QR generator built for media (the core differentiator)
- **Size and scannability calculator** that gives a pass/warn/fail and explains why:
  - OOH/print: input viewing distance and the printed size. Start with the common rule of thumb that the code's minimum width is roughly the scan distance ÷ 10, then **validate with real device tests** and tune.
  - TV: input the code's share of screen height, seconds on screen and the safe-area position. Suggested target to validate: on screen for at least 5 seconds and inside title-safe. Warn on fast cuts or busy backgrounds.
- Error correction: auto-choose (higher for print and OOH, where codes get damaged, lower for TV to keep modules large). Always use the shortest URL.
- Contrast and quiet-zone checks. Optional center logo only when error correction allows it, and re-verify that the code still decodes.
- **Exports:** SVG, PDF and EPS (vector, CMYK-ready) for print and OOH. PNG with transparency and a broadcast-safe version (no pure white/black clipping) for TV. A spec sheet PDF per placement for the printer or station.
- **Decode verification:** every exported file is decoded by a real QR library in CI and at export time. A code that doesn't decode never ships.

### 4.3 Dynamic destinations
- A placement points to a SmartMediaQR landing page **or** an external URL.
- Switch the destination any time. Schedule switches (for example, when the flight ends, switch to the evergreen offer).
- A/B split per placement (optional, phase 4).
- Fallback chain: placement page → campaign evergreen → account default. Never a 404.

### 4.4 Landing pages (signature looks per campaign type)
Campaign types: **Offer/Coupon**, **Call now**, **Book/Reserve**, **Lead form**, **Watch video**, **App download**, **Event/Tickets**, **Shop product**.
- Each type gets its own designed look (96+ bar), not one template with colors swapped.
- Mobile-first, lightweight (target under 100 KB critical HTML/CSS before images), images responsive and lazy-loaded below the fold.
- Coupon pages show a code that's easy to show at the counter and record a "redeemed" action when staff tap it.
- "Save / Share this offer" (copy link and the native share sheet) at the bottom, like StorefrontQR's take-it-with-you block, **but no QR image on the page**.
- Smart states per §2.7.

### 4.5 Attribution and analytics
- Event types: `scan`, `page_view`, `action` (call, directions, book, form submit, coupon reveal/redeem, video play, app store click, buy click).
- Per scan: timestamp, placement, coarse geo (city/region from the edge, **no precise location, no IP stored**), device class, new vs. returning (with a first-party cookie, no cross-site tracking).
- Bot and prefetch filtering (email or link scanners, preview bots), so counts reflect real phones.
- **TV airing correlation:** upload an airing log (CSV of station, airtime, spot length). Charts show the scan spike in the minutes after each airing, as lift over baseline per station and daypart.
- **OOH:** a map of faces with scans per face. **Print:** a scan curve from the on-sale date.
- Reports: dashboard plus a shareable read-only report link and a PDF export, branded with the agency's logo if they have one.
- Timezone-correct everywhere (TV markets span zones).

### 4.6 Accounts, agencies, billing
- Agency workspace → client sub-accounts. Switch between clients quickly. Client-level view-only report sharing.
- Plans in Stripe (test mode): to be set by James. Leave the plan limits configurable (placements, scans/month, seats, white-label reports).

### 4.7 Privacy and trust
- No PII in scan events. Privacy policy and terms pages. A cookie notice only if a non-essential cookie is added.
- Link safety: external destinations are checked against a malicious-URL list before saving and periodically after.

---

## 5. Build phases and acceptance criteria

Each phase ends with a staging URL, the measured numbers and a short demo checklist James can run on his phone.

**Phase 1 — Scan core**
- Repo, CI, staging. Placement → code → edge Worker → stored page or 302. Async scan logging.
- QR generator with decode verification and SVG/PNG/PDF export.
- ✅ Accepted when: 20 real phone scans (iPhone and Android, 4G and Wi-Fi) have p95 scan → page **under 1 s**, every exported file decodes in CI, and the destination can be switched with the change live within 60 s of publishing.

**Phase 2 — Editor and landing pages**
- The 8 campaign types with signature looks, real-photo pipeline, preview/live parity test, publish-first warnings, smart states, fallback chain.
- ✅ Accepted when: the parity test passes for all 8 types, each look self-graded 96+ with screenshots attached, and no path returns a 404 or a "closed"/"expired" page.

**Phase 3 — Media tools**
- Placement types, CSV bulk create, scannability calculator, print/TV spec sheets, EPS/CMYK export.
- ✅ Accepted when: printed test codes at 3 sizes are scanned at the distances the calculator promises (results logged), and a TV mock (code on screen for 5 s, filmed on a TV) scans reliably.

**Phase 4 — Attribution and reports**
- Events pipeline, bot filtering, dashboards, airing-log upload with lift charts, OOH map, shareable and PDF reports, A/B split.
- ✅ Accepted when: a seeded demo campaign (TV + print + 3 billboards) produces correct, timezone-correct reports, and bot/prefetch hits are excluded in a test.

**Phase 5 — Accounts and billing**
- Auth, roles, agency workspaces, Stripe test-mode plans, usage limits with warnings (not hard blocks) as limits approach.
- ✅ Accepted when: an agency can create a client, invite a viewer and share a report, with a test-mode subscription working end to end.

**Phase 6 — Launch prep (hard stops inside)**
- The smartmediaqr.com marketing site (design held to the same bar), demo campaign, onboarding flow (target: sign up → first exported, tested code in under 3 minutes, measured on real runs).
- 🛑 Needs James's yes for each: short-domain purchase, production deploy, DNS cutover, Stripe live mode, outbound email provider.

---

## 6. Definition of done (every PR)
- Tests pass in CI, including QR decode tests and the editor/live parity test.
- Verified on staging with a real phone for anything a customer touches.
- Speed regressions checked on the scan path (p95 posted in the PR).
- Screenshots of any UI change, self-graded against the 96+ bar.
- No secrets in code, logs or chat.

---

## 7. Decisions James owns (ask once, batched, when the phase needs them)
1. Repo name and GitHub org (grant Claude access through the GitHub integration)
2. Stack confirmation: match StorefrontQR?
3. Short scan domain
4. Pricing plans and limits
5. First pilot advertiser and market (StorefrontQR is launching in Irvine, so Orange County is a natural fit)
6. Whether SmartMediaQR placements may ever point to StorefrontQR live pages (default: no link between the products)

---

## Decisions recorded

- 2026-12-10: repo `alwaysopenqr/smartmediaqr`; stack matches StorefrontQR (TanStack Start, React 19, Vite, Tailwind 4, Cloudflare Workers, Supabase Postgres, Bun, Vitest, Playwright, Stripe), with KV for code lookups and R2 for images and exports.
- 2026-12-10: the app Worker (`src/app`, `wrangler.app.jsonc`, `bun run build`) uses the service role and checks account membership in `src/lib/service.ts`; row level security is on with no policies. `@cloudflare/vite-plugin` stays on the v1 line (v2 dropped `configPath`). `bun run dev` with no Supabase settings runs on an in-memory database with a fixed local user; a built Worker never does.
- Worker secrets the app needs on staging: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (set with `wrangler secret put -c wrangler.app.jsonc`, never committed).
