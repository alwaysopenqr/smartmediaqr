import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { ACTION_LABEL, stamp, type MomentDraft } from "../../../lib/moment-domain";
import type { ActionType } from "../../../moments/types";
import { ErrorLine, Shell, useAction } from "../../components/ui";
import { ScanResult } from "../../components/scan-check";
import { checkOnScreen } from "../../../qr/scannability";
import { getMoment, previewMoment, publishMoment, saveMoment, suggestEntry } from "../../server/fns";

export const Route = createFileRoute("/app/m/$id")({ loader: ({ params }) => getMoment({ data: { id: params.id } }), component: MomentPage });

const ACTIONS = Object.keys(ACTION_LABEL) as ActionType[];
const ACTION_HINT: Record<ActionType, string> = {
  find_nearby: "The same dish or item, close to wherever the viewer is.",
  visit_featured: "The exact place shown in the video.",
  shop: "The exact product, or its labelled successor.",
  book: "A booking page for what was shown.",
  learn: "Steps, a manual or a guide for this chapter.",
  save: "Something to keep for later.",
};
const STATE = { draft: ["Not published yet", "text-mute"], published: ["Published", "text-emerald-300"], changed: ["Unpublished changes", "text-signal"] } as const;

type Form = {
  label: string; action: ActionType; local: boolean; start: string; end: string; subject: string; videoTitle: string; creator: string; videoUrl: string; linkOnly: boolean;
  status: MomentDraft["status"]; refName: string; refWhere: string; refNote: string; refClosedOn: string; everLabel: string; everUrl: string;
  dealText: string; dealStarts: string; dealEnds: string; dealState: string; cardLabel: string; cardHint: string;
};
const day = (iso?: string) => (iso ? iso.slice(0, 10) : "");
const toForm = (d: MomentDraft): Form => ({
  label: d.label, action: d.action, local: d.local, start: stamp(d.startSec), end: stamp(d.endSec), subject: d.subject, videoTitle: d.videoTitle, creator: d.creator ?? "", videoUrl: d.videoUrl ?? "", linkOnly: d.linkOnly === true,
  status: d.status, refName: d.originalReference?.name ?? "", refWhere: d.originalReference?.where ?? "", refNote: d.originalReference?.note ?? "", refClosedOn: d.originalReference?.closedOn ?? "",
  everLabel: d.evergreen?.label ?? "", everUrl: d.evergreen?.url ?? "", dealText: d.deal?.text ?? "", dealStarts: day(d.deal?.startsAt), dealEnds: day(d.deal?.endsAt), dealState: d.deal?.state ?? "",
  cardLabel: d.cardLabel ?? "", cardHint: d.cardHint ?? "",
});
const toDraftInput = (f: Form) => ({
  label: f.label, action: f.action, local: f.local, start: f.start, end: f.end, subject: f.subject, videoTitle: f.videoTitle, creator: f.creator, videoUrl: f.videoUrl, linkOnly: f.linkOnly, status: f.status,
  originalReference: { name: f.refName, where: f.refWhere, note: f.refNote, closedOn: f.refClosedOn },
  evergreen: { label: f.everLabel, url: f.everUrl },
  deal: { text: f.dealText, startsAt: f.dealStarts, endsAt: f.dealEnds, state: f.dealState },
  cardLabel: f.cardLabel, cardHint: f.cardHint,
});

function Field({ id, label, hint, children }: { id: string; label: string; hint?: string; children: ReactNode }) {
  return (
    <div>
      <label className="label" htmlFor={id}>{label}</label>
      {children}
      {hint && <p className="mt-1 text-[12px] text-mute">{hint}</p>}
    </div>
  );
}

