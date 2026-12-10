import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { marketById } from "../../../moments/markets";
import { ErrorLine, Shell, useAction } from "../../components/ui";
import { getReview, reviewEntry, seedDemo } from "../../server/fns";

export const Route = createFileRoute("/app/review")({ loader: () => getReview(), component: ReviewPage });

function ReviewPage() {
  const { account, pending, approved } = Route.useLoaderData();
  const decide = useServerFn(reviewEntry), seed = useServerFn(seedDemo);
  const action = useAction<null>(), seeding = useAction<number>();
  const [seeded, setSeeded] = useState<number | null>(null);
  const where = (m: string | null) => (m ? marketById(m)?.name ?? m : "Everywhere");
  return (
    <Shell account={account.name} crumbs={[{ label: "Campaigns", to: "/app" }, { label: "Index review" }]}>
      <p className="eyebrow">Reviewed index</p>
      <h1 className="mt-2 text-[30px] font-semibold tracking-tight">Index review</h1>
      <p className="mt-2 max-w-2xl text-[15px] text-mute">Only approved entries can appear on a page. Approve an entry when its source shows this exact item at this exact place. Approval changes no live page: each creator publishes when ready.</p>

      <section className="mt-8">
        <h2 className="text-[17px] font-semibold">Waiting for review ({pending.length})</h2>
        {pending.length === 0 ? <p className="mt-2 text-[14px] text-mute">Nothing is waiting.</p> : (
          <ul className="mt-3 grid gap-2">
            {pending.map((e) => (
              <li key={e.id} className="panel flex flex-wrap items-center justify-between gap-4 px-5 py-4">
                <div className="min-w-0 text-[14px]">
                  <p className="font-semibold text-white">{e.result.name}{e.result.branch ? `, ${e.result.branch}` : ""} <span className="font-normal text-mute">· {where(e.market)}</span></p>
                  <p className="text-mute">Subject “{e.subject}”{e.aliases.length ? ` (also ${e.aliases.join(", ")})` : ""} · item “{e.result.item.name}”</p>
                  <p className="text-mute">Source: {e.result.source} · checked {e.result.verifiedOn}{e.result.actions.site ? <> · <a className="break-all underline" href={e.result.actions.site} target="_blank" rel="noreferrer noopener">{e.result.actions.site}</a></> : null}</p>
                </div>
                <div className="flex gap-2">
                  <button className="btn" disabled={action.busy} onClick={() => action.run(() => decide({ data: { id: e.id, decision: "approved" } }))}>Approve</button>
                  <button className="btn-quiet" disabled={action.busy} onClick={() => action.run(() => decide({ data: { id: e.id, decision: "rejected" } }))}>Reject</button>
                </div>
              </li>
            ))}
          </ul>
        )}
        <ErrorLine error={action.error} />
      </section>

      <section className="mt-10">
        <h2 className="text-[17px] font-semibold">Approved ({approved.length})</h2>
        <ul className="mt-3 grid gap-1.5 text-[14px]">
          {approved.map((e) => (
            <li key={e.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 border-b border-line py-2">
              <span><span className="font-medium text-white">{e.result.name}</span> · {e.result.item.name} <span className="text-mute">· “{e.subject}” · {where(e.market)}{e.result.synthetic ? " · sample" : ""}</span></span>
              <button className="text-[13px] text-mute underline-offset-4 hover:text-white hover:underline" disabled={action.busy} onClick={() => action.run(() => decide({ data: { id: e.id, decision: "rejected" } }))}>Withdraw</button>
            </li>
          ))}
        </ul>
      </section>

      <section className="panel mt-10 p-5">
        <h2 className="text-[17px] font-semibold">Demo data</h2>
        <p className="mt-1 text-[14px] text-mute">Loads the three demos (soup dumplings in four cities, the Rome to Florence leg, the shelf build) as approved entries. Every business in them is invented and labelled as a sample on the page.</p>
        <button className="btn-quiet mt-3" disabled={seeding.busy} onClick={() => seeding.run(() => seed(), (n) => setSeeded(n))}>{seeding.busy ? "Loading…" : "Load demo entries"}</button>
        {seeded != null && <p className="mt-2 text-[13px] text-emerald-300" role="status">{seeded === 0 ? "Already loaded." : `Added ${seeded} sample entries.`}</p>}
        <ErrorLine error={seeding.error} />
      </section>
    </Shell>
  );
}
