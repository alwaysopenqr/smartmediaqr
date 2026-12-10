import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { ResultsView, WINDOWS, ZONES, num } from "../../components/results-view";
import { ErrorLine, Shell, useAction } from "../../components/ui";
import type { AiringView } from "../../../lib/service";
import { clearAirings, createReportLink, deleteReportLink, getResults, uploadAirings } from "../../server/fns";

export const Route = createFileRoute("/app/r/$id")({
  validateSearch: (s: Record<string, unknown>): { days: number; tz?: string } => ({ days: WINDOWS.includes(Number(s.days) as never) ? Number(s.days) : 28, ...(typeof s.tz === "string" && /^[A-Za-z0-9_+\/-]{3,40}$/.test(s.tz) ? { tz: s.tz } : {}) }),
  loaderDeps: ({ search }) => ({ days: search.days, tz: search.tz }),
  loader: ({ params, deps }) => getResults({ data: { id: params.id, days: deps.days, tz: deps.tz ?? "UTC" } }),
  component: ResultsPage,
});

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

/** One read-only link to this report, for a client or colleague with no account. */
function ShareReport({ id, share, canEdit }: { id: string; share: { token: string; createdAt: string } | null; canEdit: boolean }) {
  const create = useServerFn(createReportLink), remove = useServerFn(deleteReportLink);
  const action = useAction<unknown>();
  const [copied, setCopied] = useState(false);
  const url = share && typeof window !== "undefined" ? `${window.location.origin}/r/${share.token}` : share ? `/r/${share.token}` : "";
  async function copy() {
    try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 2500); } catch { setCopied(false); }
  }
  if (!share && !canEdit) return null;
  return (
    <section id="share-report" className="panel mt-8 p-5 print:hidden">
      <h2 className="text-[17px] font-semibold">Share this report</h2>
      {share ? (
        <>
          <p className="mt-1 text-[14px] text-mute">Anyone with this link sees these results, and nothing else in your account. They cannot change anything.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <input id="share-url" readOnly aria-label="Report link" className="field min-w-0 flex-1 font-mono text-[13px]" value={url} onFocus={(e) => e.currentTarget.select()} />
            <button className="btn" onClick={copy}>{copied ? "Copied" : "Copy link"}</button>
          </div>
          {canEdit && <button className="mt-3 text-[13px] text-mute underline underline-offset-4 hover:text-white" disabled={action.busy} onClick={() => action.run(() => remove({ data: { id } }))}>Turn the link off</button>}
        </>
      ) : (
        <>
          <p className="mt-1 text-[14px] text-mute">Make one link that shows these results to a client or colleague. No account needed, and you can turn it off any time.</p>
          <button className="btn mt-3" disabled={action.busy} onClick={() => action.run(() => create({ data: { id } }))}>{action.busy ? "Making…" : "Make a report link"}</button>
        </>
      )}
      <ErrorLine error={action.error} />
    </section>
  );
}

function ResultsPage() {
  const data = Route.useLoaderData();
  const { id } = Route.useParams();
  const navigate = useNavigate({ from: Route.fullPath });
  const search = Route.useSearch();
  // The first visit has no zone in the address: use the browser's, once.
  useEffect(() => {
    if (search.tz) return;
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (tz && tz !== "UTC") navigate({ search: (prev) => ({ ...prev, tz }), replace: true });
  }, [search.tz]);
  return (
    <Shell account={data.account.name} crumbs={[{ label: "Campaigns", to: "/app" }, { label: data.campaign.name, to: "/app/c/$id", params: { id } }, { label: "Results" }]}>
      <ResultsView data={data} name={data.campaign.name} eyebrow="Results" links
        onDays={(days) => navigate({ search: (prev) => ({ ...prev, days }) })} onZone={(tz) => navigate({ search: (prev) => ({ ...prev, tz }) })}>
        {(data.hasTv || data.airings.count > 0) && <Airings id={id} view={data.airings} canEdit={data.role !== "viewer"} />}
      </ResultsView>
      <ShareReport id={id} share={data.share} canEdit={data.role !== "viewer"} />
    </Shell>
  );
}
