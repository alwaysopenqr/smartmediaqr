import { useServerFn } from "@tanstack/react-start";
import { PhotoUpload } from "./photo-upload";
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { DEFAULT_ACCENT, PAGE, PAGE_TYPES, PAGE_TYPE_LABEL, parsePage, type PageModel, type PageType } from "../../pages/model";
import { renderPage } from "../../pages/render";
import { ErrorLine, Shell, useAction } from "./ui";
import { saveDestination } from "../server/fns";


type Draft = Record<"business" | "headline" | "body" | "photoUrl" | "photoAlt" | "accent" | "code" | "terms" | "endDay" | "phone" | "hours" | "linkLabel" | "linkUrl" | "actionUrl" | "actionLabel" | "startsLocal" | "venue" | "address" | "price" | "wasPrice" | "runtime" | "iosUrl" | "androidUrl" | "ask", string> & { type: PageType };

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
    actionUrl: p?.actionUrl ?? "", actionLabel: p?.actionLabel ?? "", startsLocal: "", venue: p?.venue ?? "", address: p?.address ?? "",
    price: p?.price ?? "", wasPrice: p?.wasPrice ?? "", runtime: p?.runtime ?? "", iosUrl: p?.iosUrl ?? "", androidUrl: p?.androidUrl ?? "", ask: p?.ask ?? "",
  };
}
/** An ISO time as a datetime-local value in the viewer's zone. */
const localOf = (iso: string) => { const d = new Date(iso); return `${dayOf(iso)}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const startOf = (local: string) => { const d = new Date(local); return Number.isNaN(d.getTime()) ? "" : d.toISOString(); };
/** The event is written out in the zone of whoever sets it up: the advertiser is where the event is. */
const modelInput = (d: Draft) => ({ ...d, ends: d.endDay ? endOfDay(d.endDay) : "", starts: d.startsLocal ? startOf(d.startsLocal) : "", zone: Intl.DateTimeFormat().resolvedOptions().timeZone });
const HEADLINE_HINT: Record<PageType, string> = {
  offer: "Two croissants for the price of one", call: "Burst pipe? We answer in two rings.", book: "A table by the wood oven, any night this week",
  event: "The Night Market returns", shop: "The everyday canvas tote", video: "See the new model on the coast road", app: "Order ahead, skip the line", lead: "Get a free quote today",
};
const MAIN_FIELD: Partial<Record<PageType, { label: string; hint: string; button: string }>> = {
  book: { label: "Your booking page", hint: "yourbusiness.com/reserve", button: "Book now" }, event: { label: "Where to get tickets (optional)", hint: "yourbusiness.com/tickets", button: "Get tickets" },
  shop: { label: "Where to buy it", hint: "yourshop.com/product", button: "Buy now" }, video: { label: "The video's address", hint: "youtu.be/…", button: "Watch now" },
};

export interface PageEditorProps {
  /** A code's own page, a campaign's evergreen page, or the account's default page. */
  scope: "placement" | "campaign" | "account"; id?: string;
  saved: PageModel | undefined; accountName: string; canEdit: boolean;
  crumbs: { label: string; to?: string; params?: Record<string, string> }[];
  title: string; back: ReactNode; caption: string;
}

/** The one landing-page editor: the form on the left, and on the right exactly what a scan will open. */
export function PageEditor({ scope, id, saved, accountName, canEdit, crumbs, title, back, caption }: PageEditorProps) {
  // An evergreen or default page never ends: no event pages, and an offer there has no last day.
  const lasting = scope !== "placement";
  const types = PAGE_TYPES.filter((t) => !(lasting && t === "event"));
  const [draft, setDraft] = useState<Draft>(() => draftOf(saved && types.includes(saved.type) ? saved : undefined, accountName));
  // The end day is shown in the viewer's zone, so it is filled in after the page loads.
  useEffect(() => { setDraft((d) => ({ ...d, endDay: saved?.ends ? dayOf(saved.ends) : d.endDay, startsLocal: saved?.starts ? localOf(saved.starts) : d.startsLocal })); }, [saved?.ends, saved?.starts]);
  const [done, setDone] = useState(false);
  const save = useServerFn(saveDestination);
  const action = useAction<null>();
  const set = (key: keyof Draft) => (e: { target: { value: string } }) => { setDraft((d) => ({ ...d, [key]: e.target.value })); setDone(false); };

  // The preview is drawn by the same function that draws the published page, from the same checked model.
  const checked = useMemo(() => {
    try { const { page, warnings } = parsePage(lasting ? { ...modelInput(draft), ends: "" } : modelInput(draft)); return { html: renderPage(page), warnings, missing: null as string | null }; }
    catch (e) { return { html: null, warnings: [] as string[], missing: e instanceof Error ? e.message : "Something is missing." }; }
  }, [draft, lasting]);

  function publish(e: FormEvent) {
    e.preventDefault(); setDone(false);
    void action.run(() => save({ data: { scope, id, destination: { kind: "page", page: lasting ? { ...modelInput(draft), ends: "" } : modelInput(draft) } } }), () => setDone(true));
  }

  return (
    <Shell account={accountName} crumbs={crumbs}>
      <p className="eyebrow">Landing page</p>
      <h1 className="mt-2 text-[30px] font-semibold tracking-tight">{title}</h1>
      <p className="mt-1 text-[15px] text-mute">Fill in what you have. The phone on the right is exactly what a scan will open.</p>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_340px]">
        <form id="page-form" className="panel grid content-start gap-4 p-5" onSubmit={publish}>
          <fieldset disabled={!canEdit} className="grid gap-4">
            <div>
              <span className="label">What is the page for?</span>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="radiogroup" aria-label="What is the page for?">
                {types.map((t) => (
                  <button key={t} type="button" role="radio" aria-checked={draft.type === t} id={`type-${t}`}
                    className={`min-h-11 rounded-xl border px-2 text-[14px] font-medium leading-tight ${draft.type === t ? "border-signal bg-signal/10 text-white" : "border-line text-mute"}`}
                    onClick={() => { setDraft((d) => ({ ...d, type: t })); setDone(false); }}>{PAGE_TYPE_LABEL[t]}</button>
                ))}
              </div>
            </div>
            <Field id="pg-business" label="Business name" value={draft.business} onChange={set("business")} max={PAGE.business} />
            <Field id="pg-headline" label="Headline" value={draft.headline} onChange={set("headline")} max={PAGE.headline}
              placeholder={HEADLINE_HINT[draft.type]} />
            <div>
              <label className="label" htmlFor="pg-body">A line or two more (optional)</label>
              <textarea id="pg-body" className="field" rows={2} maxLength={PAGE.body} value={draft.body} onChange={set("body")} />
            </div>
            {draft.type === "offer" && (<>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="pg-code" label="Code to show at the counter" value={draft.code} onChange={set("code")} max={PAGE.code} placeholder="BUTTER2" />
                {!lasting && (
                  <div>
                    <label className="label" htmlFor="pg-ends">Last day of the offer</label>
                    <input id="pg-ends" type="date" className="field" value={draft.endDay} onChange={set("endDay")} />
                  </div>
                )}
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
            {MAIN_FIELD[draft.type] && (
              <div className="grid gap-4 sm:grid-cols-[2fr_1fr]">
                <Field id="pg-action" label={MAIN_FIELD[draft.type]!.label} value={draft.actionUrl} onChange={set("actionUrl")} max={2000} placeholder={MAIN_FIELD[draft.type]!.hint} inputMode="url" />
                <Field id="pg-action-label" label="Button text" value={draft.actionLabel} onChange={set("actionLabel")} max={PAGE.linkLabel} placeholder={MAIN_FIELD[draft.type]!.button} />
              </div>
            )}
            {draft.type === "book" && (
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="pg-hours" label="When you are open (optional)" value={draft.hours} onChange={set("hours")} max={PAGE.hours} placeholder="Tue to Sun, 5 to 10 PM" />
                <Field id="pg-phone" label="Phone number (optional)" value={draft.phone} onChange={set("phone")} max={30} placeholder="(949) 555-0100" inputMode="tel" />
              </div>
            )}
            {draft.type === "event" && (<>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="label" htmlFor="pg-starts">When it starts</label>
                  <input id="pg-starts" type="datetime-local" className="field" value={draft.startsLocal} onChange={set("startsLocal")} />
                </div>
                <Field id="pg-venue" label="Venue" value={draft.venue} onChange={set("venue")} max={PAGE.venue} placeholder="Sample Fairgrounds" />
              </div>
              <Field id="pg-address" label="Address (for directions)" value={draft.address} onChange={set("address")} max={PAGE.address} placeholder="100 Fair Drive, Costa Mesa" />
            </>)}
            {draft.type === "shop" && (
              <div className="grid grid-cols-2 gap-4">
                <Field id="pg-price" label="Price" value={draft.price} onChange={set("price")} max={PAGE.price} placeholder="$48" />
                <Field id="pg-was" label="Was (optional)" value={draft.wasPrice} onChange={set("wasPrice")} max={PAGE.price} placeholder="$60" />
              </div>
            )}
            {draft.type === "video" && <Field id="pg-runtime" label="How long it runs (optional)" value={draft.runtime} onChange={set("runtime")} max={PAGE.runtime} placeholder="2 min" />}
            {draft.type === "lead" && (<>
              <div className="grid gap-4 sm:grid-cols-[2fr_1fr]">
                <Field id="pg-ask" label="A question of your own (optional)" value={draft.ask} onChange={set("ask")} max={PAGE.ask} placeholder="What do you need done?" />
                <Field id="pg-action-label" label="Button text" value={draft.actionLabel} onChange={set("actionLabel")} max={PAGE.linkLabel} placeholder="Send" />
              </div>
              <p className="text-[13px] text-mute">The form asks for a name, a phone number and an optional email. What people send appears on this code's screen, and is deleted after 90 days.</p>
            </>)}
            {draft.type === "app" && (
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="pg-ios" label="App Store address" value={draft.iosUrl} onChange={set("iosUrl")} max={2000} placeholder="apps.apple.com/app/…" inputMode="url" />
                <Field id="pg-android" label="Google Play address" value={draft.androidUrl} onChange={set("androidUrl")} max={2000} placeholder="play.google.com/store/apps/…" inputMode="url" />
              </div>
            )}
            <div>
              <p className="label">{draft.type === "app" ? "Your app icon (optional)" : draft.type === "video" ? "A still from the video (optional)" : "Your photo (optional)"}</p>
              <PhotoUpload has={!!draft.photoUrl.trim()} onUploaded={(url) => set("photoUrl")({ target: { value: url } })} />
            </div>
            <Field id="pg-photo" label="Or paste its web address" value={draft.photoUrl} onChange={set("photoUrl")} max={2000} placeholder="https://yourbusiness.com/photo.jpg" inputMode="url" />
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
            {done && <span role="status" className="text-[14px] text-emerald-300">Published. Scans open it within 30 seconds.</span>}
          </div>
          <ErrorLine error={action.error} />
          <p className="text-[13px] text-mute">
            {!lasting && draft.type === "offer" && draft.endDay ? "After the last day, this code moves on to the campaign's evergreen destination by itself. " : ""}
            {draft.type === "event" && draft.startsLocal ? "Four hours after it starts, this code moves on to the campaign's evergreen destination by itself. " : ""}
            {lasting ? "This page has no end date: it is what people see when nothing more specific is set. " : ""}
            {back}
          </p>
        </form>

        <aside className="lg:sticky lg:top-6 lg:self-start" aria-label="Preview">
          <div className="mx-auto w-full max-w-[340px] overflow-hidden rounded-[36px] border-[6px] border-[#23272f] bg-black">
            {checked.html
              ? <iframe id="page-preview" title="Preview of the page" sandbox="allow-scripts" srcDoc={checked.html} className="block h-[640px] w-full bg-white" />
              : <div id="page-preview-empty" className="grid h-[640px] place-items-center px-8 text-center text-[14px] text-mute">{checked.missing}</div>}
          </div>
          <p className="mt-3 break-words text-center text-[12px] text-mute">{caption}</p>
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
