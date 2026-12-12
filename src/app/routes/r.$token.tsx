import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { ResultsView, WINDOWS } from "../components/results-view";
import { AiringLift } from "../components/airing-lift";
import { getSharedReport } from "../server/fns";

/** A read-only report, opened from a shared link. No sign-in; the link is the permission. */
export const Route = createFileRoute("/r/$token")({
  validateSearch: (s: Record<string, unknown>): { days: number; tz?: string } => ({ days: WINDOWS.includes(Number(s.days) as never) ? Number(s.days) : 28, ...(typeof s.tz === "string" && /^[A-Za-z0-9_+\/-]{3,40}$/.test(s.tz) ? { tz: s.tz } : {}) }),
  loaderDeps: ({ search }) => ({ days: search.days, tz: search.tz }),
  loader: ({ params, deps }) => getSharedReport({ data: { token: params.token, days: deps.days, tz: deps.tz ?? "UTC" } }),
  // The address holds the permission: keep it out of referrers and search engines.
  head: () => ({ meta: [{ title: "Report · SmartMediaQR" }, { name: "robots", content: "noindex, nofollow" }, { name: "referrer", content: "no-referrer" }] }),
  notFoundComponent: Gone,
  component: SharedReport,
});

function Gone() {
  return (
    <main className="mx-auto max-w-xl px-5 py-24 text-center">
      <h1 className="text-[26px] font-semibold tracking-tight">This report link is no longer on</h1>
      <p className="mt-3 text-[15px] text-mute">Ask the person who sent it for a new link.</p>
    </main>
  );
}

function SharedReport() {
  const data = Route.useLoaderData();
  const navigate = useNavigate({ from: Route.fullPath });
  const search = Route.useSearch();
  useEffect(() => {
    if (search.tz) return;
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (tz && tz !== "UTC") navigate({ search: (prev) => ({ ...prev, tz }), replace: true });
  }, [search.tz]);
  return (
    <main className="mx-auto max-w-5xl px-5 py-10">
      <ResultsView data={data.results} name={data.name} eyebrow="Report" links={false}
        onDays={(days) => navigate({ search: (prev) => ({ ...prev, days }) })} onZone={(tz) => navigate({ search: (prev) => ({ ...prev, tz }) })} />
      {data.airings.count > 0 && (
        <section id="report-airings" className="panel mt-8 p-5" aria-label="TV airings">
          <h2 className="text-[17px] font-semibold">After each TV airing</h2>
          <p className="mt-1 max-w-2xl text-[14px] text-mute">Requests in the 10 minutes after a spot aired, against the usual rate in the hour before, on the placements that name its station. A rise after an airing is consistent with the spot. It is not proof the spot caused it.</p>
          <AiringLift view={data.airings} />
        </section>
      )}
      <p className="mt-10 text-[12px] text-mute">Read-only report from SmartMediaQR.</p>
    </main>
  );
}
