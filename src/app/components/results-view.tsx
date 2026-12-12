import { Link } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
import type { CampaignResults } from "../../lib/service";
import { METRIC_NOTES, type Count, type Summary } from "../../lib/metrics";
import { BillboardFaces } from "./faces";

export const WINDOWS = [7, 28, 90] as const;
export const num = (n: number) => n.toLocaleString("en-US");
const count = (c: Count) => (typeof c === "number" ? num(c) : "under 5");
const dayLabel = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const tapsTotal = (s: Summary) => Object.values(s.total.taps).reduce((a, b) => a + b, 0);
const MEDIA_NAMES: Record<string, string> = { tv: "TV", print: "Print", ooh: "Billboards", other: "Other" };
const TAP_NAMES: Record<string, string> = { directions: "Directions", call: "Call", order: "Order", book: "Book", menu: "Menu", website: "Website", buy: "Buy", learn: "Learn", save: "Save or share", tickets: "Get tickets", watch: "Watch", app: "App store", redeem: "Marked used at the counter" };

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
      <div className="h-5 text-[13px] text-mute print:hidden" aria-live="polite">{shown ? <><span className="text-white">{dayLabel(shown.day)}</span> · {num(shown.arrivals)} {shown.arrivals === 1 ? "request" : "requests"} · {num(shown.taps)} {shown.taps === 1 ? "tap" : "taps"}</> : "Point at a day for its numbers."}</div>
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

export const ZONES: [string, string][] = [["America/Los_Angeles", "Pacific"], ["America/Denver", "Mountain"], ["America/Phoenix", "Arizona"], ["America/Chicago", "Central"], ["America/New_York", "Eastern"], ["America/Anchorage", "Alaska"], ["Pacific/Honolulu", "Hawaii"], ["UTC", "UTC"]];

/**
 * A campaign's results, read-only. The dashboard shows it with links into the
 * campaign; a shared report link shows the same thing with none.
 */
const zoneName = (z: string) => { const known = ZONES.find(([v]) => v === z)?.[1]; return known ? (z === "UTC" ? known : `${known} time`) : z.replace(/_/g, " "); };

export function ResultsView({ data, name, eyebrow, links, onDays, onZone, children }: {
  data: CampaignResults; name: string; eyebrow: string; links: boolean;
  onDays: (days: number) => void; onZone: (zone: string) => void; children?: ReactNode;
}) {
  const [table, setTable] = useState(false);
  const zoneChoices = [...new Set([data.zone, ...ZONES.map(([v]) => v)])];
  const t = data.total.total, ex = data.total.excluded;
  const arrivals = t.qrPathArrivals + t.descriptionClicks;
  const taps = Object.entries(t.taps).sort((a, b) => b[1] - a[1]);
  const nothing = data.available && arrivals === 0 && tapsTotal(data.total) === 0;
  return (
    <>
      <p className="eyebrow">{eyebrow}</p>
      <div className="mt-2 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[30px] font-semibold tracking-tight">{name}</h1>
          <p className="mt-1 hidden text-[13px] text-mute print:block">Last {data.days} days · days counted in {zoneName(data.zone)} · made {new Date().toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" })}</p>
        </div>
        <button className="btn-quiet order-last min-h-9 px-3 text-[13px]" onClick={() => window.print()}>Save as PDF</button>
        <div role="group" aria-label="Time range" className="flex rounded-lg border border-white/10 p-0.5 text-[13px] print:hidden">
          {WINDOWS.map((w) => (
            <button key={w} aria-pressed={data.days === w} className={`min-h-9 rounded-md px-3 ${data.days === w ? "bg-white/10 text-white" : "text-mute hover:text-white"}`} onClick={() => onDays(w)}>Last {w} days</button>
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
              <label className="mt-2 flex flex-wrap items-center gap-2 text-[13px] text-mute print:hidden">Days are counted in
                <select aria-label="Time zone for days" className="rounded-md border border-white/10 bg-ink px-2 py-1 text-white" value={data.zone} onChange={(e) => onZone(e.target.value)}>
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
                        <td className="py-2">{links ? <Link to="/app/m/$id" params={{ id: m.id }} className="hover:underline">{m.label}</Link> : m.label}{!m.published && <span className="ml-2 text-[12px] text-mute">not published</span>}</td>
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
                    <span>{links ? <Link to="/app/p/$id" params={{ id: p.id }} className="hover:underline">{p.name}</Link> : p.name} <span className="ml-1 font-mono text-[12px] text-mute">{p.code}</span></span>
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

          {data.faces.length > 0 && <BillboardFaces faces={data.faces} links={links} />}

          {children}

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
    </>
  );
}
