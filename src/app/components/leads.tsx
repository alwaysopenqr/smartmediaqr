import { useServerFn } from "@tanstack/react-start";
import { useCallback, useEffect, useState } from "react";
import type { Lead } from "../../lib/db";
import { displayPhone } from "../../pages/render";
import { deleteLead, getLeads } from "../server/fns";
import { LocalTime } from "./ui";

const cell = (v: string | null) => `"${(v ?? "").replace(/"/g, '""').replace(/^([=+\-@])/, "'$1")}"`;
/** A spreadsheet file of the list. A leading = + - @ is quoted so a spreadsheet never runs it as a formula. */
function csv(rows: Lead[]): string {
  return ["Name,Phone,Email,Message,Sent (UTC)", ...rows.map((l) => [l.name, l.phone, l.email, l.message, l.created_at.slice(0, 16).replace("T", " ")].map(cell).join(","))].join("\r\n");
}

/** People who sent this code's contact form. Owners and editors only. */
export function LeadsPanel({ placementId, name }: { placementId: string; name: string }) {
  const load = useServerFn(getLeads), remove = useServerFn(deleteLead);
  const [rows, setRows] = useState<Lead[] | null>(null), [error, setError] = useState<string | null>(null);
  const refresh = useCallback(async () => {
    try { setRows(await load({ data: { id: placementId } })); setError(null); }
    catch { setError("The list could not be loaded. Try again."); }
  }, [load, placementId]);
  useEffect(() => { void refresh(); }, [refresh]);
  function download() {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv(rows ?? [])], { type: "text/csv" })); a.download = `${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "code"}-contacts.csv`; a.click(); URL.revokeObjectURL(a.href);
  }
  async function drop(id: string) { await remove({ data: { id: placementId, leadId: id } }); await refresh(); }
  return (
    <section id="leads" className="panel p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-[17px] font-semibold">People who sent the form{rows ? ` (${rows.length})` : ""}</h2>
        <div className="flex gap-2">
          <button className="btn-quiet !min-h-9 text-[13px]" onClick={() => void refresh()}>Refresh</button>
          {rows && rows.length > 0 && <button id="leads-csv" className="btn-quiet !min-h-9 text-[13px]" onClick={download}>Download as a spreadsheet</button>}
        </div>
      </div>
      <p className="mt-1 text-[13px] text-mute">Each one is deleted 90 days after it was sent. Download the list if you need it longer.</p>
      {error && <p role="alert" className="mt-3 text-[14px] text-red-300">{error}</p>}
      {rows && rows.length === 0 && <p className="mt-4 text-[14px] text-mute">No one yet. When someone scans this code and sends the form, they appear here.</p>}
      {rows && rows.length > 0 && (
        <ul className="mt-4 grid gap-2">
          {rows.map((l) => (
            <li key={l.id} className="rounded-xl border border-line px-4 py-3">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <p className="text-[15px] font-semibold text-white">{l.name}</p>
                <p className="text-[12px] text-mute"><LocalTime iso={l.created_at} /></p>
              </div>
              <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[14px]">
                {l.phone && <a className="underline underline-offset-4" href={`tel:${l.phone}`}>{displayPhone(l.phone)}</a>}
                {l.email && <a className="break-all underline underline-offset-4" href={`mailto:${l.email}`}>{l.email}</a>}
              </p>
              {l.message && <p className="mt-2 whitespace-pre-wrap break-words text-[14px] text-mute">{l.message}</p>}
              <button className="mt-2 text-[13px] text-mute underline-offset-4 hover:text-white hover:underline" onClick={() => void drop(l.id)}>Delete</button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
