import { useServerFn } from "@tanstack/react-start";
import { useState, type FormEvent } from "react";
import type { Workspace } from "../../lib/service";
import { createClient, switchAccount } from "../server/fns";
import { ErrorLine, useAction } from "./ui";

/**
 * For an agency: one workspace per client, each with its own campaigns, codes and results.
 * Tapping a name switches to it; the whole dashboard then shows that client.
 */
export function Workspaces({ list }: { list: Workspace[] }) {
  const swap = useServerFn(switchAccount), add = useServerFn(createClient);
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
      {list.length > 1 && (
        <ul className="mt-3 divide-y divide-white/10 border-y border-white/10">
          {list.map((w) => (
            <li key={w.id} className="flex min-h-12 items-center justify-between gap-3 py-1.5 text-[15px]">
              <span className="min-w-0 truncate">{w.name}{!w.client && <span className="ml-2 text-[12px] text-mute">your own</span>}</span>
              {w.current
                ? <span className="chip shrink-0" aria-current="true">Showing now</span>
                : <button className="btn-quiet min-h-9 shrink-0 px-3 text-[13px]" disabled={action.busy} onClick={() => action.run(() => swap({ data: { id: w.id } }))}>Switch</button>}
            </li>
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
