import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import type { TeamInvite } from "../../lib/service";
import { createInvite, removeInvite } from "../server/fns";
import { ErrorLine, useAction } from "./ui";

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });

/**
 * Who else can open this workspace. The owner makes a link and sends it themselves (text, email, chat);
 * nothing is emailed from here. A link works once and for seven days.
 */
export function Team({ invites, workspace }: { invites: TeamInvite[]; workspace: string }) {
  const create = useServerFn(createInvite), remove = useServerFn(removeInvite);
  const action = useAction<unknown>();
  const [copied, setCopied] = useState<string | null>(null);
  const link = (token: string) => `${typeof window !== "undefined" ? window.location.origin : ""}/join/${token}`;
  async function copy(i: TeamInvite) {
    try { await navigator.clipboard.writeText(link(i.token!)); setCopied(i.id); setTimeout(() => setCopied(null), 2500); } catch { setCopied(null); }
  }
  return (
    <section id="team" className="panel mt-10 p-5">
      <h2 className="text-[17px] font-semibold">People</h2>
      <p className="mt-1 text-[14px] text-mute">Give someone else access to {workspace}. Make a link, send it to them yourself, and they join when they open it. Each link works once, for 7 days.</p>
      <div className="mt-4 flex flex-col gap-2 sm:flex-row">
        <button id="invite-viewer" className="btn" disabled={action.busy} onClick={() => action.run(() => create({ data: { role: "viewer" } }))}>Invite someone to view</button>
        <button id="invite-editor" className="btn-quiet" disabled={action.busy} onClick={() => action.run(() => create({ data: { role: "editor" } }))}>Invite someone to edit</button>
      </div>
      <ErrorLine error={action.error} />
      {invites.length > 0 && (
        <ul className="mt-5 divide-y divide-white/10 border-y border-white/10">
          {invites.map((i) => (
            <li key={i.id} className="py-3 text-[15px]">
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <span className="min-w-0 break-words">
                  {i.state === "joined" ? <><span className="font-medium">{i.joinedEmail}</span> <span className="text-mute">can {i.role === "editor" ? "edit" : "view"} · joined {day(i.joinedAt!)}</span></>
                    : i.state === "open" ? <><span className="font-medium">Link to {i.role === "editor" ? "edit" : "view"}</span> <span className="text-mute">· not used yet · works until {day(i.expiresAt)}</span></>
                    : <><span className="font-medium">Link to {i.role === "editor" ? "edit" : "view"}</span> <span className="text-mute">· expired {day(i.expiresAt)}</span></>}
                </span>
                <button className="min-h-9 shrink-0 px-1 text-[13px] text-mute underline underline-offset-4 hover:text-white" disabled={action.busy}
                  onClick={() => { if (i.state !== "joined" || confirm(`Remove ${i.joinedEmail} from ${workspace}? They lose access at once.`)) void action.run(() => remove({ data: { id: i.id } })); }}>
                  {i.state === "joined" ? "Remove access" : "Remove link"}
                </button>
              </div>
              {i.state === "open" && (
                <div className="mt-2 flex flex-wrap gap-2">
                  <input readOnly aria-label={`Invitation link to ${i.role === "editor" ? "edit" : "view"}`} className="field invite-url min-w-0 flex-1 font-mono text-[13px]" value={link(i.token!)} onFocus={(e) => e.currentTarget.select()} />
                  <button className="btn-quiet" onClick={() => copy(i)}>{copied === i.id ? "Copied" : "Copy link"}</button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
