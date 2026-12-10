import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { DEFAULT_ACCENT, PAGE, PAGE_TYPES, PAGE_TYPE_LABEL, parsePage, type PageModel, type PageType } from "../../../pages/model";
import { renderPage } from "../../../pages/render";
import { ErrorLine, Shell, useAction } from "../../components/ui";
import { getPlacement, saveDestination } from "../../server/fns";

export const Route = createFileRoute("/app/page/$id")({ loader: ({ params }) => getPlacement({ data: { id: params.id } }), component: PageEditor });

type Draft = Record<"business" | "headline" | "body" | "photoUrl" | "photoAlt" | "accent" | "code" | "terms" | "endDay" | "phone" | "hours" | "linkLabel" | "linkUrl", string> & { type: PageType };

const pad = (n: number) => String(n).padStart(2, "0");
/** The offer's last day, as the date field shows it (the viewer's own zone). */
const dayOf = (iso: string) => { const d = new Date(iso); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
/** Good through the end of that day, local time. */
const endOfDay = (day: string) => { const d = new Date(`${day}T23:59:59`); return Number.isNaN(d.getTime()) ? "" : d.toISOString(); };

function draftOf(p: PageModel | undefined, business: string): Draft {
  return {
    type: p?.type ?? "offer", business: p?.business ?? business, headline: p?.headline ?? "", body: p?.body ?? "",
    photoUrl: p?.photoUrl ?? "", photoAlt: p?.photoAlt ?? "", accent: p?.accent ?? DEFAULT_ACCENT, code: p?.code ?? "", terms: p?.terms ?? "",
    endDay: "", phone: p?.phone ?? "", hours: p?.hours ?? "", linkLabel: p?.linkLabel ?? "", linkUrl: p?.linkUrl ?? "",
  };
}
const modelInput = (d: Draft) => ({ ...d, ends: d.endDay ? endOfDay(d.endDay) : "" });

function PageEditor() {
  const { account, campaign, placement, role, scanUrl } = Route.useLoaderData();
  const saved = placement.destination?.kind === "page" ? placement.destination.page : undefined;
  const [draft, setDraft] = useState<Draft>(() => draftOf(saved, account.name));
  // The end day is shown in the viewer's zone, so it is filled in after the page loads.
  useEffect(() => { if (saved?.ends) setDraft((d) => ({ ...d, endDay: dayOf(saved.ends!) })); }, [saved?.ends]);
  const [done, setDone] = useState(false);
  const save = useServerFn(saveDestination);
  const action = useAction<null>();
  const canEdit = role !== "viewer";
  const set = (key: keyof Draft) => (e: { target: { value: string } }) => { setDraft((d) => ({ ...d, [key]: e.target.value })); setDone(false); };

  // The preview is drawn by the same function that draws the published page, from the same checked model.
  const checked = useMemo(() => {
    try { const { page, warnings } = parsePage(modelInput(draft)); return { html: renderPage(page), warnings, missing: null as string | null }; }
    catch (e) { return { html: null, warnings: [] as string[], missing: e instanceof Error ? e.message : "Something is missing." }; }
  }, [draft]);

  function publish(e: FormEvent) {
    e.preventDefault(); setDone(false);
    void action.run(() => save({ data: { scope: "placement", id: placement.id, destination: { kind: "page", page: modelInput(draft) } } }), () => setDone(true));
  }

  return (
    <Shell account={account.name} crumbs={[{ label: "Campaigns", to: "/app" }, { label: campaign.name, to: "/app/c/$id", params: { id: campaign.id } }, { label: placement.name, to: "/app/p/$id", params: { id: placement.id } }, { label: "Page" }]}>
      <p className="eyebrow">Landing page</p>
      <h1 className="mt-2 text-[30px] font-semibold tracking-tight">The page this code opens</h1>
      <p className="mt-1 text-[15px] text-mute">Fill in what you have. The phone on the right is exactly what a scan will open.</p>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_340px]">
        <form id="page-form" className="panel grid content-start gap-4 p-5" onSubmit={publish}>
          <fieldset disabled={!canEdit} className="grid gap-4">
            <div>
              <span className="label">What is the page for?</span>
              <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="What is the page for?">
                {PAGE_TYPES.map((t) => (
                  <button key={t} type="button" role="radio" aria-checked={draft.type === t} id={`type-${t}`}
                    className={`min-h-11 rounded-xl border px-3 text-[15px] font-medium ${draft.type === t ? "border-signal bg-signal/10 text-white" : "border-line text-mute"}`}
                    onClick={() => { setDraft((d) => ({ ...d, type: t })); setDone(false); }}>{PAGE_TYPE_LABEL[t]}</button>
                ))}
              </div>
            </div>
            <Field id="pg-business" label="Business name" value={draft.business} onChange={set("business")} max={PAGE.business} />
            <Field id="pg-headline" label="Headline" value={draft.headline} onChange={set("headline")} max={PAGE.headline}
              placeholder={draft.type === "offer" ? "Two croissants for the price of one" : "Burst pipe? We answer in two rings."} />
            <div>
              <label className="label" htmlFor="pg-body">A line or two more (optional)</label>
              <textarea id="pg-body" className="field" rows={2} maxLength={PAGE.body} value={draft.body} onChange={set("body")} />
            </div>
            {draft.type === "offer" && (<>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="pg-code" label="Code to show at the counter" value={draft.code} onChange={set("code")} max={PAGE.code} placeholder="BUTTER2" />
                <div>
                  <label className="label" htmlFor="pg-ends">Last day of the offer</label>
                  <input id="pg-ends" type="date" className="field" value={draft.endDay} onChange={set("endDay")} />
                </div>
              </div>
              <div>
                <label className="label" htmlFor="pg-terms">Small print (optional)</label>
                <textarea id="pg-terms" className="field" rows={2} maxLength={PAGE.terms} value={draft.terms} onChange={set("terms")} />
              </div>
            </>)}
            {draft.type === "call" && (
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="pg-phone" label="Phone number" value={draft.phone} onChange={set("phone")} max={30} placeholder="(949) 555-0100" inputMode="tel" />
                <Field id="pg-hours" label="When someone answers" value={draft.hours} onChange={set("hours")} max={PAGE.hours} placeholder="24 hours, every day" />
              </div>
            )}
            <Field id="pg-photo" label="Your photo, by web address (optional)" value={draft.photoUrl} onChange={set("photoUrl")} max={2000} placeholder="https://yourbusiness.com/photo.jpg" inputMode="url" />
            {draft.photoUrl.trim() && <Field id="pg-alt" label="What the photo shows" value={draft.photoAlt} onChange={set("photoAlt")} max={PAGE.alt} />}
            <div className="grid gap-4 sm:grid-cols-[1fr_1fr_auto]">
              <Field id="pg-link" label="A button to your site (optional)" value={draft.linkUrl} onChange={set("linkUrl")} max={2000} placeholder="yourbusiness.com/menu" inputMode="url" />
              <Field id="pg-link-label" label="Button text" value={draft.linkLabel} onChange={set("linkLabel")} max={PAGE.linkLabel} placeholder="See the menu" />
              <div>
                <label className="label" htmlFor="pg-accent">Brand colour</label>
                <input id="pg-accent" type="color" className="h-11 w-16 cursor-pointer rounded-xl border border-line bg-ink p-1" value={draft.accent} onChange={set("accent")} />
              </div>
            </div>
          </fieldset>

          {checked.warnings.length > 0 && (
            <div id="page-warnings" className="rounded-xl border border-line px-4 py-3">
              <p className="text-[13px] font-semibold text-white">Worth fixing, but you can publish now</p>
              <ul className="mt-1.5 grid gap-1 text-[13px] text-mute">{checked.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <button className="btn" disabled={!canEdit || action.busy || !!checked.missing}>{action.busy ? "Publishing…" : "Publish this page"}</button>
            {checked.missing && <span id="page-missing" className="text-[14px] text-mute">{checked.missing}</span>}
            {done && <span role="status" className="text-[14px] text-emerald-300">Published. Scans of this code open it within 30 seconds.</span>}
          </div>
          <ErrorLine error={action.error} />
          <p className="text-[13px] text-mute">
            {draft.type === "offer" && draft.endDay ? "After the last day, this code moves on to the campaign's evergreen destination by itself. " : ""}
            <Link to="/app/p/$id" params={{ id: placement.id }} className="underline underline-offset-4 hover:text-white">Back to the code</Link>
          </p>
        </form>

        <aside className="lg:sticky lg:top-6 lg:self-start" aria-label="Preview">
          <div className="mx-auto w-full max-w-[340px] overflow-hidden rounded-[36px] border-[6px] border-[#23272f] bg-black">
            {checked.html
              ? <iframe id="page-preview" title="Preview of the page" sandbox="allow-scripts" srcDoc={checked.html} className="block h-[640px] w-full bg-white" />
              : <div id="page-preview-empty" className="grid h-[640px] place-items-center px-8 text-center text-[14px] text-mute">{checked.missing}</div>}
          </div>
          <p className="mt-3 break-all text-center font-mono text-[12px] text-mute">{scanUrl}</p>
        </aside>
      </div>
    </Shell>
  );
}

function Field({ id, label, value, onChange, max, placeholder, inputMode }: {
  id: string; label: string; value: string; onChange: (e: { target: { value: string } }) => void; max: number; placeholder?: string; inputMode?: "url" | "tel";
}) {
  return (
    <div>
      <label className="label" htmlFor={id}>{label}</label>
      <input id={id} className="field" value={value} onChange={onChange} maxLength={max} placeholder={placeholder} inputMode={inputMode} autoCapitalize={inputMode ? "none" : undefined} />
    </div>
  );
}
