# Analytics retention and deletion (proposal, not yet decided)

These are the rules the build follows today and the choices still open. Nothing here is a published policy until James approves it.

## What is stored today

| Data | Where | Contains | Does not contain |
|---|---|---|---|
| Scan and tap events | Cloudflare Analytics Engine (staging dataset) | code, moment, entry (on-video code or description link), market id, how the market was found, what was shown, button tapped, device class, country, bot flag | IP address, precise location, city name, cookies, any visitor id |
| Hourly counts | A per-campaign counter inside the scan Worker (`Tally`), read by the results screen | per UTC hour: code, placement, moment, entry, market id, how the market was found, what was shown, button tapped, automated or not, simulation or not, and a count. Kept until a retention period is chosen; no deletion job exists yet | IP address, precise location, city or region from the edge, device, any visitor id |
| Per-minute counts | The same per-campaign counter (`Tally`) | per UTC minute and code: a count of non-automated, non-simulated requests. Deleted after 35 days | everything else |
| Airing log | `airings` table | station, air time, spot length, the log's time zone, who uploaded it | anything about viewers |
| City choice | A first-party cookie on the visitor's phone (`smqr_city`, 30 days) | the market id the visitor picked | anything else; it is set only when the visitor picks a city |
| Contact form entries | `leads` table | what the person typed: name, phone, optional email, optional message; the code, campaign and account it was sent to; when. **Decided 2026-12-11: deleted 90 days after it was sent** (removed the next time any form is sent or any list is opened, not by a timer). The advertiser can delete one sooner or download the list | IP address, device, location, cookies |
| Partner outcomes | `outcomes` table (sandbox only) | the partner's own order id, kind, status, amount, moment | customer name, contact details, items bought |

"Use my location" is not built. If it is, the coordinates are used once to pick a market and are not stored.

## Proposed rules (need a decision)

1. **Event retention:** keep raw events 90 days (the Analytics Engine default), then keep only daily totals per moment, entry and market.
2. **Small counts:** a per-city count under 5 is shown as "under 5" (already built).
3. **Repeat visits:** events carry no visitor key, so repeats are not removed today. Option: a one-day key made from a salted hash of the connection details, with the salt thrown away each day. It never stores an IP address, but it is a new kind of data, so it stays off until approved.
4. **Deletion:** deleting a moment or an account deletes its outcomes at once and its daily totals within 30 days; raw events age out at 90 days.
5. **Outcomes:** partners send their own order id only. Any report containing a name, email or phone number is refused (not built yet).

## Uploaded photos (proposal, not decided)

A photo uploaded for a landing page is kept in the public `page-photos` bucket under its workspace. The browser re-encodes it before upload, which drops location and camera data. Built: before each new upload, a workspace's photos that are over an hour old and on no page, evergreen or default of that workspace are removed, and a workspace may keep 200. Not built: removing an index entry's photo file (a published page can show it until its creator publishes again), and removing a workspace's photos when the workspace is removed.