function MomentPage() {
  const data = Route.useLoaderData();
  const canEdit = data.role !== "viewer";
  const save = useServerFn(saveMoment), publish = useServerFn(publishMoment);
  const saving = useAction<null>(), publishing = useAction<{ version: number; changed: boolean }>();
  const [f, setF] = useState<Form>(() => toForm(data.draft));
  const [note, setNote] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const dirty = JSON.stringify(f) !== JSON.stringify(toForm(data.draft));
  const set = <K extends keyof Form>(k: K, v: Form[K]) => { setF((x) => ({ ...x, [k]: v })); setNote(null); };
  const text = (k: keyof Form, props: Record<string, unknown> = {}) => <input id={`f-${k}`} className="field" value={f[k] as string} onChange={(e) => set(k, e.target.value as never)} disabled={!canEdit} {...props} />;

  function onSave(e: FormEvent) {
    e.preventDefault();
    void saving.run(() => save({ data: { id: data.id, draft: toDraftInput(f) } }), () => { setNote("Draft saved. Scans still get the published version."); setTick((t) => t + 1); });
  }
  function onPublish() {
    void publishing.run(() => publish({ data: { id: data.id, draft: toDraftInput(f) } }), (r) => { setNote(r.changed ? `Published as version ${r.version}. Live on every scan within 30 seconds.` : `Nothing changed since version ${r.version}.`); setTick((t) => t + 1); });
  }
  const [stateLabel, stateTone] = STATE[data.state];

  return (
    <Shell account={data.account.name} crumbs={[{ label: "Campaigns", to: "/app" }, { label: data.campaign.name, to: "/app/c/$id", params: { id: data.campaign.id } }, { label: data.draft.label }]}>
      <p className="eyebrow">Moment</p>
      <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
        <h1 className="text-[30px] font-semibold tracking-tight">{data.draft.label}</h1>
        <p className={`text-[14px] font-medium ${stateTone}`} role="status">{stateLabel}{data.version > 0 ? ` · version ${data.version}` : ""}{data.draft.status !== "active" ? ` · ${data.draft.status}` : ""}</p>
      </div>

      <div className="mt-6 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <form onSubmit={onSave} className="grid gap-6">
          <section className="panel grid gap-4 p-5">
            <h2 className="text-[17px] font-semibold">1. The moment</h2>
            <Field id="f-label" label="Label" hint="Shown on the page and beside the code. Keep it short.">{text("label", { maxLength: 80 })}</Field>
            <div className="grid grid-cols-2 gap-3">
              <Field id="f-start" label="Starts at">{text("start", { inputMode: "numeric", placeholder: "2:14" })}</Field>
              <Field id="f-end" label="Ends at">{text("end", { inputMode: "numeric", placeholder: "2:51" })}</Field>
            </div>
            <Field id="f-videoTitle" label="Video title">{text("videoTitle", { maxLength: 80 })}</Field>
            <Field id="f-videoUrl" label="Link to the published video (optional)" hint="Only to identify it. We never download or change the video.">{text("videoUrl", { inputMode: "url", autoCapitalize: "none", placeholder: "https://youtu.be/…" })}</Field>
            <label className="flex min-h-11 items-start gap-3 text-[14px]">
              <input id="f-linkOnly" type="checkbox" className="mt-0.5 size-5 accent-[#f5b942]" checked={f.linkOnly} disabled={!canEdit} onChange={(e) => set("linkOnly", e.target.checked)} />
              <span>Link only: the video is already published or I am not adding a code to the picture.<span className="block text-[12px] text-mute">You get the timestamped description link. Nothing is added to the footage.</span></span>
            </label>
          </section>

          <section className="panel grid gap-4 p-5">
            <h2 className="text-[17px] font-semibold">2. What it leads to</h2>
            <fieldset>
              <legend className="label">Action</legend>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {ACTIONS.map((a) => (
                  <label key={a} className={`flex min-h-11 cursor-pointer items-center justify-center rounded-xl border px-3 text-center text-[14px] font-medium ${f.action === a ? "border-signal bg-signal/10 text-white" : "border-line text-mute hover:border-mute"}`}>
                    <input type="radio" name="action" className="sr-only" checked={f.action === a} disabled={!canEdit} onChange={() => setF((x) => ({ ...x, action: a, local: a === "find_nearby" }))} />
                    {ACTION_LABEL[a]}
                  </label>
                ))}
              </div>
              <p className="mt-2 text-[13px] text-mute">{ACTION_HINT[f.action]}</p>
            </fieldset>
            <Field id="f-subject" label="The exact dish, item, place or destination" hint="Matched by its exact name or a reviewed alias. “Soup dumplings” finds xiao long bao, not every Chinese restaurant.">{text("subject", { maxLength: 80, placeholder: "Soup dumplings" })}</Field>
            <label className="flex min-h-11 items-center gap-3 text-[14px]">
              <input type="checkbox" className="size-5 accent-[#f5b942]" checked={f.local} disabled={!canEdit} onChange={(e) => set("local", e.target.checked)} />
              The answer depends on where the viewer is
            </label>
            <Matches data={data} canEdit={canEdit} subject={f.subject} onChange={() => setTick((t) => t + 1)} />
          </section>

          <section className="panel grid gap-4 p-5">
            <h2 className="text-[17px] font-semibold">3. What stays true</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field id="f-refName" label="Place or thing shown in the video" hint="Kept apart from nearby matches.">{text("refName", { maxLength: 80 })}</Field>
              <Field id="f-refWhere" label="Where">{text("refWhere", { maxLength: 80, placeholder: "Shanghai" })}</Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field id="f-everLabel" label="Evergreen button text">{text("everLabel", { maxLength: 80, placeholder: "Watch the full video" })}</Field>
              <Field id="f-everUrl" label="Evergreen link" hint="Shown when nothing else applies, and when the moment is paused.">{text("everUrl", { inputMode: "url", autoCapitalize: "none", placeholder: "https://…" })}</Field>
            </div>
            <details className="rounded-xl border border-line px-4 py-3" open={!!f.dealText}>
              <summary className="cursor-pointer text-[14px] font-medium">A deal mentioned in the video</summary>
              <div className="mt-3 grid gap-3">
                <Field id="f-dealText" label="What the video said" hint="If it has ended, the page says so. It is never swapped for a different deal.">{text("dealText", { maxLength: 240 })}</Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field id="f-dealStarts" label="Starts">{text("dealStarts", { type: "date" })}</Field>
                  <Field id="f-dealEnds" label="Ends">{text("dealEnds", { type: "date" })}</Field>
                </div>
                <Field id="f-dealState" label="Right now">
                  <select id="f-dealState" className="field" value={f.dealState} disabled={!canEdit} onChange={(e) => set("dealState", e.target.value)}>
                    <option value="">Follow the dates</option><option value="paused">Paused</option><option value="sold_out">Sold out</option>
                  </select>
                </Field>
              </div>
            </details>
            <Field id="f-status" label="This moment is">
              <select id="f-status" className="field" value={f.status} disabled={!canEdit} onChange={(e) => set("status", e.target.value as Form["status"])}>
                <option value="active">Active</option><option value="paused">Paused (scans get the evergreen)</option><option value="retired">Retired (scans get the evergreen; the code is never reused)</option>
              </select>
            </Field>
          </section>

          {canEdit && (
            <div className="sticky bottom-3 z-10 flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-panel/95 p-3 backdrop-blur">
              <button className="btn-quiet" disabled={saving.busy || publishing.busy || !dirty}>{saving.busy ? "Saving…" : "Save draft"}</button>
              <button type="button" className="btn" onClick={onPublish} disabled={saving.busy || publishing.busy || (!dirty && data.state === "published")}>{publishing.busy ? "Publishing…" : "Publish"}</button>
              <p className="min-w-0 flex-1 text-[13px] text-mute" role="status">{note ?? (dirty ? "Edits are not saved yet." : data.state === "changed" ? "The saved draft differs from what scans get." : "")}</p>
            </div>
          )}
          <ErrorLine error={saving.error ?? publishing.error} />
          {data.problems.length > 0 && <ul className="grid gap-1 text-[14px] text-red-300">{data.problems.map((p) => <li key={p}>Before publishing: {p}</li>)}</ul>}
          {data.warnings.length > 0 && <ul className="grid gap-1 text-[13px] text-mute">{data.warnings.map((w) => <li key={w}>Worth fixing: {w}</li>)}</ul>}
        </form>

        <aside className="grid gap-6 lg:sticky lg:top-4">
          <Preview id={data.id} markets={data.markets} local={data.draft.local} hasLive={data.version > 0} tick={tick} />
        </aside>
      </div>

      <Export data={data} cardLabel={f.cardLabel} cardHint={f.cardHint} onCard={(k, v) => set(k, v)} canEdit={canEdit} />
    </Shell>
  );
}

