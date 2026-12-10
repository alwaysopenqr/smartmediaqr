import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMemo, useState } from "react";
import { BULK, parseBulkPlacements, type BulkPlan } from "../../lib/bulk";
import { MEDIA_LABEL } from "../../lib/domain";
import type { MediaProfile } from "../../qr/matrix";
import { createPlacementsBatch } from "../server/fns";

const SAMPLE = "name,media,station,market,daypart\nKTLA early news :30,TV,KTLA,Los Angeles,Early news\nKABC late news :30,TV,KABC,Los Angeles,Late news";
const MEDIA_CHOICES: MediaProfile[] = ["tv", "print", "ooh", "other"];

/** Many placements from one CSV. The file is read in the browser, then sent a few rows at a time. */
export function BulkPlacements({ campaignId }: { campaignId: string }) {
  const router = useRouter();
  const send = useServerFn(createPlacementsBatch);
  const [text, setText] = useState(""), [fallback, setFallback] = useState<MediaProfile | "">("");
  const [busy, setBusy] = useState(false), [done, setDone] = useState(0);
  const [error, setError] = useState<string | null>(null), [result, setResult] = useState<string | null>(null);
  const read = useMemo((): { plan?: BulkPlan; problem?: string } => {
    if (!text.trim()) return {};
    try { return { plan: parseBulkPlacements(text, fallback || null) }; } catch (e) { return { problem: e instanceof Error ? e.message : "This file could not be read." }; }
  }, [text, fallback]);
  const plan = read.plan;

  async function create() {
    if (!plan) return;
    setBusy(true); setError(null); setResult(null); setDone(0);
    let added = 0, skipped = 0;
    try {
      for (let i = 0; i < plan.rows.length; i += BULK.batch) {
        const res = await send({ data: { campaignId, rows: plan.rows.slice(i, i + BULK.batch) } });
        if (!res.ok) { setError(`${res.error} ${added} created so far. Press Create again to finish; rows already created are skipped.`); return; }
        added += res.data.added; skipped += res.data.skipped; setDone(Math.min(plan.rows.length, i + BULK.batch));
      }
      setResult(added === 0 ? `Nothing new: all ${skipped} were already in this campaign.` : `${added} ${added === 1 ? "placement" : "placements"} created${skipped ? `, ${skipped} already there` : ""}. Each has its own code.`);
      setText("");
    } catch { setError(`The connection dropped. ${added} created so far. Press Create again to finish; rows already created are skipped.`); }
    finally { setBusy(false); await router.invalidate(); }
  }

  return (
    <details className="panel mt-6 p-5" id="bulk-placements">
      <summary className="cursor-pointer text-[17px] font-semibold">Add many placements from a CSV</summary>
      <p className="mt-3 text-[14px] leading-relaxed text-mute">One row per placement, up to {BULK.maxRows} at a time. The first row names the columns: <span className="text-white">name</span> and <span className="text-white">media</span> (TV, print, billboard or other), then any of the fields on the form above, such as station, daypart, publication, issue, operator or location.</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_auto]">
        <div><label className="label" htmlFor="bulk-file">CSV file</label><input id="bulk-file" type="file" accept=".csv,.tsv,.txt,text/csv" className="field py-2" disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; if (f) void f.text().then((t) => { setText(t); setResult(null); setError(null); }); }} /></div>
        <div><label className="label" htmlFor="bulk-media">If there is no media column</label><select id="bulk-media" className="field" value={fallback} disabled={busy} onChange={(e) => setFallback(e.target.value as MediaProfile | "")}><option value="">Use the media column</option>{MEDIA_CHOICES.map((m) => <option key={m} value={m}>Every row is {MEDIA_LABEL[m]}</option>)}</select></div>
      </div>
      <div className="mt-3"><label className="label" htmlFor="bulk-text">Or paste the rows</label><textarea id="bulk-text" className="field min-h-28 font-mono text-[13px]" placeholder={SAMPLE} value={text} disabled={busy} onChange={(e) => { setText(e.target.value); setResult(null); setError(null); }} /></div>
      <div aria-live="polite">
        {read.problem && <p className="mt-3 text-[14px] text-rose-300" role="alert">{read.problem}</p>}
        {plan && (
          <p className="mt-3 text-[14px] text-white" id="bulk-summary">
            {plan.rows.length} {plan.rows.length === 1 ? "placement" : "placements"} ready: {plan.counts.map((c) => `${c.n} ${c.label}`).join(", ")}.
            {plan.ignoredColumns.length > 0 && <span className="text-mute"> Columns not used: {plan.ignoredColumns.join(", ")}.</span>}
          </p>
        )}
        {busy && plan && <p className="mt-2 text-[14px] text-mute">Creating… {done} of {plan.rows.length}</p>}
        {error && <p className="mt-3 text-[14px] text-rose-300" role="alert">{error}</p>}
        {result && <p className="mt-3 text-[14px] text-emerald-300" id="bulk-result">{result}</p>}
      </div>
      <button type="button" className="btn mt-4" disabled={busy || !plan} onClick={() => void create()}>{busy ? "Creating…" : plan ? `Create ${plan.rows.length} ${plan.rows.length === 1 ? "placement" : "placements"}` : "Create placements"}</button>
    </details>
  );
}
