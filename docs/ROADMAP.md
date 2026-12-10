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
| App Worker (`src/app`) | none | Built and tested locally. Not deployed: no Supabase project yet. |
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

- [ ] Moments in the database: `moments`, `moment_entries`, drafts vs published snapshots, publish idempotency (extends `placements`; new migration, not yet applied anywhere).
- [ ] Creator screen: timestamps → moment → action → confirm item/venue → preview (city, date, unavailable states) → export.
- [ ] Reviewed index tables (entity, branch, aliases, source, verification date, hours, permitted photo, actions) with an admin review step.
- [x] Italy travel demo (Rome–Florence leg, operators' own route search, closed featured venue said plainly; no departure times). Same in every city. Invented sample venue.
- [x] DIY/product demo (parts list, steps, discontinued model said plainly, labelled successor; invented product).
- [ ] Events and booking as typed fixtures.
- [x] Two moments in one clip switching at the right time (decoded from the compressed MP4 frames, 16:9 and 9:16).
- [ ] Rendered-video export with cancel, bounded retries, dedupe.
- [ ] Paste-in YouTube link for a link-only workflow (no fetching of footage).
- [ ] Scoped API: create/validate draft, preview, request export, job status, explicit publish; quotas.
- [ ] Edge response cache keyed by market + data version + time boundary (today every moment page is built per request and sent `no-store`).
- [ ] Checks: keyboard, contrast, reduced motion, hero stable on refresh; cold/warm p50/p95; iPhone and Android on Wi-Fi and mobile data.

## C. Live and owned players

- [ ] Operator view (preview / show / change / hide) with sequence checks, reconnect state and a stale-code timeout.
- [ ] Read-only transparent overlay URL for OBS (no write authority in the URL).
- [ ] Owned player / signage demo driven by the playback clock; scrubbing, expiry and operator-error tests.
- [ ] Placement analytics by channel, daypart, issue and venue. Print and billboard exports unchanged.

## D. Accounts, measurement, commercial (test mode)

- [ ] Deploy the app Worker to staging (blocked: Supabase access token).
- [ ] Tenant isolation proven on hosted data; draft/public isolation; cache isolation.
- [ ] Metrics: arrivals by entry, results shown, location corrections, taps, confirmed outcomes from authorised partner evidence only; dedupe, refunds reversed; bots and previews filtered.
- [ ] Retention and deletion rules for analytics written down before launch.
- [ ] Test-mode entitlements ($39/location merchant offer, creator/publisher plans); simulated ledger; sponsored results labelled and kept apart from organic.
- [ ] Pilot: one creator, one market, two dishes, verified partners; TV QR versus link-only chapters.

## Known limits today

- Moment pages are not edge-cached; they are built per request from two KV reads.
- A code read before it is first published can show the default page for up to about a minute (KV remembers "not found").
- The staging scan URL is long, so the QR is 33 modules; a short scan domain (James's decision) brings it to 25 and a smaller card.
- `?at=` and `?geo=` simulation works only where the Worker sets `SIMULATE=on` (staging).
- The approved outlined QR frame asset is not in this repo; exports use the plain QR.
