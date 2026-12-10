import { BillboardFaces } from "../../components/faces";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { ErrorLine, Shell, useAction } from "../../components/ui";
import type { AiringView } from "../../../lib/service";
import { METRIC_NOTES, type Count, type Summary } from "../../../lib/metrics";
import { clearAirings, getResults, uploadAirings } from "../../server/fns";

const WINDOWS = [7, 28, 90] as const;
export const Route = createFileRoute("/app/r/$id")({
  validateSearch: (s: Record<string, unknown>): { days: number; tz?: string } => ({ days: WINDOWS.includes(Number(s.days) as never) ? Number(s.days) : 28, ...(typeof s.tz === "string" && /^[A-Za-z0-9_+\/-]{3,40}$/.test(s.tz) ? { tz: s.tz } : {}) }),
  loaderDeps: ({ search }) => ({ days: search.days, tz: search.tz }),
  loader: ({ params, deps }) => getResults({ data: { id: params.id, days: deps.days, tz: deps.tz ?? "UTC" } }),
  component: ResultsPage,
});

const num = (n: number) => n.toLocaleString("en-US");
const count = (c: Count) => (typeof c === "number" ? num(c) : "under 5");
const dayLabel = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const tapsTotal = (s: Summary) => Object.values(s.total.taps).reduce((a, b) => a + b, 0);
const MEDIA_NAMES: Record<string, string> = { tv: "TV", print: "Print", ooh: "Billboards", other: "Other" };
const TAP_NAMES: Record<string, string> = { directions: "Directions", call: "Call", order: "Order", book: "Book", menu: "Menu", website: "Website", buy: "Buy", learn: "Learn", save: "Save" };

function Tile({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="panel p-4">
      <p className="text-[13px] text-mute">{label}</p>
      <p className="mt-1 text-[28px] font-semibold tabular-nums tracking-tight">{value}</p>
      {note && <p className="mt-1 text-[12px] leading-snug text-mute">{note}</p>}
    </div>
  );
}

/** Requests per day: one series, so no legend; the table below it carries the same numbers. */
function DailyBars({ daily }: { daily: { day: string; arrivals: number; taps: number }[] }) {
  const [at, setAt] = useState<number | null>(null);
  const max = Math.max(1, ...daily.map((d) => d.arrivals));
  const top = Math.ceil(max / (max <= 5 ? 1 : max <= 20 ? 5 : max <= 100 ? 20 : Math.pow(10, Math.floor(Math.log10(max))))) * (max <= 5 ? 1 : max <= 20 ? 5 : max <= 100 ? 20 : Math.pow(10, Math.floor(Math.log10(max))));
  const W = 640, H = 180, L = 34, B = 22, T = 8, plotW = W - L - 4, plotH = H - B - T;
  const step = plotW / daily.length, bw = Math.max(2, Math.min(18, step - 2));
  const shown = at != null ? daily[at] : null;
  const labelEvery = Math.ceil(daily.length / 7);
  return (
    <figure className="mt-4">
      <div className="h-5 text-[13px] text-mute" aria-live="polite">{shown ? <><span className="text-white">{dayLabel(shown.day)}</span> · {num(shown.arrivals)} {shown.arrivals === 1 ? "request" : "requests"} · {num(shown.taps)} {shown.taps === 1 ? "tap" : "taps"}</> : "Point at a day for its numbers."}</div>
      <svg viewBox={`0 0 ${W} ${H}`} className="mt-1 w-full" role="img" aria-label={`Requests per day for the last ${daily.length} days. The table below has every number.`} onMouseLeave={() => setAt(null)}>
        {[0, 0.5, 1].map((f) => (
          <g key={f}>
            <line x1={L} x2={W - 4} y1={T + plotH * (1 - f)} y2={T + plotH * (1 - f)} stroke="currentColor" className="text-white/10" strokeWidth="1" />
            <text x={L - 6} y={T + plotH * (1 - f) + 4} textAnchor="end" className="fill-current text-mute" fontSize="11">{num(Math.round(top * f))}</text>
          </g>
        ))}
        {daily.map((d, i) => {
          const h = d.arrivals ? Math.max(2, (d.arrivals / top) * plotH) : 0, x = L + i * step + (step - bw) / 2, y = T + plotH - h, r = Math.min(4, bw / 2, h);
          return (
            <g key={d.day} onMouseEnter={() => setAt(i)} onFocus={() => setAt(i)} onBlur={() => setAt(null)} tabIndex={0} aria-label={`${dayLabel(d.day)}: ${d.arrivals} requests, ${d.taps} taps`} className="outline-none">
              <rect x={L + i * step} y={T} width={step} height={plotH + B} fill="transparent" />
              {h > 0 && <path d={`M${x} ${T + plotH}V${y + r}Q${x} ${y} ${x + r} ${y}H${x + bw - r}Q${x + bw} ${y} ${x + bw} ${y + r}V${T + plotH}Z`} className={at === i ? "fill-white" : "fill-signal"} />}
              {i % labelEvery === 0 && <text x={L + i * step + step / 2} y={H - 6} textAnchor="middle" className="fill-current text-mute" fontSize="11">{dayLabel(d.day)}</text>}
            </g>
          );
        })}
      </svg>
      <figcaption className="mt-1 text-[12px] text-mute">Automated requests and staging simulations are left out.</figcaption>
    </figure>
  );
}