type Data = Awaited<ReturnType<typeof import("../../server/impl").getMoment>>;

function Matches({ data, canEdit, subject, onChange }: { data: Data; canEdit: boolean; subject: string; onChange: () => void }) {
  const suggest = useServerFn(suggestEntry);
  const action = useAction<string>();
  const [open, setOpen] = useState(false);
  const [s, setS] = useState({ name: "", branch: "", market: data.markets[0]?.id ?? "", item: "", source: "", site: "" });
  const marketName = (id: string | null) => data.markets.find((m) => m.id === id)?.name ?? "Everywhere";
  const live = data.matches.filter((m) => !m.removed);
  function submit(e: FormEvent) {
    e.preventDefault(); e.stopPropagation();
    void action.run(() => suggest({ data: { subject: data.draft.subject || subject, name: s.name, branch: s.branch, market: data.draft.local ? s.market : "", item: s.item, source: s.source, actions: { site: s.site } } }), () => { setOpen(false); setS({ ...s, name: "", branch: "", item: "", source: "", site: "" }); onChange(); });
  }
  return (
    <div className="rounded-xl border border-line p-4">
      <h3 className="text-[14px] font-semibold">Reviewed matches for the saved subject ({live.length})</h3>
      {live.length === 0 ? <p className="mt-1 text-[13px] text-mute">None yet. The page will say so plainly and show your evergreen link; it never guesses.</p> : (
        <ul className="mt-2 grid gap-1.5 text-[13px]">
          {live.map((m) => <li key={m.id} className="flex flex-wrap justify-between gap-x-4"><span><span className="font-medium text-white">{m.name}</span>{m.branch ? `, ${m.branch}` : ""} · {m.item}{m.synthetic ? " · sample" : ""}</span><span className="text-mute">{marketName(m.market)} · checked {m.verifiedOn}</span></li>)}
        </ul>
      )}
      {data.suggestions.length > 0 && <p className="mt-2 text-[13px] text-mute">{data.suggestions.filter((x) => x.status === "pending").length} suggestion(s) waiting for review: {data.suggestions.map((x) => `${x.name} (${x.status})`).join(", ")}. They appear on no page until approved.</p>}
      {canEdit && !open && <button type="button" className="mt-3 text-[13px] font-medium text-signal underline-offset-4 hover:underline" onClick={() => setOpen(true)}>Suggest a place or item</button>}
      {open && (
        <div className="mt-3 grid gap-3" role="group" aria-label="Suggest a match">
          <div className="grid gap-3 sm:grid-cols-2">
            <div><label className="label" htmlFor="s-name">Place or product name</label><input id="s-name" className="field" value={s.name} onChange={(e) => setS({ ...s, name: e.target.value })} /></div>
            <div><label className="label" htmlFor="s-branch">Branch or neighbourhood</label><input id="s-branch" className="field" value={s.branch} onChange={(e) => setS({ ...s, branch: e.target.value })} /></div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div><label className="label" htmlFor="s-item">Exact item as they name it</label><input id="s-item" className="field" value={s.item} onChange={(e) => setS({ ...s, item: e.target.value })} /></div>
            {data.draft.local && <div><label className="label" htmlFor="s-market">Area</label><select id="s-market" className="field" value={s.market} onChange={(e) => setS({ ...s, market: e.target.value })}>{data.markets.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></div>}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div><label className="label" htmlFor="s-source">Where you checked it</label><input id="s-source" className="field" placeholder="Their own menu page, Dec 9" value={s.source} onChange={(e) => setS({ ...s, source: e.target.value })} /></div>
            <div><label className="label" htmlFor="s-site">Their website (optional)</label><input id="s-site" className="field" inputMode="url" autoCapitalize="none" placeholder="https://…" value={s.site} onChange={(e) => setS({ ...s, site: e.target.value })} /></div>
          </div>
          <div className="flex gap-3"><button type="button" className="btn-quiet" onClick={submit} disabled={action.busy}>{action.busy ? "Sending…" : "Send for review"}</button><button type="button" className="text-[13px] text-mute hover:text-white" onClick={() => setOpen(false)}>Cancel</button></div>
          <ErrorLine error={action.error} />
        </div>
      )}
    </div>
  );
}

function Preview({ id, markets, local, hasLive, tick }: { id: string; markets: { id: string; name: string }[]; local: boolean; hasLive: boolean; tick: number }) {
  const run = useServerFn(previewMoment);
  const [city, setCity] = useState(markets[0]?.id ?? "");
  const [at, setAt] = useState("");
  const [source, setSource] = useState<"draft" | "published">("draft");
  const [res, setRes] = useState<{ html: string; kind: string; same: boolean | null } | null>(null);
  useEffect(() => {
    let stale = false;
    void run({ data: { id, source, city, at: at ? new Date(at).toISOString() : "" } }).then((r) => { if (!stale && r.ok) setRes(r.data); });
    return () => { stale = true; };
  }, [id, source, city, at, tick, run]);
  // Links in the preview are inert: it shows the page, it does not leave it.
  const doc = res ? res.html.replace("</head>", "<style>a{pointer-events:none}.bar{position:sticky}</style></head>") : "";
  return (
    <section className="panel p-4" aria-label="Preview">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-[17px] font-semibold">Preview</h2>
        {hasLive && (
          <div className="flex rounded-lg border border-line p-0.5 text-[12px] font-medium" role="group" aria-label="Which version">
            {(["draft", "published"] as const).map((sv) => <button key={sv} type="button" aria-pressed={source === sv} className={`min-h-8 rounded-md px-2.5 ${source === sv ? "bg-white/10 text-white" : "text-mute"}`} onClick={() => setSource(sv)}>{sv === "draft" ? "Saved draft" : "Live now"}</button>)}
          </div>
        )}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2">
        {local && (
          <div><label className="label" htmlFor="pv-city">Viewer is in</label>
            <select id="pv-city" className="field" value={city} onChange={(e) => setCity(e.target.value)}>{markets.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}<option value="">An area we cannot tell</option></select></div>
        )}
        <div className={local ? "" : "col-span-2"}><label className="label" htmlFor="pv-at">At (blank is now)</label><input id="pv-at" type="datetime-local" className="field" value={at} onChange={(e) => setAt(e.target.value)} /></div>
      </div>
      <div className="mx-auto mt-4 w-full max-w-[320px] overflow-hidden rounded-[28px] border-[6px] border-[#2a2d36] bg-[#faf6ef]">
        <iframe title="Page preview" sandbox="" srcDoc={doc} className="block h-[560px] w-full border-0" />
      </div>
      <p className="mt-3 text-[12px] text-mute" role="status">
        {res?.same === true ? "The saved draft and the live page are identical for this viewer." : res?.same === false ? "The saved draft differs from the live page for this viewer. Publish to update scans." : "Not published yet: scans of this moment's codes get the default page."}
      </p>
    </section>
  );
}

/** Draws an SVG to a PNG in the browser and returns the blob plus its pixels over a background, for decoding. */
async function rasterize(svg: string, w: number, h: number): Promise<{ blob: Blob; over: (bg: string) => { data: Uint8Array; width: number; height: number } }> {
  const img = new Image();
  img.src = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  await img.decode();
  const canvas = Object.assign(document.createElement("canvas"), { width: w, height: h });
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(img, 0, 0, w, h);
  URL.revokeObjectURL(img.src);
  const blob = await new Promise<Blob>((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error("png"))), "image/png"));
  return {
    blob,
    over: (bg) => {
      const c2 = Object.assign(document.createElement("canvas"), { width: w, height: h });
      const x = c2.getContext("2d")!;
      x.fillStyle = bg; x.fillRect(0, 0, w, h); x.drawImage(canvas, 0, 0);
      const d = x.getImageData(0, 0, w, h);
      return { data: new Uint8Array(d.data.buffer.slice(0)), width: w, height: h };
    },
  };
}

