import { useState } from "react";
import type { AiringView } from "../../lib/service";
import { num } from "./results-view";

const one = (n: number) => (Number.isInteger(n) ? num(n) : n.toFixed(1));

/** What followed each TV airing. Read-only: the dashboard and the shared report both show exactly this. */
export function AiringLift({ view }: { view: AiringView }) {
  const [all, setAll] = useState(false);
  const r = view.report;
  const rows = r ? (all ? r.airings : r.airings.slice(-12)).slice().reverse() : [];
  return (
    <>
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
    </>
  );
}
