# SmartMediaQR build checklist

One implementation owner works this list in order. A box is ticked only with
evidence (tests named, host named). "Local" means this repo's tests or a local
run; "staging" means the hosted staging Workers. Neither is production.

Hard stops (need James's yes each time): merging, production deploys, DNS or
secrets, shared migrations, paid APIs or billing, real customer data,
contacting creators or merchants, anything in StorefrontQR.

## Where things stand

| Piece | Host | State |
|---|---|---|
| Scan Worker (`src/scan-worker`) | staging `smartmediaqr-scan-staging` | Live. Legacy page/URL codes and moment codes. |
| App Worker (`src/app`) | https://smartmediaqr-app-staging.calm-snow-089c.workers.dev | Deployed 2026-12-10 from `claude/operator-screen` (version 82bc12c7) against Supabase project `smartmediaqr-staging` with the five migrations applied. Signed-in browser run passed with two test accounts; the emailed sign-in link itself is untested. |
| Database schema (`supabase/migrations`) | none | Applied only to a local Postgres. |
| Phone acceptance (20 real scans) | — | Not done. |

## A. First working slice (moments on the scan Worker)

- [x] Baseline audit (main 8842b0a, no open PRs, only the scan Worker on staging).
- [x] Moment model: immutable id, time range, label, typed action, original reference, markets, evergreen (`src/moments/types.ts`).
- [x] Two entries per moment (on-video QR, description link), each with its own permanent code, logged apart.
- [x] Market from the visitor's choice, else the edge's coarse estimate; no prompt, no stored location (`markets.ts`).
- [x] States kept apart: open / closed with next opening / hours unknown; deal not started / active / paused / sold out / ended / unknown; moment active / paused / retired.
- [x] Fallbacks: wrong city (Change), no verified match (wider area), closed (next opening), menu change (said plainly, not shown as a match), unknown area (city picker), missing snapshot (default page).
- [x] Ranking: exact match, fresh evidence, useful now, distance. Payment is not an input.
- [x] Action taps logged apart from arrivals; a tap goes only to a URL in the published moment.
- [x] Dumpling demo fixture: Irvine open, Seattle pickup, Chicago closed, Denver no match (all invented samples).
- [x] Overlay card, transparent 16:9 and 9:16 overlays, timing manifest, description text, sample MP4 decoded from its compressed frames (`scripts/export-moment-pack.ts`).
- [x] Legacy scan behaviour preserved (existing tests plus staging check).
- [x] Staging evidence: city matrix, screenshots at 320/390/430, timing.
- [ ] Real phone scans of the overlay from a TV at couch distance (needs a person).

## B. Creator flow, three verticals, API

- [x] Moments in the database: `moments` with a draft and a published snapshot; each entry is an ordinary placement with its own permanent code; publish is checked, versioned and a no-op when nothing changed (migration `20261211090000_moments.sql`, applied only to a throwaway local Postgres).
- [x] Creator screen (`/app/m/$id`): timestamps → action → exact subject → reviewed matches → preview by city and time (saved draft or live) → publish → overlays, manifest, description lines. Local browser run only; not on staging until the database exists.
- [x] Reviewed index (`index_entries`) with creator suggestions and a reviewer-only approve/reject page (`/app/review`). Only approved entries reach a published moment; approval changes no live page.
- [x] Index editing for reviewers: hours, pickup, removed items, checked-on date and source (Index review → Edit facts). An edit reaches scans only when the creator publishes again. Local only until the dashboard is on staging.
- [x] Permitted photos on index entries: a reviewer uploads the photo and records who supplied it, a credit, a description and why it may be used; the record is never published. Entries without one keep the illustration.
- [x] Italy travel demo (Rome–Florence leg, operators' own route search, closed featured venue said plainly; no departure times). Same in every city. Invented sample venue.
- [x] DIY/product demo (parts list, steps, discontinued model said plainly, labelled successor; invented product).
- [x] Events and booking as typed fixtures (`fixtures/booking.ts`, `fixtures/event.ts`): on staging at `/BKGtv1` and `/EVTtv1`. A booking or shopping chapter leads with Book or Buy. No dates, seats or tickets are stated.
- [x] Two moments in one clip switching at the right time (decoded from the compressed MP4 frames, 16:9 and 9:16).
- [x] Rendered-video export, local tool (`scripts/render-clip.ts`, `src/render/`): the creator's own file plus the pack's manifest; picture size, frame rate, sound and captions kept; one job per source + moments + recipe (reused when done), at most three tries, clean cancel; done only when each code reads back from the compressed output in its range and none outside. Not hosted: no upload, no retention question yet. Not yet tried on real footage or scanned off a TV.
- [x] Paste-in video link to identify a published video (never fetched). 
- [x] Link-only mode: a moment marked link only is left out of the overlay manifest and its screen offers only the description link. Local only until the dashboard is on staging.
- [x] Scoped API (`/api/v1/moments`): bearer tokens bound to one account with read / write / publish permissions; create and edit a draft, validate, preview, export assets, explicit publish; retried creates return the first answer; 120 requests a minute per token (migration `20261211100000_api_tokens.sql`, local only).
- [ ] API export jobs with status, for rendered video (needs the renderer).
- [x] Edge page store keyed by code + exact published data + market + how it was resolved + minute (`src/scan-worker/page-cache.ts`). Built, tested for city isolation, and **left off** (`EDGE_CACHE` unset): on staging, 300 requests each from a cloud container, building per request measured p50 38 ms / p95 63–72 ms and the store measured p50 52–54 ms / p95 82–111 ms. The store costs more than the render it saves. Turn it on only if a later page gets expensive to build, and measure again first.
- [x] Checks on staging, headless browser (`scripts/checks/scan-page-a11y.mjs`, nine pages at 320/390/430): text contrast at least 4.5:1, every link at least 44 px high, one h1, a visible focus ring on every link, focus never hidden under the fixed bar, no smooth scrolling with reduced motion, no sideways scroll. The photo caption sits on a gradient the script cannot measure; by hand its worst case is about 8:1. A refresh returns byte-identical HTML, so the hero does not shift.
- [x] Cold and warm timing from a cloud container (`scripts/checks/scan-cold-warm.mjs`): first request per code right after a deploy 153–386 ms (6 requests); warm p50 38 ms, p95 71 ms (120 requests). Not a phone on a mobile network.
- [ ] iPhone and Android on Wi-Fi and mobile data; a screen reader pass (VoiceOver, TalkBack). Needs real devices.

## C. Live and owned players

- [x] Live channel engine on the scan Worker: show / change / hide / extend, each refused unless based on the current sequence number; a card hides itself when its time runs out (120 s by default, 15 min at most).
- [x] Operator screen in the dashboard (`/app/live/$id`): open channel, show, change, keep up, hide; write key server-side only. Hosted run 2026-12-10: overlay followed show and hide, the overlay link could not command.
- [x] Read-only transparent overlay URL (`/live/o/{read key}`) for OBS or a partner feed: it only reads, hides the card after 5 s without a connection, and shows nothing for an unknown key. Proven in a headless browser on staging; not yet in OBS itself.
- [x] Owned-player demo (`/live/player/{id}`, staging only): a stage with its own clock and no footage shows each moment's card from the playback time. Scrubbing either way, the gap between moments, an out-of-date timeline, a missing timeline and malformed data all tested; publish refuses operator mistakes.
- [ ] The same timeline in a real video player with footage, and on a kiosk or sign.
- [x] Placement analytics by channel, daypart, issue and venue: a placement is counted from the moment it is created (its code carries its campaign even with no destination), and results group TV by station, daypart and market, print by publication and issue, billboards by operator and location. Hosted 2026-12-10: 5, 2 and 1 requests to three TV codes showed as KTLA 6 / KABC 2 and Early news 7 / Late news 1. Print and billboard exports unchanged.

## D. Accounts, measurement, commercial (test mode)

- [x] Deploy the app Worker to staging (`bun run deploy:app:staging`; client files are packed inside the Worker by `scripts/deploy/pack-app.ts` because the build environment cannot use the separate asset upload).
- [ ] Tenant isolation proven on hosted data; draft/public isolation; cache isolation. (Hosted 2026-12-10: a second account got Not Found on the first account's campaign, moment and operator screen, and the public key read no rows. A saved draft left the scan page byte-identical for 35 s and publish changed it at once. Cache isolation not run on hosted data: the edge store is off.)
- [x] Counting rules (`src/lib/metrics.ts`): code arrivals, description clicks, results shown, city corrections, taps and confirmed outcomes kept apart; bots, previews and repeats dropped; an order counts once and a refund reverses it once; small per-city counts hidden.
- [x] Partner outcome reports (`POST /api/v1/outcomes`, permission `outcomes:write`): sandbox only, one row per partner id and status (migration `20261211110000_outcomes.sql`, local only).
- [x] Results screen in the dashboard (`/app/r/$id`): requests from codes, description clicks, taps and confirmed outcomes kept apart, per day, moment, placement and city, for 7, 28 or 90 days. Counts are hourly buckets kept per campaign inside the scan Worker (`Tally` object) and read over a private service binding, so the dashboard holds no Cloudflare credential. Hosted 2026-12-10: 9 phone-style requests, 1 link checker and 1 simulation sent; the screen showed 6 + 3, and listed the other two as left out. Counting starts at this release; the raw scan log is not read.
- [x] TV airing log (`src/lib/airings.ts`, results screen): upload a log (station, airtime, optional date and length; times read in the chosen US zone, daylight saving handled), then requests in the 10 minutes after each airing against the hour before, per airing, station and daypart. Hosted 2026-12-10 (migration `20261211130000_airings.sql` applied to staging with James's yes): a test airing at 11:15 AM Pacific on KABC showed 8 requests in the 10 minutes after against a usual 0.6 (+7.4), from requests I sent myself; KTLA's 11:15 airing was declined because the same station aired 34 minutes earlier. No real airing has been compared.
- [x] Billboard faces on the results screen (`src/lib/geo.ts`, `src/app/components/faces.tsx`): each face with its location and requests, and a north-up plot of positions sized by requests. No base map and no outside request; streets and tiles would need a map provider, which is James's call.
- [ ] Retention and deletion rules: proposal written (`docs/RETENTION.md`); needs James's decision.
- [x] Plans listed as inactive test-mode offers and a simulated ledger from sandbox outcomes (no charge, no payout, nothing gated).
- [x] Sponsored results labelled and kept apart from organic: their own section below every organic result, a label on the section and on each card, the creator's disclosure required, at most two, never the main result or button, taps logged as sponsored. Off unless the scan Worker has `SPONSORED=on` (staging only, for the invented demo at `/SPNtv1`). Ranking still has no paid input.
- [ ] Selling or entering a sponsored placement (no dashboard path, no billing, no terms): needs James's approval before anything is built.
- [ ] Pilot: one creator, one market, two dishes, verified partners; TV QR versus link-only chapters.

## Media tools (from the original brief, phase 3)

- [x] "Will it scan?" check: printed size against scan distance, and on-screen size and seconds for TV and video overlays (`src/qr/scannability.ts`). Starting rules of thumb; not yet tuned by device tests, and the screen says so.
- [ ] Device tests to tune those rules: printed codes at three sizes scanned at the promised distances, and a code filmed on a TV.
- [x] CSV bulk placement create (`src/lib/bulk.ts`, campaign screen): up to 200 rows, read in the browser, sent 8 at a time, all-or-nothing validation, a retry skips rows already created.
- [x] Spec sheet PDF per placement (`src/qr/spec-sheet.ts`, `/api/qr/$placementId/spec`): the vector code, its facts, the placement details and size guidance for the medium; CI decodes the code from the real PDF.
- [x] EPS export for print, billboard and other placements (`toEps` in `src/qr/render.ts`): vector, black only; CI decodes the real file with Ghostscript.

## Known limits today

- Moment pages are built per request from two KV reads; the edge page store exists but is off because it measured slower.
- A code read before it is first published can show the default page for up to about a minute (KV remembers "not found").
- The staging scan URL is long, so the QR is 33 modules; a short scan domain (James's decision) brings it to 25 and a smaller card.
- `?at=` and `?geo=` simulation works only where the Worker sets `SIMULATE=on` (staging).
- The approved outlined QR frame asset is not in this repo; exports use the plain QR.
- [x] Landing pages, first two of eight: Offer/coupon and Call now. One model, one renderer for the editor preview and the scan (tests compare them byte for byte); warnings never block publish; an offer's last day moves the code to the evergreen. Hosted staging check done in a headless browser.
- [x] Landing pages, five more: Book, Event, Shop, Video, App, each with its own look. An event is written in its own time zone and its code moves on four hours after it starts. Hosted staging check done in a headless browser.
- [x] Landing pages, the eighth type: Contact form. A name, a phone number and an optional email go to the advertiser's list on the code's screen; deleted after 90 days (owner's yes, 2026-12-11). Hosted staging check done in a headless browser.
- [x] Landing page taps: every button on a page reports its tap to the code's campaign (call, website, save or share, directions, book, tickets, buy, watch, app store), and the offer ticket has a staff "used" button. Shown on the results screen. Hosted staging check done in a headless browser.
- [x] A landing page as a campaign's evergreen or the account default (`/app/cpage/$id`, `/app/apage`, one shared editor). A fallback never ends: an event page is refused there with a reason, and an offer there has no last day. A contact form served as a fallback still files each entry under the code that was scanned.
- [x] The shared report shows the TV airing comparison (read-only, the same component as the dashboard; no upload or remove controls).
- [x] Front page: what the product is, a scannable sample code in a mock video frame (`DEMO_CODE`, shown only while that code is published), how it works, where codes go and what a scan opens, with sign-in kept on the same page. Staging only; no pricing, no customer claims. Not graded 96+ (no photography yet).
- [x] Rename a workspace (your own or a client) from the Clients panel. Owners only; a name another client already has is refused. Removing a client is not built.
- [x] Scan speed measured per kind of code against a no-lookup baseline (`scripts/perf/scan-speed.ts`, `docs/SCAN-SPEED.md`): a lookup adds about 6 to 13 ms; the earlier swings were connection setup from the container. Real phones still unmeasured.
- [x] Staging check by content (`bun run smoke:staging`): each sample code must show its own page, the front page sample must open a real page, plus sign-in, report-link and contact-form edges. Run it after every staging deploy.
- [x] Invitation links (People panel, `/join/$token`): the owner makes a link for a viewer or an editor and sends it themselves; it works once, for 7 days, and removing it takes the access away. No email provider needed. Hosted 2026-12-12 with two test accounts: join as viewer, used link refused, removal takes access away, removed link 404. The signed-out path through the sign-in email has run in tests only.
- [ ] Landing pages still to do: email the advertiser when someone sends the form (needs an email provider; the home screen already lists new entries from the last 7 days); photo upload is built for landing pages (Supabase Storage bucket `page-photos` on staging; not yet for index entries, unused uploads are tidied away at the next upload); real-phone check and 96+ grading with real photos.
