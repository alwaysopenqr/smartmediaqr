# Scan speed: what is measured and what is not

Measure with `bun scripts/perf/scan-speed.ts <scan base url> <rounds> label=/path ...`. It interleaves the kinds of
code so a drifting network affects all of them alike, and includes a path the Worker answers without any lookup as
the baseline.

## 2026-12-12, staging scan Worker ea9c8de4, from a cloud container (not a phone)

One connection kept open, 100 rounds, time to the full response in ms:

| Kind | Status | Bytes | p50 | p95 | max |
|---|---|---|---|---|---|
| Stored page (`/Ab3dE9`) | 200 | 702 | 28 | 35 | 49 |
| Redirect (`/Ur1Ab2`) | 302 | 0 | 28 | 36 | 67 |
| Moment (`/XLBtv1`, Irvine) | 200 | 6,655 | 35 | 44 | 190 |
| Landing page | 200 | 5,993 | 28 | 34 | 51 |
| Unknown code | 200 | 686 | 34 | 54 | 184 |
| No lookup (`/favicon.ico`) | 204 | 0 | 22 | 27 | 46 |

A code lookup adds about 6 to 13 ms over a request that looks nothing up.

A new connection for every request (curl, 30 each): the stored page took p50 95 ms and p95 142 ms, and the no-lookup
path p50 88 ms and p95 139 ms, with about 47 ms of each spent before the connection was ready.

## What this settles

Earlier reports quoted 52/77 ms, then 121–142/194–250 ms, then 91/147 ms (p50/p95) for the same codes. Those runs
opened a new connection per request, so they mostly measured connection setup from the container, which varies from
hour to hour. The no-lookup path is as slow as a real code under the same conditions, so the difference was the
network, not the Worker.

## What it does not settle

- A phone on 4G or 5G pays its own connection setup and radio wake-up. Only real phone scans measure that.
- Time to the page being drawn on the phone is not measured here, only the response.
- A first request for a code after a quiet spell (a store miss) is the slow tail; see the max column.