const ZONES: [string, string][] = [["America/Los_Angeles", "Pacific"], ["America/Denver", "Mountain"], ["America/Phoenix", "Arizona"], ["America/Chicago", "Central"], ["America/New_York", "Eastern"], ["America/Anchorage", "Alaska"], ["Pacific/Honolulu", "Hawaii"], ["UTC", "UTC"]];
const one = (n: number) => (Number.isInteger(n) ? num(n) : n.toFixed(1));

function Airings({ id, view, canEdit }: { id: string; view: AiringView; canEdit: boolean }) {
  const upload = useServerFn(uploadAirings), clear = useServerFn(clearAirings);
  const action = useAction<{ added: number; skipped: number; total: number } | null>();
  const [open, setOpen] = useState(false), [text, setText] = useState(""), [zone, setZone] = useState("America/Los_Angeles"), [done, setDone] = useState<string | null>(null), [all, setAll] = useState(false);
  const r = view.report;
  const rows = r ? (all ? r.airings : r.airings.slice(-12)).slice().reverse() : [];
  return (
    <section className="panel mt-8 p-5" aria-label="TV airings">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="text-[17px] font-semibold">After each TV airing</h2>
        {canEdit && <button className="text-[13px] font-medium text-signal underline-offset-4 hover:underline" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Close" : view.count ? "Add to the airing log" : "Upload an airing log"}</button>}
      </div>
      <p className="mt-1 max-w-2xl text-[14px] text-mute">Requests in the 10 minutes after a spot aired, against the usual rate in the hour before, on the placements that name its station. A rise after an airing is consistent with the spot. It is not proof the spot caused it.</p>

      {open && (
        <form className="mt-4 border-t border-white/10 pt-4" onSubmit={(e) => { e.preventDefault(); setDone(null); action.run(() => upload({ data: { id, text, zone } }), (d) => { if (d) { setDone(`${d.added} ${d.added === 1 ? "airing" : "airings"} added${d.skipped ? `, ${d.skipped} already there` : ""}.`); setText(""); } }); }}>
          <label className="label" htmlFor="air-file">Log file (CSV)</label>
          <input id="air-file" type="file" accept=".csv,.txt,text/csv,text/plain" className="block text-[14px] text-mute file:mr-3 file:rounded-lg file:border-0 file:bg-white/10 file:px-3 file:py-2 file:text-white" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setText((await f.text()).slice(0, 200_000)); }} />
          <label className="label mt-4" htmlFor="air-text">Or paste it</label>
          <textarea id="air-text" className="field min-h-32 font-mono text-[13px]" placeholder={"station,airtime,length\nKTLA,2026-12-10 18:05,30\nKABC,12/10/2026 6:35 PM,15"} value={text} onChange={(e) => setText(e.target.value)} />
          <p className="mt-1 text-[13px] text-mute">First row names the columns: station and airtime, and optionally date and length. Match each station to the "Station or network" on a TV placement.</p>
          <label className="label mt-4" htmlFor="air-zone">Time zone of the times in the log</label>
          <select id="air-zone" className="field sm:max-w-xs" value={zone} onChange={(e) => setZone(e.target.value)}>{ZONES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button className="btn" disabled={action.busy || !text.trim()}>{action.busy ? "Reading…" : "Save airings"}</button>
            {view.count > 0 && <button type="button" className="btn-quiet" disabled={action.busy} onClick={() => { if (confirm(`Remove all ${view.count} airings from this campaign? The scan counts are not affected.`)) { setDone(null); action.run(() => clear({ data: { id } }), () => setDone("Airing log removed.")); } }}>Remove the whole log</button>}
          </div>
          <ErrorLine error={action.error} />
          {done && <p role="status" className="mt-2 text-[14px] text-emerald-300">{done}</p>}
        </form>
      )}

      {view.count === 0 && !open && <p className="mt-4 text-[14px] text-mute">No airing log yet. Upload the station's or agency's log to see what followed each spot.</p>}
      {view.count > 0 && !view.available && <p role="status" className="mt-4 text-[14px]">{num(view.count)} airings are saved, but the counts could not be read just now. Reload in a minute.</p>}
      {r && (
        <>
          <div className="mt-5 grid gap-6 md:grid-cols-2">
            {([["By station", "Station", r.byStation.map((g) => ({ name: g.station, ...g }))], ["By daypart", "Daypart", r.byDaypart.map((g) => ({ name: g.daypart, ...g }))]] as const).map(([title, head, groups]) => (
              <div key={title}>
                <h3 className="text-[15px] font-semibold">{title}</h3>
                <table className="mt-2 w-full text-left text-[14px]">
                  <thead className="text-[13px] text-mute"><tr><th className="py-1 font-medium">{head}</th><th className="py-1 text-right font-medium">Airings</th><th className="py-1 text-right font-medium">Requests after</th><th className="py-1 text-right font-medium">Above usual</th></tr></thead>
                  <tbody>{groups.map((g) => <tr key={g.name} className="border-t border-white/10"><td className="py-1.5">{g.name}</td><td className="py-1.5 text-right tabular-nums">{num(g.airings)}{g.judged < g.airings && <span className="text-mute"> ({num(g.judged)} compared)</span>}</td><td className="py-1.5 text-right tabular-nums">{num(g.after)}</td><td className="py-1.5 text-right tabular-nums">{g.judged ? `+${one(g.lift)}` : "n/a"}</td></tr>)}</tbody>
                </table>
              </div>
            ))}
          </div>
          <h3 className="mt-6 text-[15px] font-semibold">Each airing</h3>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full min-w-[560px] text-left text-[14px]">
              <thead className="text-[13px] text-mute"><tr><th className="py-1 font-medium">Aired (log's time zone)</th><th className="py-1 font-medium">Station</th><th className="py-1 text-right font-medium">Requests after</th><th className="py-1 text-right font-medium">Usual for 10 min</th><th className="py-1 text-right font-medium">Above usual</th></tr></thead>
              <tbody>
                {rows.map((a) => (
                  <tr key={`${a.station}-${a.airedAt}`} className="border-t border-white/10 align-top">
                    <td className="py-1.5">{a.local}{a.spotSeconds ? <span className="text-mute"> · :{a.spotSeconds}</span> : null}</td>
                    <td className="py-1.5">{a.station}</td>
                    {a.note && a.lift == null ? <td colSpan={3} className="py-1.5 text-right text-[13px] text-mute">{a.note}</td> : <><td className="py-1.5 text-right tabular-nums">{num(a.after)}</td><td className="py-1.5 text-right tabular-nums">{a.expected == null ? "n/a" : one(a.expected)}</td><td className="py-1.5 text-right tabular-nums">{a.lift == null ? "n/a" : `+${one(a.lift)}`}</td></>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {r.airings.length > 12 && <button className="mt-3 text-[13px] font-medium text-signal underline-offset-4 hover:underline" onClick={() => setAll(!all)}>{all ? "Show the latest 12" : `Show all ${num(r.airings.length)}`}</button>}
          <p className="mt-3 text-[12px] text-mute">Per-minute counts are kept for 35 days and leave out automated requests. An airing is not compared when counting began too close to it, when it has not finished, or when the same station aired the spot in the hour before.</p>
        </>
      )}
    </section>
  );
}

function ResultsPage() {
  const data = Route.useLoaderData();
  const { id } = Route.useParams();
  const navigate = useNavigate({ from: Route.fullPath });
  const [table, setTable] = useState(false);
  const search = Route.useSearch();
  // The first visit has no zone in the address: use the browser's, once.
  useEffect(() => {
    if (search.tz) return;
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (tz && tz !== "UTC") navigate({ search: (prev) => ({ ...prev, tz }), replace: true });
  }, [search.tz]);
  const zoneChoices = [...new Set([data.zone, ...ZONES.map(([v]) => v)])];
  const t = data.total.total, ex = data.total.excluded;
  const arrivals = t.qrPathArrivals + t.descriptionClicks;
  const taps = Object.entries(t.taps).sort((a, b) => b[1] - a[1]);
  const nothing = data.available && arrivals === 0 && tapsTotal(data.total) === 0;

  return (
    <Shell account={data.account.name} crumbs={[{ label: "Campaigns", to: "/app" }, { label: data.campaign.name, to: "/app/c/$id", params: { id } }, { label: "Results" }]}>
      <p className="eyebrow">Results</p>
      <div className="mt-2 flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-[30px] font-semibold tracking-tight">{data.campaign.name}</h1>
        <div role="group" aria-label="Time range" className="flex rounded-lg border border-white/10 p-0.5 text-[13px]">
          {WINDOWS.map((w) => (
            <button key={w} aria-pressed={data.days === w} className={`min-h-9 rounded-md px-3 ${data.days === w ? "bg-white/10 text-white" : "text-mute hover:text-white"}`} onClick={() => navigate({ search: (prev) => ({ ...prev, days: w }) })}>Last {w} days</button>
          ))}
        </div>
      </div>

      {!data.available && (
        <p role="status" className="panel mt-6 border-amber-400/30 p-4 text-[14px]">The counts could not be read just now, so no numbers are shown. Nothing is lost: scans are still being counted. Reload in a minute.</p>
      )}

      {data.available && (
        <>
          <section aria-label="Totals" className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Tile label="Requests from codes" value={num(t.qrPathArrivals)} note={METRIC_NOTES.arrivals} />
            <Tile label="Description link clicks" value={num(t.descriptionClicks)} note="Page requests that came through a moment's description link." />
            <Tile label="Taps on a button" value={num(tapsTotal(data.total))} note={METRIC_NOTES.taps} />
            <Tile label="Confirmed outcomes" value={num(t.netOutcomes)} note={data.total.sandboxOutcomes > 0 ? METRIC_NOTES.sandbox : METRIC_NOTES.outcomes} />
          </section>

          {nothing ? (
            <p className="panel mt-6 p-5 text-[14px] text-mute">No requests in the last {data.days} days. Counting started when this screen was released, so earlier scans are not shown here.</p>
          ) : (
            <section className="panel mt-6 p-5">
              <div className="flex flex-wrap items-baseline justify-between gap-3">
                <h2 className="text-[17px] font-semibold">Requests per day</h2>
                <button className="text-[13px] font-medium text-signal underline-offset-4 hover:underline" aria-expanded={table} onClick={() => setTable(!table)}>{table ? "Hide the table" : "Show as a table"}</button>
              </div>
              <DailyBars daily={data.daily} />
              <label className="mt-2 flex flex-wrap items-center gap-2 text-[13px] text-mute">Days are counted in
                <select aria-label="Time zone for days" className="rounded-md border border-white/10 bg-ink px-2 py-1 text-white" value={data.zone} onChange={(e) => navigate({ search: (prev) => ({ ...prev, tz: e.target.value }) })}>
                  {zoneChoices.map((z) => <option key={z} value={z}>{ZONES.find(([v]) => v === z)?.[1] ?? z.replace(/_/g, " ")}{z !== "UTC" && ZONES.some(([v]) => v === z) ? " time" : ""}</option>)}
                </select>
              </label>
              {table && (
                <div className="mt-4 max-h-72 overflow-auto">
                  <table className="w-full text-left text-[13px]">
                    <thead className="text-mute"><tr><th className="py-1 font-medium">Day</th><th className="py-1 text-right font-medium">Requests</th><th className="py-1 text-right font-medium">Taps</th></tr></thead>
                    <tbody>{data.daily.slice().reverse().map((d) => <tr key={d.day} className="border-t border-white/5"><td className="py-1">{dayLabel(d.day)}</td><td className="py-1 text-right tabular-nums">{num(d.arrivals)}</td><td className="py-1 text-right tabular-nums">{num(d.taps)}</td></tr>)}</tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {data.moments.length > 0 && (
            <section className="mt-8">
              <h2 className="text-[17px] font-semibold">By moment</h2>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full min-w-[560px] text-left text-[14px]">
                  <thead className="text-[13px] text-mute"><tr><th className="py-2 font-medium">Moment</th><th className="py-2 text-right font-medium">On-video code</th><th className="py-2 text-right font-medium">Description link</th><th className="py-2 text-right font-medium">City changed</th><th className="py-2 text-right font-medium">Taps</th><th className="py-2 text-right font-medium">Outcomes</th></tr></thead>
                  <tbody>
                    {data.moments.map((m) => (
                      <tr key={m.id} className="border-t border-white/10">
                        <td className="py-2"><Link to="/app/m/$id" params={{ id: m.id }} className="hover:underline">{m.label}</Link>{!m.published && <span className="ml-2 text-[12px] text-mute">not published</span>}</td>
                        <td className="py-2 text-right tabular-nums">{num(m.summary.total.qrPathArrivals)}</td>
                        <td className="py-2 text-right tabular-nums">{num(m.summary.total.descriptionClicks)}</td>
                        <td className="py-2 text-right tabular-nums">{num(m.summary.total.locationCorrections)}</td>
                        <td className="py-2 text-right tabular-nums">{num(tapsTotal(m.summary))}</td>
                        <td className="py-2 text-right tabular-nums">{num(m.summary.total.netOutcomes)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {data.placements.length > 0 && (
            <section className="mt-8">
              <h2 className="text-[17px] font-semibold">By placement</h2>
              <ul className="mt-3 divide-y divide-white/10 border-y border-white/10">
                {data.placements.slice().sort((a, b) => b.arrivals - a.arrivals).map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-3 py-2.5 text-[14px]">
                    <span><Link to="/app/p/$id" params={{ id: p.id }} className="hover:underline">{p.name}</Link> <span className="ml-1 font-mono text-[12px] text-mute">{p.code}</span></span>
                    <span className="tabular-nums">{num(p.arrivals)} {p.arrivals === 1 ? "request" : "requests"}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {data.groups.length > 0 && (
            <div className="mt-8 grid gap-6 md:grid-cols-2">
              {data.groups.map((g) => (
                <section key={`${g.media}-${g.key}`}>
                  <h2 className="text-[17px] font-semibold">{MEDIA_NAMES[g.media] ?? g.media}: by {g.label.toLowerCase()}</h2>
                  <table className="mt-2 w-full text-left text-[14px]">
                    <thead className="text-[13px] text-mute"><tr><th className="py-1 font-medium">{g.label}</th><th className="py-1 text-right font-medium">Placements</th><th className="py-1 text-right font-medium">Requests</th></tr></thead>
                    <tbody>{g.rows.map((r) => <tr key={r.value} className="border-t border-white/10"><td className={r.value === "Not set" ? "py-1.5 text-mute" : "py-1.5"}>{r.value}</td><td className="py-1.5 text-right tabular-nums">{num(r.placements)}</td><td className="py-1.5 text-right tabular-nums">{num(r.arrivals)}</td></tr>)}</tbody>
                  </table>
                </section>
              ))}
            </div>
          )}

          {data.faces.length > 0 && <BillboardFaces faces={data.faces} />}

          {(data.hasTv || data.airings.count > 0) && <Airings id={id} view={data.airings} canEdit={data.role !== "viewer"} />}

          <div className="mt-8 grid gap-6 md:grid-cols-2">
            {data.total.byCity.length > 0 && (
              <section>
                <h2 className="text-[17px] font-semibold">By city</h2>
                <p className="mt-1 text-[13px] text-mute">The area each result was shown for. Counts under 5 are not shown exactly.</p>
                <table className="mt-2 w-full text-left text-[14px]">
                  <thead className="text-[13px] text-mute"><tr><th className="py-1 font-medium">City</th><th className="py-1 text-right font-medium">Requests</th><th className="py-1 text-right font-medium">Taps</th></tr></thead>
                  <tbody>{data.total.byCity.map((c) => <tr key={c.market} className="border-t border-white/10"><td className={c.market === "unknown" ? "py-1.5" : "py-1.5 capitalize"}>{c.market === "unknown" ? "Not local or unknown" : c.market.replace(/-/g, " ")}</td><td className="py-1.5 text-right tabular-nums">{count(c.arrivals)}</td><td className="py-1.5 text-right tabular-nums">{count(c.taps)}</td></tr>)}</tbody>
                </table>
              </section>
            )}
            {taps.length > 0 && (
              <section>
                <h2 className="text-[17px] font-semibold">Taps by button</h2>
                <p className="mt-1 text-[13px] text-mute">{METRIC_NOTES.taps}</p>
                <table className="mt-2 w-full text-left text-[14px]">
                  <tbody>{taps.map(([k, n]) => <tr key={k} className="border-t border-white/10"><td className="py-1.5">{TAP_NAMES[k] ?? k}</td><td className="py-1.5 text-right tabular-nums">{num(n)}</td></tr>)}</tbody>
                </table>
              </section>
            )}
          </div>

          <p className="mt-8 text-[13px] text-mute">Left out of every number above: {num(ex.bots)} automated {ex.bots === 1 ? "request" : "requests"} (link checkers, previews) and {num(ex.previews)} staging {ex.previews === 1 ? "simulation" : "simulations"}. A request is counted each time a page is asked for, so one person reloading counts again.</p>
        </>
      )}
    </Shell>
  );
}
