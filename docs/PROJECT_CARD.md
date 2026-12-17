# SmartMediaQR project card

Baseline: Universal Product Build Playbook v2.1 (adopted 2026-12-17). Filled in from evidence in this repository and on staging; nothing here is an approval. Evidence labels follow the playbook: concept · local mocked · local real app · hosted staging · physical device · live verified · HOLD.

**Project / owner / one delivery coordinator:** SmartMediaQR · James · not named (James has acted as coordinator).

**Builder / worktree / exact starting version / known-good checkpoint:** Claude (one cloud session, sole writer) · `alwaysopenqr/smartmediaqr` · `main` at `ea91d37` (PRs #1–#45 merged; #46 open) · no checkpoint has been named or restore-tested. Staging: scan Worker `b2685017`, dashboard `77f5c655` (built from PR #46's branch, one commit ahead of `main`), Supabase project `smartmediaqr-staging` with nine migrations and the `page-photos` bucket.

**Independent design, QA and release reviewers:** none named. Every PR was written, checked and (on James's "merged N" messages) merged by the builder. No independent code review of any PR.

**Owner job / guest job / why now:**
- Owner (advertiser or creator): starts with an ad or a video and somewhere scans should go; needs a code that scans, can be re-pointed later, and shows which placement brought people. Proof: the downloaded code file that decodes, and the count on the results screen.
- Guest (person scanning): starts with a phone pointed at a TV, page, billboard or video; needs a useful page fast. Proof: the page that opened and any tap it recorded.
- Why now: James's brief (2026-12) and the planned Orange County pilot.

**First complete proof (input → visible result → authoritative record):** on a physical phone: sign in → "Make your first code" → scan the downloaded code off a screen on mobile data → the destination opens → the results screen shows that one request. Status: every step has passed on hosted staging in a headless browser; **none on a physical device**.

**Most important failure and second independent example:** a code that does not scan, or opens the wrong or a dead page, after it is printed or aired. Second example: the dumpling moment (`/XLBtv1`) scanned from a playing video in two cities. Neither has been tried on a physical device.

**Existing links, data, flags, screens and work we must preserve:**
- Published codes never change owner or get recycled: `/Ab3dE9`, `/Ur1Ab2`, `/XLBtv1`, `/ITAtv1`, `/DIYtv1`, `/BKGtv1`, `/EVTtv1`, and every code created on staging.
- StorefrontQR: no code copied, no data read or written, no link between the products.
- Staging-only switches stay staging-only: `SIMULATE`, `SPONSORED`.
- James's own staging account and its campaign.

**Source of each fact / tool contract / roles and approval boundary:**
- Supabase Postgres is the one authority for accounts, members, campaigns, placements, destinations, moments, index entries, airings, report links, invitations and contact form entries.
- Cloudflare KV holds only what a publish wrote; the scan Worker reads KV and never the database.
- Request counts live in the scan Worker's per-campaign store; the dashboard reads them over a private binding.
- Roles: owner, editor, viewer per workspace; platform reviewers for the index. Enforced on the server; the public database keys have no access.
- API: `/api/integrations`-style scoped tokens under `/api/v1` (draft, preview, publish). No versioned written contract yet.

**Approved design revision / assets and rights / real-render evidence required:** no design has been approved and there is no blueprint; every screen and page look was designed by the builder. No real photographs exist in the product; all sample businesses are invented and labelled. Not graded against the 96+ bar. Required before any design claim: James's approved reference per page type, then side-by-side comparison in the real renderer.

**Allowed environment, fictional fixture, explicit cost cap if any:** local and hosted staging only. Fictional fixtures only. No paid provider is called; no cost cap is defined. Cloudflare token expires 2026-12-18.

**Performance and mobile acceptance / first-attempt evidence location:** brief: scan → page under 1 s (stricter than the playbook's 3 s). Measured only from a cloud container (`docs/SCAN-SPEED.md`: p50 28–35 ms, p95 34–44 ms on one connection); never on a phone or mobile data. Widths checked: 320 and 390 px, emulated Chromium only; no 375/430/768/1024, no 200% text, no WebKit, no screen reader. Evidence: PR descriptions and `docs/screenshots/`.

**Content owner / approver / publish timing / customer-facing readback:** the workspace's owner or editor publishes; publish is immediate and the scan path reflects it within about 30 s. Preview and scan are compared byte for byte in tests and in hosted runs. Index entries: a platform reviewer approves; changes reach scans when the creator publishes again.

**Rollback or forward-recovery plan / rollout stop conditions:** none proven. Workers can be rolled back to an earlier version by Cloudflare; migrations are additive with no down scripts; no backup restore has been tested. No rollout exists, so no stop conditions are defined.

**Holds and concrete approvals still required:**
- HOLD: production, DNS, the short scan domain, Stripe, outbound email, real customer or merchant data, contact with creators or merchants.
- Needs James: retention period (`docs/RETENTION.md`), pricing, email provider, pilot advertiser, named reviewers.
- Schema changes on staging need James's yes each time (given so far for airings, report links, leads, invitations).

**Current state / evidence / next owner / next check:** see the capability registry below. Next owner: James, for the physical-device proof. Next check: when he reports it.

**Exceptions:** none.

## Capability registry

Status words: not built / mocked / implemented / tested / live verified. "Tested" here means automated tests plus a headless-browser run on hosted staging by the builder, unless noted. Nothing is live verified.

| Capability | Status | Limits |
|---|---|---|
| Scan Worker: code → page or redirect, fallbacks, never a 404 | tested | no phone |
| QR files (SVG, PNG, PDF, EPS) decoded before download | tested | EPS read only by Ghostscript |
| One-step "Make your first code", camera and photo reading | tested | simulated camera only |
| Campaigns, placements, bulk CSV, destinations, stop-on-a-date | tested | |
| Landing pages, eight types, preview = scan | tested | no approved design, no real photos |
| Contact form, 90-day deletion, home-screen notice | tested | no email notice; deletion has no timer |
| Photo upload and tidy-up; permitted photos on index entries | tested | iPhone HEIC untested; PR #46 not merged |
| Moments (video chapters), three demos, city routing | tested | invented data |
| Overlay pack, timing file, description text | tested | |
| Rendered clip with burned-in codes | implemented (local tool) | not hosted |
| Live operator and OBS overlay link | tested | never in OBS |
| Results: by day, placement, city, station; taps; time zones | tested | counts start 2026-12-11 |
| TV airing comparison; billboard faces; shared report; PDF | tested | one synthetic airing |
| "Will it scan?" and spec sheet | implemented | thresholds are untested rules of thumb |
| Sign-in by email link | tested (James signed in once) | Google sign-in not set up |
| Client workspaces, rename, invitations by link | tested | email round trip untested |
| Scoped API tokens, draft/preview/publish | tested | no written contract |
| Sponsored results (labelled, separate) | implemented, off by default | no selling path |
| Billing, plans, usage limits | not built | HOLD |
| Emails to anyone but the sign-in link | not built | HOLD |
| Marketing site | implemented (front page only) | hidden from search |

## Top three gaps

1. **No physical-device proof.** Not one real phone has scanned a code, used the camera button, sent the form or opened a page. Phase 1's acceptance (20 scans) was never done.
2. **No independent review.** The builder checked and merged its own work across 45 PRs; no design, QA or release reviewer is named.
3. **No approved design and no recovery proof.** Page looks were never approved against a reference, and there is no named checkpoint, tested rollback or backup restore.
