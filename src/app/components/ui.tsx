import { Link, useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import type { Destination } from "../../lib/domain";
import { saveDestination, signOut, type Result } from "../server/fns";

export function Shell({ account, crumbs, children }: { account: string; crumbs?: { label: string; to?: string; params?: Record<string, string> }[]; children: ReactNode }) {
  const out = useServerFn(signOut);
  return (
    <div className="mx-auto max-w-5xl px-5 pb-24">
      <header className="flex items-center justify-between gap-4 py-5">
        <Link to="/app" className="text-[17px] font-semibold tracking-tight">SmartMedia<span className="text-signal">QR</span></Link>
        <div className="flex items-center gap-3 text-[13px] text-mute">
          <span className="max-w-[40vw] truncate sm:max-w-none" title={account}>{account}</span>
          <button className="rounded-lg px-2 py-1 hover:text-white" onClick={() => out()}>Sign out</button>
        </div>
      </header>
      {crumbs && (
        <nav aria-label="Breadcrumb" className="mb-5 flex flex-wrap items-center gap-2 text-[13px] text-mute">
          {crumbs.map((c, i) => (
            <span key={i} className="flex items-center gap-2">
              {i > 0 && <span aria-hidden>/</span>}
              {c.to ? <Link to={c.to} params={c.params as never} className="hover:text-white">{c.label}</Link> : <span className="text-white">{c.label}</span>}
            </span>
          ))}
        </nav>
      )}
      {children}
    </div>
  );
}

/** Runs a write, shows its error sentence, and refreshes the page's data when it worked. */
export function useAction<T>() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run(call: () => Promise<Result<T>>, after?: (data: T) => void | Promise<void>) {
    setBusy(true); setError(null);
    try {
      const res = await call();
      if (!res.ok) { setError(res.error); return; }
      await router.invalidate();
      await after?.(res.data);
    } catch { setError("Something went wrong. Try again."); } finally { setBusy(false); }
  }
  return { busy, error, run };
}

export function ErrorLine({ error }: { error: string | null }) {
  // Signed out mid-task: the way back in is right there, not on another page.
  return error ? <p role="alert" className="mt-2 text-[14px] text-red-300">{error}{error === "You are signed out." && <> <a href="/" className="underline">Sign in</a></>}</p> : null;
}

import { PAGE_TYPE_LABEL } from "../../pages/model";
export function describeDestination(d: Destination | null): string {
  if (!d) return "Nothing set";
  if (d.kind === "moment") return d.entry === "video" ? "Moment (on-video code)" : "Moment (description link)";
  if (d.kind === "url") return d.url.replace(/^https:\/\//, "").replace(/\/$/, "");
  return d.page ? `${PAGE_TYPE_LABEL[d.page.type]} page: ${d.page.headline}` : "SmartMediaQR page";
}

/** An ISO time as a datetime-local value in the browser's zone. */
function toLocalInput(iso: string): string {
  const d = new Date(iso), p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
/** A time in the viewer's own zone. Shown after the page loads, so server and browser never disagree. */
export function LocalTime({ iso }: { iso: string }) {
  const [text, setText] = useState("");
  useEffect(() => setText(new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" })), [iso]);
  return <time dateTime={iso}>{text || iso.slice(0, 10)}</time>;
}

const SOURCE_LABEL = { placement: "Its own destination", campaign: "Campaign evergreen", account: "Account default", none: "Default page" } as const;
export function SourceChip({ source }: { source: keyof typeof SOURCE_LABEL }) {
  return <span className="chip">{SOURCE_LABEL[source]}</span>;
}

/**
 * One destination: a web address, or cleared so the next step of the chain
 * applies. Saving publishes at once.
 */
export function DestinationEditor({ scope, id, current, clearLabel, canEdit }: {
  scope: "placement" | "campaign" | "account"; id?: string; current: Destination | null; clearLabel: string; canEdit: boolean;
}) {
  const save = useServerFn(saveDestination);
  const action = useAction<null>();
  const [url, setUrl] = useState(current?.kind === "url" ? current.url : "");
  const [saved, setSaved] = useState(false);
  // An end time is for a placement only. The field holds the viewer's local time; it is filled in after
  // the page loads so the server and the browser never disagree about the zone.
  const currentEnd = current && current.kind !== "moment" ? current.until ?? null : null;
  const [end, setEnd] = useState(""), [ends, setEnds] = useState(!!currentEnd);
  useEffect(() => { setEnd(currentEnd ? toLocalInput(currentEnd) : ""); setEnds(!!currentEnd); }, [currentEnd]);
  const endIso = scope === "placement" && ends && end && !Number.isNaN(new Date(end).getTime()) ? new Date(end).toISOString() : undefined;
  function submit(e: FormEvent, destination: Destination | null) {
    e.preventDefault(); setSaved(false);
    void action.run(() => save({ data: { scope, id, destination } }), () => { setSaved(true); if (!destination) setUrl(""); });
  }
  return (
    <form onSubmit={(e) => submit(e, { kind: "url", url, ...(endIso ? { until: endIso } : {}) })}>
      <label className="label" htmlFor={`dest-${scope}`}>Web address</label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <input id={`dest-${scope}`} className="field" inputMode="url" autoCapitalize="none" placeholder="https://yourbusiness.com/offer" value={url}
          onChange={(e) => { setUrl(e.target.value); setSaved(false); }} disabled={!canEdit} />
        <button className="btn shrink-0" disabled={!canEdit || action.busy || !url.trim()}>{action.busy ? "Publishing…" : "Save and publish"}</button>
      </div>
      {scope === "placement" && canEdit && (
        <div className="mt-3">
          <label className="flex min-h-9 items-center gap-2 text-[14px]">
            <input id="dest-ends" type="checkbox" className="size-4 accent-[#f5b942]" checked={ends} onChange={(e) => { setEnds(e.target.checked); setSaved(false); }} />
            Stop on a date (when the ad's run ends)
          </label>
          {ends && (
            <div className="mt-2">
              <label className="label" htmlFor="dest-end">Ends, in your local time</label>
              <input id="dest-end" type="datetime-local" className="field sm:max-w-xs" value={end} onChange={(e) => { setEnd(e.target.value); setSaved(false); }} />
              <p className="mt-1.5 text-[13px] text-mute">After that, scans go to the campaign's evergreen destination. The switch happens by itself at that minute.</p>
            </div>
          )}
        </div>
      )}
      {current?.kind === "page" && <p className="mt-2 text-[13px] text-mute">This currently opens a SmartMediaQR page. Saving a web address replaces it.</p>}
      <div className="mt-3 flex flex-wrap items-center gap-3 text-[13px]">
        {current && canEdit && (
          <button type="button" className="text-mute underline-offset-4 hover:text-white hover:underline" disabled={action.busy} onClick={(e) => submit(e, null)}>{clearLabel}</button>
        )}
        {saved && <span role="status" className="text-emerald-300">Published. Live on every scan within 30 seconds.</span>}
      </div>
      <ErrorLine error={action.error} />
    </form>
  );
}
