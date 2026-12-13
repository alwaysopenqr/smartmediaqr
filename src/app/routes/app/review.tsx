import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { DAY_NAMES, hoursLine, type IndexEntry } from "../../../lib/moment-domain";
import { marketById } from "../../../moments/markets";
import { ErrorLine, Shell, useAction } from "../../components/ui";
import { PhotoUpload } from "../../components/photo-upload";
import { editEntry, getReview, reviewEntry, seedDemo, setEntryPhoto } from "../../server/fns";

export const Route = createFileRoute("/app/review")({ loader: () => getReview(), component: ReviewPage });

function ReviewPage() {
  const { account, pending, approved } = Route.useLoaderData();
  const decide = useServerFn(reviewEntry), seed = useServerFn(seedDemo);
  const action = useAction<null>(), seeding = useAction<number>();
  const [seeded, setSeeded] = useState<number | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [photoFor, setPhotoFor] = useState<string | null>(null);
  const where = (m: string | null) => (m ? marketById(m)?.name ?? m : "Everywhere");
  return (
    <Shell account={account.name} crumbs={[{ label: "Campaigns", to: "/app" }, { label: "Index review" }]}>
      <p className="eyebrow">Reviewed index</p>
      <h1 className="mt-2 text-[30px] font-semibold tracking-tight">Index review</h1>
      <p className="mt-2 max-w-2xl text-[15px] text-mute">Only approved entries can appear on a page. Approve an entry when its source shows this exact item at this exact place. Approval changes no live page: each creator publishes when ready.</p>

      <section className="mt-8">
        <h2 className="text-[17px] font-semibold">Waiting for review ({pending.length})</h2>
        {pending.length === 0 ? <p className="mt-2 text-[14px] text-mute">Nothing is waiting.</p> : (
          <ul className="mt-3 grid gap-2">
            {pending.map((e) => (
              <li key={e.id} className="panel flex flex-wrap items-center justify-between gap-4 px-5 py-4">
                <div className="min-w-0 text-[14px]">
                  <p className="font-semibold text-white">{e.result.name}{e.result.branch ? `, ${e.result.branch}` : ""} <span className="font-normal text-mute">· {where(e.market)}</span></p>
                  <p className="text-mute">Subject “{e.subject}”{e.aliases.length ? ` (also ${e.aliases.join(", ")})` : ""} · item “{e.result.item.name}”</p>
                  <p className="text-mute">Source: {e.result.source} · checked {e.result.verifiedOn}{e.result.actions.site ? <> · <a className="break-all underline" href={e.result.actions.site} target="_blank" rel="noreferrer noopener">{e.result.actions.site}</a></> : null}</p>
                </div>
                <div className="flex gap-2">
                  <button className="btn-quiet" aria-expanded={editing === e.id} onClick={() => setEditing(editing === e.id ? null : e.id)}>Edit facts</button>
                  <button className="btn" disabled={action.busy} onClick={() => action.run(() => decide({ data: { id: e.id, decision: "approved" } }))}>Approve</button>
                  <button className="btn-quiet" disabled={action.busy} onClick={() => action.run(() => decide({ data: { id: e.id, decision: "rejected" } }))}>Reject</button>
                </div>
                {editing === e.id && <EditFacts entry={e} onDone={() => setEditing(null)} />}
              </li>
            ))}
          </ul>
        )}
        <ErrorLine error={action.error} />
      </section>

      <section className="mt-10">
        <h2 className="text-[17px] font-semibold">Approved ({approved.length})</h2>
        <ul className="mt-3 grid gap-1.5 text-[14px]">
          {approved.map((e) => (
            <li key={e.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 border-b border-line py-2">
              <span><span className="font-medium text-white">{e.result.name}</span> · {e.result.item.name} <span className="text-mute">· “{e.subject}” · {where(e.market)}{e.result.synthetic ? " · sample" : ""}</span></span>
              <span className="flex gap-4">
                <button className="min-h-11 text-[13px] text-mute underline-offset-4 hover:text-white hover:underline" aria-expanded={editing === e.id} onClick={() => setEditing(editing === e.id ? null : e.id)}>Edit facts</button>
                <button className="min-h-11 text-[13px] text-mute underline-offset-4 hover:text-white hover:underline" aria-expanded={photoFor === e.id} onClick={() => setPhotoFor(photoFor === e.id ? null : e.id)}>{e.result.photo.url ? "Photo ✓" : "Add photo"}</button>
                <button className="min-h-11 text-[13px] text-mute underline-offset-4 hover:text-white hover:underline" disabled={action.busy} onClick={() => action.run(() => decide({ data: { id: e.id, decision: "rejected" } }))}>Withdraw</button>
              </span>
              {editing === e.id && <EditFacts entry={e} onDone={() => setEditing(null)} />}
              {photoFor === e.id && <EditPhoto entry={e} onDone={() => setPhotoFor(null)} />}
            </li>
          ))}
        </ul>
      </section>

      <section className="panel mt-10 p-5">
        <h2 className="text-[17px] font-semibold">Demo data</h2>
        <p className="mt-1 text-[14px] text-mute">Loads the three demos (soup dumplings in four cities, the Rome to Florence leg, the shelf build) as approved entries. Every business in them is invented and labelled as a sample on the page.</p>
        <button className="btn-quiet mt-3" disabled={seeding.busy} onClick={() => seeding.run(() => seed(), (n) => setSeeded(n))}>{seeding.busy ? "Loading…" : "Load demo entries"}</button>
        {seeded != null && <p className="mt-2 text-[13px] text-emerald-300" role="status">{seeded === 0 ? "Already loaded." : `Added ${seeded} sample entries.`}</p>}
        <ErrorLine error={seeding.error} />
      </section>
    </Shell>
  );
}

/** Hours, pickup, whether the item is still offered, and when and where that was checked. */
function EditFacts({ entry, onDone }: { entry: IndexEntry; onDone: () => void }) {
  const r = entry.result;
  const save = useServerFn(editEntry), saving = useAction<null>();
  const [f, setF] = useState({
    source: r.source, verifiedOn: r.verifiedOn, timeZone: r.timeZone, detail: r.item.detail ?? "", price: r.item.price ?? "",
    hoursVerified: !!r.hours, hours: DAY_NAMES.map((_, i) => hoursLine(r.hours?.[i as 0])), pickup: r.pickup === true,
    itemRemovedOn: r.itemRemovedOn ?? "", removedNote: r.removedNote ?? "",
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const id = (k: string) => `e-${entry.id}-${k}`;
  const isPlace = (r.type ?? "place") === "place";
  return (
    <form className="mt-3 grid w-full basis-full gap-4 rounded-xl border border-line bg-ink p-4 text-[14px]" onSubmit={(ev) => { ev.preventDefault(); saving.run(() => save({ data: { id: entry.id, edit: f } }), onDone); }}>
      <p className="text-[13px] text-mute">Change only what the source shows. Saving changes no live page: a creator's page picks this up the next time they publish.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label className="label" htmlFor={id("source")}>Where this was checked</label><input id={id("source")} className="field" maxLength={80} required value={f.source} onChange={(e) => set("source", e.target.value)} /></div>
        <div><label className="label" htmlFor={id("verifiedOn")}>Checked on</label><input id={id("verifiedOn")} className="field" type="date" required value={f.verifiedOn} onChange={(e) => set("verifiedOn", e.target.value)} /></div>
        <div><label className="label" htmlFor={id("detail")}>Item detail</label><input id={id("detail")} className="field" maxLength={240} value={f.detail} onChange={(e) => set("detail", e.target.value)} /></div>
        <div><label className="label" htmlFor={id("price")}>Price</label><input id={id("price")} className="field" maxLength={20} value={f.price} onChange={(e) => set("price", e.target.value)} /></div>
      </div>
      {isPlace && (
        <fieldset className="grid gap-3">
          <legend className="label">Opening hours</legend>
          <label className="flex min-h-11 items-center gap-3"><input type="checkbox" className="size-5 accent-[#f5b942]" checked={f.hoursVerified} onChange={(e) => set("hoursVerified", e.target.checked)} /><span>Hours are verified from the source</span></label>
          {f.hoursVerified ? (
            <div className="grid gap-2 sm:grid-cols-2">
              {DAY_NAMES.map((d, i) => (
                <div key={d} className="flex items-center gap-2"><label className="w-24 text-mute" htmlFor={id(`h${i}`)}>{d}</label><input id={id(`h${i}`)} className="field" placeholder="Closed" value={f.hours[i]} onChange={(e) => set("hours", f.hours.map((x, n) => (n === i ? e.target.value : x)))} /></div>
              ))}
              <p className="text-[12px] text-mute sm:col-span-2">Write 11:00-21:00, or 11:00-14:30, 17:00-22:00 for a split day. Leave a day blank when closed.</p>
              <div className="sm:col-span-2"><label className="label" htmlFor={id("tz")}>Time zone</label><input id={id("tz")} className="field" value={f.timeZone} onChange={(e) => set("timeZone", e.target.value)} /></div>
            </div>
          ) : <p className="text-[12px] text-mute">Without verified hours the page says "Hours not verified" and never shows open or closed.</p>}
          <label className="flex min-h-11 items-center gap-3"><input type="checkbox" className="size-5 accent-[#f5b942]" checked={f.pickup} onChange={(e) => set("pickup", e.target.checked)} /><span>Pickup ordering is verified</span></label>
        </fieldset>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label className="label" htmlFor={id("removed")}>No longer offered since</label><input id={id("removed")} className="field" type="date" value={f.itemRemovedOn} onChange={(e) => set("itemRemovedOn", e.target.value)} /><p className="mt-1 text-[12px] text-mute">Set a date and the page stops showing this as a match and says so plainly.</p></div>
        <div><label className="label" htmlFor={id("note")}>What to say (optional)</label><input id={id("note")} className="field" maxLength={120} placeholder="was discontinued by its maker" value={f.removedNote} onChange={(e) => set("removedNote", e.target.value)} /></div>
      </div>
      <div className="flex gap-2"><button className="btn" disabled={saving.busy}>{saving.busy ? "Saving…" : "Save facts"}</button><button type="button" className="btn-quiet" onClick={onDone}>Cancel</button></div>
      <ErrorLine error={saving.error} />
    </form>
  );
}

/** A permitted photo for one entry, with the record of why it may be used. */
function EditPhoto({ entry, onDone }: { entry: IndexEntry; onDone: () => void }) {
  const r = entry.result;
  const save = useServerFn(setEntryPhoto), saving = useAction<null>();
  const [f, setF] = useState({ url: r.photo.url ?? "", kind: r.photo.kind === "licensed" ? "licensed" : "merchant", credit: r.photo.credit ?? "", alt: r.photo.alt ?? "", basis: r.photoPermission?.basis ?? "" });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const id = (k: string) => `ph-${entry.id}-${k}`;
  return (
    <form className="mt-3 grid w-full gap-4 rounded-xl border border-line p-4 text-[14px]" aria-label={`Photo for ${r.name}`} onSubmit={(e) => { e.preventDefault(); void saving.run(() => save({ data: { id: entry.id, photo: f } }), onDone); }}>
      <p className="text-mute">Only a photo the business supplied or one you hold a licence for. Never a photo taken from another site, and never a generated image. It reaches a page when its creator next publishes.</p>
      <div className="flex flex-wrap items-center gap-4">
        {f.url && <img src={f.url} alt="" className="h-20 w-32 rounded-lg object-cover" />}
        <PhotoUpload id={id("up")} target="index" has={!!f.url} onUploaded={(url) => setF((x) => ({ ...x, url }))} />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label className="label" htmlFor={id("kind")}>Where it comes from</label><select id={id("kind")} className="field" value={f.kind} onChange={set("kind")}><option value="merchant">Supplied by the business</option><option value="licensed">Licensed</option></select></div>
        <div><label className="label" htmlFor={id("credit")}>Credit</label><input id={id("credit")} className="field" maxLength={60} placeholder="Sample Dumpling House" value={f.credit} onChange={set("credit")} /></div>
      </div>
      <div><label className="label" htmlFor={id("alt")}>What the photo shows</label><input id={id("alt")} className="field" maxLength={120} placeholder="A steamer basket of soup dumplings" value={f.alt} onChange={set("alt")} /></div>
      <div><label className="label" htmlFor={id("basis")}>Why it may be used (kept here, never shown)</label><input id={id("basis")} className="field" maxLength={240} placeholder="Owner emailed it on 12 Dec and agreed to its use on this page" value={f.basis} onChange={set("basis")} /></div>
      <div className="flex flex-wrap gap-2">
        <button className="btn" disabled={saving.busy || !f.url}>{saving.busy ? "Saving…" : "Save photo"}</button>
        {r.photo.url && <button type="button" className="btn-quiet" disabled={saving.busy} onClick={() => saving.run(() => save({ data: { id: entry.id, photo: { remove: true } } }), onDone)}>Remove photo</button>}
        <button type="button" className="btn-quiet" onClick={onDone}>Cancel</button>
      </div>
      <ErrorLine error={saving.error} />
    </form>
  );
}