function Export({ data, cardLabel, cardHint, onCard, canEdit }: { data: Data; cardLabel: string; cardHint: string; onCard: (k: "cardLabel" | "cardHint", v: string) => void; canEdit: boolean }) {
  const [msg, setMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const mine = data.pack.manifest.moments.find((m) => m.id === data.id);
  const download = (blob: Blob, name: string) => { const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); };
  async function png(frame: "16:9" | "9:16" | "card") {
    if (!mine) return;
    setMsg("Checking the code…");
    try {
      const [svg, w, h, name] = frame === "card" ? [data.card.svg, data.card.width, data.card.height, mine.frames["16:9"]!.file.replace("overlay-16x9", "card")] : [data.frames[frame], mine.frames[frame]!.frame.w, mine.frames[frame]!.frame.h, mine.frames[frame]!.file];
      const out = await rasterize(svg, w, h);
      const { decodePixels } = await import("../../../qr/verify");
      // The file is decoded over light, dark and mid backgrounds before it is handed over.
      for (const bg of ["#ffffff", "#101010", "#7a7a7a"]) {
        if (decodePixels(out.over(bg)) !== data.videoUrl) { setMsg("This file did not read back as the right code, so it was not downloaded. Reload and try again."); return; }
      }
      download(out.blob, name);
      setMsg(`Downloaded ${name}. It read back correctly over light, dark and grey.`);
    } catch { setMsg("The file could not be made in this browser."); }
  }
  const copy = (what: string, value: string) => navigator.clipboard.writeText(value).then(() => { setCopied(what); setTimeout(() => setCopied(null), 2000); });
  if (!mine) return (
    <section className="panel mt-10 p-5" aria-label="Export">
      <h2 className="text-[17px] font-semibold">4. Link for the description</h2>
      <p className="mt-1 text-[14px] text-mute">This moment is link only: there is no code to place on the video. Paste these lines into the video's description or a pinned comment.{data.draft.linkOnly ? "" : " Save the draft to bring back the on-video code."}</p>
      <div className="mt-4 grid max-w-xl gap-3">
        <div><button type="button" className="btn-quiet" onClick={() => copy("description", data.pack.description)}>{copied === "description" ? "Copied" : "Copy description lines"}</button></div>
        <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-all rounded-xl border border-line bg-ink p-3 text-[12px] text-mute">{data.pack.description}</pre>
        <p className="text-[13px]"><span className="text-mute">Description link:</span> <span className="break-all font-mono">{data.descriptionUrl}</span></p>
        <p className="text-[12px] text-mute">Links in a Shorts description are often not tappable; put the link in a pinned comment or the channel's link area there.</p>
      </div>
    </section>
  );
  return (
    <section className="panel mt-10 p-5" aria-label="Export">
      <h2 className="text-[17px] font-semibold">4. Export for the video</h2>
      <p className="mt-1 text-[14px] text-mute">The on-video code and the description link are separate, so each is counted on its own. Both always open this moment.</p>
      <div className="mt-5 grid gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div>
          <div className="relative aspect-video overflow-hidden rounded-xl border border-line bg-[linear-gradient(135deg,#2b3340,#11141a)]" role="img" aria-label="Where the card sits in a 16:9 frame">
            <div className="absolute" style={{ right: "5%", bottom: "5%", width: `${(data.card.width / 1920) * 100}%` }} dangerouslySetInnerHTML={{ __html: data.card.svg.replace(/width="\d+" height="\d+"/, 'width="100%"') }} />
          </div>
          <p className="mt-2 text-[12px] text-mute">Bottom right, inside the safe area. {mine.qr.modules} × {mine.qr.modules} modules at {mine.qr.pixelsPerModule} px each on a 1080p frame. On vertical video it sits clear of the buttons and caption.</p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div><label className="label" htmlFor="f-cardLabel">Text beside the code</label><input id="f-cardLabel" className="field" maxLength={22} placeholder={data.cardLabel} value={cardLabel} disabled={!canEdit} onChange={(e) => onCard("cardLabel", e.target.value)} /></div>
            <div><label className="label" htmlFor="f-cardHint">Small line</label><input id="f-cardHint" className="field" maxLength={26} placeholder="Scan for this near you" value={cardHint} disabled={!canEdit} onChange={(e) => onCard("cardHint", e.target.value)} /></div>
          </div>
          <p className="mt-1 text-[12px] text-mute">Save the draft to see new text on the card.</p>
          <div className="mt-5 border-t border-line pt-4" id="overlay-scan-check">
            <h3 className="text-[15px] font-semibold">Will it scan from the video?</h3>
            <ScanResult result={checkOnScreen({ heightShare: (mine.qr.pixelsPerModule * (mine.qr.modules + 8)) / 1080, seconds: data.draft.endSec - data.draft.startSec, modules: mine.qr.modules, insideSafeArea: true })} />
          </div>
        </div>
        <div className="grid content-start gap-3">
          <div className="grid gap-2 sm:grid-cols-3">
            <button type="button" className="btn-quiet" onClick={() => png("16:9")}>Overlay 16:9</button>
            <button type="button" className="btn-quiet" onClick={() => png("9:16")}>Overlay 9:16</button>
            <button type="button" className="btn-quiet" onClick={() => png("card")}>Card only</button>
          </div>
          <p className="text-[12px] text-mute">Transparent PNGs at full frame size. Show the overlay from {stamp(data.draft.startSec)} to {stamp(data.draft.endSec)}.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-quiet" onClick={() => download(new Blob([JSON.stringify(data.pack.manifest, null, 2)], { type: "application/json" }), "manifest.json")}>Timing manifest</button>
            <button type="button" className="btn-quiet" onClick={() => copy("description", data.pack.description)}>{copied === "description" ? "Copied" : "Copy description lines"}</button>
          </div>
          <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-all rounded-xl border border-line bg-ink p-3 text-[12px] text-mute">{data.pack.description}</pre>
          <dl className="grid gap-1 text-[13px]">
            <div className="flex flex-wrap gap-x-2"><dt className="text-mute">On-video code:</dt><dd className="break-all font-mono">{data.videoUrl}</dd></div>
            <div className="flex flex-wrap gap-x-2"><dt className="text-mute">Description link:</dt><dd className="break-all font-mono">{data.descriptionUrl}</dd></div>
          </dl>
          <p className="text-[12px] text-mute">Links in a Shorts description are often not tappable; put the link in a pinned comment or the channel's link area there.</p>
          {msg && <p className="text-[13px] text-white" role="status">{msg}</p>}
        </div>
      </div>
    </section>
  );
}
