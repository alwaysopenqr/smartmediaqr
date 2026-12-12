import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState, type FormEvent } from "react";
import { QuickStart } from "../../components/quick-start";
import { Team } from "../../components/team";
import { Workspaces } from "../../components/workspaces";
import { DestinationEditor, ErrorLine, Shell, useAction } from "../../components/ui";
import { createCampaign, createToken, getCampaigns, revokeToken } from "../../server/fns";

export const Route = createFileRoute("/app/")({ loader: () => getCampaigns(), component: Campaigns });

function Campaigns() {
  const { account, role, campaigns, workspaces, entries, team, tokens, apiBase } = Route.useLoaderData();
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
          <h1 className="mt-2 text-[30px] font-semibold tracking-tight">{campaigns.length ? "Your campaigns" : "Start here"}</h1>
        </div>
      </div>

      {entries.length > 0 && (
        <section id="new-entries" className="panel mt-6 border-signal/50 p-5" aria-label="New contact form entries">
          <h2 className="text-[17px] font-semibold">{entries.reduce((n, e) => n + e.count, 0) === 1 ? "1 new contact form entry" : `${entries.reduce((n, e) => n + e.count, 0)} new contact form entries`}</h2>
          <p className="mt-1 text-[14px] text-mute">Sent in the last 7 days. Open a code to see who and reply.</p>
          <ul className="mt-3 grid gap-1.5">
            {entries.map((e) => (
              <li key={e.placementId}>
                <Link to="/app/p/$id" params={{ id: e.placementId }} hash="leads" className="flex min-h-11 flex-wrap items-center justify-between gap-x-6 gap-y-1 border-b border-line py-2 text-[15px] hover:text-white">
                  <span className="font-medium text-white">{e.name}</span>
                  <span className="text-mute">{e.count} {e.count === 1 ? "entry" : "entries"} · latest {new Date(e.latest).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {canEdit && <QuickStart first={!campaigns.length} />}

      {canEdit && (
        <form onSubmit={submit} className="panel mt-6 p-5">
          <label className="label" htmlFor="campaign-name">{campaigns.length ? "New campaign" : "Or set up a campaign yourself"}</label>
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

      <Workspaces list={workspaces} />
      {team && <Team invites={team} workspace={account.name} />}

      <section className="panel mt-10 p-5">
        <h2 className="text-[17px] font-semibold">Account default</h2>
        <p className="mb-4 mt-1 text-[14px] text-mute">Where a scan goes when neither the placement nor its campaign has a destination. A code never opens a dead page.</p>
        <DestinationEditor scope="account" current={account.default_destination} clearLabel="Remove the account default" canEdit={canEdit} />
        {canEdit && <p className="mt-4 border-t border-line pt-4 text-[14px] text-mute">No page of your own? <Link id="build-default-page" to="/app/apage" className="font-medium text-white underline underline-offset-4">{account.default_destination?.kind === "page" && account.default_destination.page ? "Edit the default page" : "Build a default page"}</Link></p>}
      </section>
      {(role === "owner" || tokens.length > 0) && <Tokens tokens={tokens} apiBase={apiBase} owner={role === "owner"} />}
    </Shell>
  );
}

const SCOPES = [["moments:read", "Read moments and previews"], ["moments:write", "Create and edit drafts"], ["moments:publish", "Publish"], ["outcomes:write", "Report confirmed orders (sandbox)"]] as const;

function Tokens({ tokens, apiBase, owner }: { tokens: { id: string; name: string; scopes: string[]; created_at: string; last_used_at: string | null; revoked_at: string | null }[]; apiBase: string; owner: boolean }) {
  const create = useServerFn(createToken), revoke = useServerFn(revokeToken);
  const making = useAction<{ id: string; token: string }>(), revoking = useAction<null>();
  const [name, setName] = useState("");
  const [scopes, setScopes] = useState<string[]>(["moments:read", "moments:write"]);
  const [fresh, setFresh] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  return (
    <section className="panel mt-6 p-5" aria-label="API tokens">
      <h2 className="text-[17px] font-semibold">API tokens</h2>
      <p className="mt-1 text-[14px] text-mute">For an editor plug-in or another app you approve. A token can only reach this account, and only what you tick. Base address: <span className="break-all font-mono text-white">{apiBase}</span></p>
      {tokens.length > 0 && (
        <ul className="mt-3 grid gap-1.5 text-[14px]">
          {tokens.map((t) => (
            <li key={t.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 border-b border-line py-2">
              <span><span className="font-medium text-white">{t.name}</span> <span className="text-mute">· {t.scopes.map((s) => s.split(":")[1]).join(", ")} · {t.revoked_at ? "revoked" : t.last_used_at ? "used" : "never used"}</span></span>
              {owner && !t.revoked_at && <button className="text-[13px] text-mute underline-offset-4 hover:text-white hover:underline" disabled={revoking.busy} onClick={() => revoking.run(() => revoke({ data: { id: t.id } }))}>Revoke</button>}
            </li>
          ))}
        </ul>
      )}
      {fresh && (
        <div className="mt-4 rounded-xl border border-signal/50 bg-signal/10 p-4" role="status">
          <p className="text-[14px] font-medium">Copy this token now. It is not shown again.</p>
          <p className="mt-2 break-all font-mono text-[13px]">{fresh}</p>
          <button className="btn-quiet mt-3" onClick={() => navigator.clipboard.writeText(fresh).then(() => setCopied(true))}>{copied ? "Copied" : "Copy token"}</button>
        </div>
      )}
      {owner && (
        <form className="mt-4 grid gap-3" onSubmit={(e) => { e.preventDefault(); setFresh(null); setCopied(false); void making.run(() => create({ data: { name, scopes } }), (r) => { setFresh(r.token); setName(""); }); }}>
          <div><label className="label" htmlFor="token-name">Name</label><input id="token-name" className="field" maxLength={60} placeholder="Editor plug-in" value={name} onChange={(e) => setName(e.target.value)} /></div>
          <fieldset className="flex flex-wrap gap-x-5 gap-y-1">
            <legend className="label">May</legend>
            {SCOPES.map(([id, label]) => (
              <label key={id} className="flex min-h-11 items-center gap-2 text-[14px]"><input type="checkbox" className="size-5 accent-[#f5b942]" checked={scopes.includes(id)} onChange={(e) => setScopes(e.target.checked ? [...scopes, id] : scopes.filter((s) => s !== id))} />{label}</label>
            ))}
          </fieldset>
          <div><button className="btn-quiet" disabled={making.busy || !name.trim()}>{making.busy ? "Creating…" : "Create token"}</button></div>
          <ErrorLine error={making.error ?? revoking.error} />
        </form>
      )}
    </section>
  );
}
