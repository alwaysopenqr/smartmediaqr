import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState, type FormEvent } from "react";
import { DestinationEditor, ErrorLine, Shell, useAction } from "../../components/ui";
import { createCampaign, getCampaigns } from "../../server/fns";

export const Route = createFileRoute("/app/")({ loader: () => getCampaigns(), component: Campaigns });

function Campaigns() {
  const { account, role, campaigns } = Route.useLoaderData();
  const canEdit = role !== "viewer";
  const create = useServerFn(createCampaign);
  const action = useAction<string>();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  function submit(e: FormEvent) {
    e.preventDefault();
    void action.run(() => create({ data: { name } }), (id) => navigate({ to: "/app/c/$id", params: { id } }));
  }
  return (
    <Shell account={account.name}>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">Campaigns</p>
          <h1 className="mt-2 text-[30px] font-semibold tracking-tight">{campaigns.length ? "Your campaigns" : "Start your first campaign"}</h1>
        </div>
      </div>

      {canEdit && (
        <form onSubmit={submit} className="panel mt-6 p-5">
          <label className="label" htmlFor="campaign-name">New campaign</label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input id="campaign-name" className="field" placeholder="Spring sale 2027" value={name} onChange={(e) => setName(e.target.value)} />
            <button className="btn shrink-0" disabled={action.busy || !name.trim()}>{action.busy ? "Creating…" : "Create campaign"}</button>
          </div>
          {!campaigns.length && <p className="mt-3 text-[14px] text-mute">A campaign holds your placements: each TV spot, magazine page or billboard gets its own code.</p>}
          <ErrorLine error={action.error} />
        </form>
      )}

      {campaigns.length > 0 && (
        <ul className="mt-6 grid gap-3 sm:grid-cols-2">
          {campaigns.map((c) => (
            <li key={c.id}>
              <Link to="/app/c/$id" params={{ id: c.id }} className="panel block p-5 transition hover:border-mute">
                <span className="block text-[18px] font-semibold">{c.name}</span>
                <span className="mt-1 block text-[14px] text-mute">{c.placement_count} {c.placement_count === 1 ? "placement" : "placements"}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      <section className="panel mt-10 p-5">
        <h2 className="text-[17px] font-semibold">Account default</h2>
        <p className="mb-4 mt-1 text-[14px] text-mute">Where a scan goes when neither the placement nor its campaign has a destination. A code never opens a dead page.</p>
        <DestinationEditor scope="account" current={account.default_destination} clearLabel="Remove the account default" canEdit={canEdit} />
      </section>
    </Shell>
  );
}
