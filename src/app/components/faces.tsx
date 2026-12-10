import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { layoutPoints, scaleBar } from "../../lib/geo";

export interface Face { id: string; name: string; operator: string; location: string; lat: number | null; lng: number | null; arrivals: number }
const num = (n: number) => n.toLocaleString("en-US");
const requests = (n: number) => `${num(n)} ${n === 1 ? "request" : "requests"}`;

/** Faces drawn where they stand, north up, sized by requests. Positions only: no base map and no outside request. */
function FacePlot({ faces }: { faces: (Face & { lat: number; lng: number })[] }) {
  const [at, setAt] = useState<string | null>(null);
  const W = 640, H = 320, PAD = 36;
  const { xy, kmPerPx } = layoutPoints(faces, W, H, PAD);
  const max = Math.max(1, ...faces.map((f) => f.arrivals));
  const radius = (n: number) => (n ? 5 + 13 * Math.sqrt(n / max) : 5);
  const bar = scaleBar(kmPerPx, 140, "mi");
  // Largest first so a small dot is never hidden under a large one.
  const order = faces.map((f, i) => ({ f, p: xy[i]! })).sort((a, b) => b.f.arrivals - a.f.arrivals);
  const shown = order.find((o) => o.f.id === at)?.f;
  return (
    <figure className="mt-3">
      <div className="min-h-5 text-[13px] text-mute" aria-live="polite">{shown ? <><span className="text-white">{shown.name}</span> · {requests(shown.arrivals)}{shown.location ? ` · ${shown.location}` : ""}</> : "Point at a face for its numbers. Larger dot, more requests; a ring means none yet."}</div>
      <svg viewBox={`0 0 ${W} ${H}`} className="mt-1 w-full rounded-xl border border-line bg-panel" role="img" aria-label={`${faces.length} billboard faces by position, sized by requests. The table below has every number.`} onMouseLeave={() => setAt(null)}>
        {order.map(({ f, p }) => {
          const r = radius(f.arrivals), on = at === f.id;
          return (
            <g key={f.id} tabIndex={0} className="outline-none" aria-label={`${f.name}: ${requests(f.arrivals)}`} onMouseEnter={() => setAt(f.id)} onFocus={() => setAt(f.id)} onBlur={() => setAt(null)}>
              <circle cx={p.x} cy={p.y} r={Math.max(r + 6, 14)} fill="transparent" />
              {f.arrivals > 0
                ? <circle cx={p.x} cy={p.y} r={r} className={on ? "fill-white" : "fill-signal"} stroke="var(--color-panel)" strokeWidth="2" />
                : <circle cx={p.x} cy={p.y} r={r} fill="var(--color-panel)" className={on ? "stroke-white" : "stroke-mute"} strokeWidth="2" />}
            </g>
          );
        })}
        <g className="text-mute" fontSize="11">
          <line x1={PAD / 2} x2={PAD / 2 + bar.px} y1={H - 14} y2={H - 14} stroke="currentColor" strokeWidth="2" />
          <text x={PAD / 2 + bar.px + 6} y={H - 10} className="fill-current">{bar.label}</text>
          <text x={W - PAD / 2} y={20} textAnchor="end" className="fill-current">North ↑</text>
        </g>
      </svg>
      <figcaption className="mt-1 text-[12px] text-mute">Positions only, with no streets or base map. Automated requests are left out.</figcaption>
    </figure>
  );
}

export function BillboardFaces({ faces, links = true }: { faces: Face[]; links?: boolean }) {
  const placed = faces.filter((f): f is Face & { lat: number; lng: number } => f.lat != null && f.lng != null);
  const missing = faces.length - placed.length;
  return (
    <section className="mt-8" id="billboard-faces">
      <h2 className="text-[17px] font-semibold">Billboard faces</h2>
      {placed.length >= 2 && <FacePlot faces={placed} />}
      {missing > 0 && <p className="mt-2 text-[13px] text-mute">{missing === faces.length ? "No face has a position yet." : `${missing} of ${faces.length} faces have no position.`} Add "Latitude, longitude" to a placement to place it here.</p>}
      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-left text-[14px]">
          <thead className="text-[13px] text-mute"><tr><th className="py-1 font-medium">Face</th><th className="py-1 font-medium">Location</th><th className="py-1 text-right font-medium">Requests</th><th className="py-1 pl-4 font-medium">Position</th></tr></thead>
          <tbody>
            {faces.map((f) => (
              <tr key={f.id} className="border-t border-white/10">
                <td className="py-1.5 pr-3">{links ? <Link to="/app/p/$id" params={{ id: f.id }} className="hover:underline">{f.name}</Link> : f.name}{f.operator && <span className="ml-2 text-[12px] text-mute">{f.operator}</span>}</td>
                <td className={f.location ? "py-1.5 pr-3" : "py-1.5 pr-3 text-mute"}>{f.location || "Not set"}</td>
                <td className="py-1.5 text-right tabular-nums">{num(f.arrivals)}</td>
                <td className="py-1.5 pl-4">{f.lat != null && f.lng != null ? <a className="text-signal hover:underline" href={`https://www.google.com/maps?q=${f.lat},${f.lng}`} target="_blank" rel="noreferrer noopener">Open in Maps<span className="sr-only"> (opens a new tab)</span></a> : <span className="text-mute">Not set</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
