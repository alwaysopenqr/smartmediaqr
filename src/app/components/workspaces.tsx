import { useServerFn } from "@tanstack/react-start";
import { useState, type FormEvent } from "react";
import type { Workspace } from "../../lib/service";
import { createClient, renameWorkspace, switchAccount } from "../server/fns";
import { ErrorLine, useAction } from "./ui";

/**
 * For an agency: one workspace per client, each with its own campaigns, codes and results.
 * Tapping a name switches to it; the whole dashboard then shows that client.
 */
export function Workspaces({ list }: { list: Workspace[] }) {
  const swap = useServerFn(switchAccount), add = useServerFn(createClient), rename = useServerFn(renameWorkspace);
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const action = useAction<null>();
  const [name, setName] = useState("");
  const clients = list.filter((w) => w.client);
  const canAdd = list.some((w) => !w.client && w.role === "owner");
  if (list.length < 2 && !canAdd) return null;
  function submit(e: FormEvent) { e.preventDefault(); void action.run(() => add({ data: { name } }), () => setName("")); }
  return (
    <section id="workspaces" className="panel mt-10 p-5">
      <h2 className="text-[17px] font-semibold">Clients</h2>
      <p className="mt-1 text-[14px] text-mute">{clients.length ? "Each client has its own campaigns, codes and results. Tap one to work in it." : "Running ads for other businesses? Give each client its own space, kept apart from the others."}</p>
      {list.length > 0 && (
        <ul className="mt-3 divide-y divide-white/10 border-y border-white/10">
          {list.map((w) => (
            editing?.id === w.id ? (
              <li key={w.id} className="py-2">
                <form className="flex flex-col gap-2 sm:flex-row" onSubmit={(e) => { e.preventDefault(); void action.run(() => rename({ data: { id: w.id, name: editing.name } }), () => setEditing(null)); }}>
                  <label className="sr-only" htmlFor="rename-name">New name for {w.name}</label>
                  <input id="rename-name" autoFocus className="field" maxLength={120} value={editing.name} onChange={(e) => setEditing({ id: w.id, name: e.target.value })} />
                  <div className="flex shrink-0 gap-2">
                    <button className="btn min-h-10 px-3 text-[14px]" disabled={action.busy || !editing.name.trim()}>{action.busy ? "Saving…" : "Save name"}</button>
                    <button type="button" className="btn-quiet min-h-10 px-3 text-[14px]" onClick={() => setEditing(null)}>Cancel</button>
                  </div>
                </form>
              </li>
            ) : (
            <li key={w.id} className="flex min-h-12 items-center justify-between gap-3 py-1.5 text-[15px]">
              <span className="min-w-0 truncate">{w.name}{w.role !== "owner" ? <span className="ml-2 text-[12px] text-mute">shared with you · {w.role === "editor" ? "can edit" : "view only"}</span> : !w.client && <span className="ml-2 text-[12px] text-mute">your own</span>}</span>
              <span className="flex shrink-0 items-center gap-2">
                {w.role === "owner" && <button className="min-h-9 px-1 text-[13px] text-mute underline underline-offset-4 hover:text-white" aria-label={`Rename ${w.name}`} onClick={() => setEditing({ id: w.id, name: w.name })}>Rename</button>}
                {w.current
                  ? <span className="chip" aria-current="true">Showing now</span>
                  : <button className="btn-quiet min-h-9 px-3 text-[13px]" disabled={action.busy} onClick={() => action.run(() => swap({ data: { id: w.id } }))}>Switch</button>}
              </span>
            </li>
            )
          ))}
        </ul>
      )}
      {canAdd && (
        <form onSubmit={submit} className="mt-4">
          <label className="label" htmlFor="client-name">Add a client</label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input id="client-name" className="field" placeholder="Client's business name" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
            <button className="btn shrink-0" disabled={action.busy || !name.trim()}>{action.busy ? "Adding…" : "Add client"}</button>
          </div>
        </form>
      )}
      <ErrorLine error={action.error} />
    </section>
  );
}
