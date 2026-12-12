import { BulkPlacements } from "../../components/bulk-placements";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState, type FormEvent } from "react";
import { MEDIA_FIELDS, MEDIA_LABEL } from "../../../lib/domain";
import type { MediaProfile } from "../../../qr/matrix";
import { DestinationEditor, ErrorLine, Shell, SourceChip, describeDestination, useAction } from "../../components/ui";
import { stamp } from "../../../lib/moment-domain";
import { createMoment, createPlacement, getCampaign } from "../../server/fns";

export const Route = createFileRoute("/app/c/$id")({ loader: ({ params }) => getCampaign({ data: { id: params.id } }), component: CampaignPage });

const MEDIA: MediaProfile[] = ["tv", "print", "ooh", "other"];

function CampaignPage() {
  const { account, campaign, placements, role, moments, reviewer, description } = Route.useLoaderData();
  const canEdit = role !== "viewer";
  return (
    <Shell account={account.name} crumbs={[{ label: "Campaigns", to: "/app" }, { label: campaign.name }]}>
      <p className="eyebrow">Campaign</p>
      <h1 className="mt-2 text-[30px] font-semibold tracking-tight">{campaign.name}</h1>

      <section className="mt-6">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 className="text-[17px] font-semibold">Moments</h2>
          <Link to="/app/live/$id" params={{ id: campaign.id }} className="text-[14px] font-medium text-signal underline-offset-4 hover:underline">Live operator</Link>
          <Link to="/app/r/$id" params={{ id: campaign.id }} search={{ days: 28 }} className="text-[14px] font-medium text-signal underline-offset-4 hover:underline">Results</Link>
          {reviewer && <Link to="/app/review" className="text-[13px] text-mute underline-offset-4 hover:text-white hover:underline">Index review</Link>}
        </div>
        <p className="mt-1 text-[14px] text-mute">A moment is one point in a video and the useful next step it leads to. Each gets an on-video code and a description link.</p>
        {moments.length > 0 && (
          <ul className="mt-3 grid gap-2">
            {moments.map((m) => (
              <li key={m.id}>
                <Link to="/app/m/$id" params={{ id: m.id }} className="panel flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-5 py-4 transition hover:border-mute">
                  <span className="min-w-0">
                    <span className="block truncate text-[16px] font-semibold">{m.label}</span>
                    <span className="mt-0.5 block text-[13px] text-mute">{stamp(m.startSec)} to {stamp(m.endSec)}</span>
                  </span>
                  <span className="chip">{m.status !== "active" && m.version > 0 ? m.status : m.live ? `Published · v${m.version}` : "Draft"}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {canEdit && <NewMoment campaignId={campaign.id} />}
        {moments.length > 1 && <pre className="mt-3 max-h-40 overflow-auto whitespace-pre-wrap break-all rounded-xl border border-line bg-ink p-3 text-[12px] text-mute" aria-label="Description lines for every moment">{description}</pre>}
      </section>

      <section className="mt-10">
        <h2 className="text-[17px] font-semibold">Placements</h2>
        {placements.length === 0 ? (
          <p className="mt-2 text-[15px] text-mute">No placements yet. Add the first one below: it gets its own code the moment you create it.</p>
        ) : (
          <ul className="mt-3 grid gap-2">
            {placements.map((p) => (
              <li key={p.id}>
                <Link to="/app/p/$id" params={{ id: p.id }} className="panel flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-5 py-4 transition hover:border-mute">
                  <span className="min-w-0">
                    <span className="block truncate text-[16px] font-semibold">{p.name}</span>
                    <span className="mt-0.5 block truncate text-[13px] text-mute">{MEDIA_LABEL[p.media]} · code <span className="font-mono text-white">{p.code}</span></span>
                  </span>
                  <span className="flex min-w-0 items-center gap-3 text-[13px] text-mute">
                    <span className="max-w-[220px] truncate">{describeDestination(p.live.destination)}</span>
                    <SourceChip source={p.live.source} />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {canEdit && <NewPlacement campaignId={campaign.id} />}
      {canEdit && <BulkPlacements campaignId={campaign.id} />}

      <section className="panel mt-10 p-5">
        <h2 className="text-[17px] font-semibold">Evergreen destination</h2>
        <p className="mb-4 mt-1 text-[14px] text-mute">Every placement in this campaign without its own destination opens this. Use it for the offer that outlives the flight.</p>
        <DestinationEditor scope="campaign" id={campaign.id} current={campaign.evergreen_destination} clearLabel="Remove the evergreen" canEdit={canEdit} />
        {canEdit && <p className="mt-4 border-t border-line pt-4 text-[14px] text-mute">No page of your own? <Link id="build-evergreen-page" to="/app/cpage/$id" params={{ id: campaign.id }} className="font-medium text-white underline underline-offset-4">{campaign.evergreen_destination?.kind === "page" && campaign.evergreen_destination.page ? "Edit the evergreen page" : "Build an evergreen page"}</Link></p>}
      </section>
    </Shell>
  );
}

function NewMoment({ campaignId }: { campaignId: string }) {
  const create = useServerFn(createMoment);
  const action = useAction<string>();
  const navigate = useNavigate();
  const [label, setLabel] = useState("");
  return (
    <form className="mt-3 flex flex-col gap-2 sm:flex-row" onSubmit={(e) => { e.preventDefault(); void action.run(() => create({ data: { campaignId, label } }), (id) => navigate({ to: "/app/m/$id", params: { id } })); }}>
      <label className="sr-only" htmlFor="moment-label">New moment label</label>
      <input id="moment-label" className="field" maxLength={80} placeholder="Soup dumplings near you" value={label} onChange={(e) => setLabel(e.target.value)} />
      <button className="btn shrink-0" disabled={action.busy || !label.trim()}>{action.busy ? "Creating…" : "Add a moment"}</button>
      <ErrorLine error={action.error} />
    </form>
  );
}

function NewPlacement({ campaignId }: { campaignId: string }) {
  const create = useServerFn(createPlacement);
  const action = useAction<string>();
  const [media, setMedia] = useState<MediaProfile>("tv");
  const [name, setName] = useState("");
  const [details, setDetails] = useState<Record<string, string>>({});
  function submit(e: FormEvent) {
    e.preventDefault();
    void action.run(() => create({ data: { campaignId, name, media, details } }), () => { setName(""); setDetails({}); });
  }
  return (
    <form onSubmit={submit} className="panel mt-6 p-5">
      <h2 className="text-[17px] font-semibold">Add a placement</h2>
      <fieldset className="mt-4">
        <legend className="label">Where will the code appear?</legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {MEDIA.map((m) => (
            <label key={m} className={`flex min-h-11 cursor-pointer items-center justify-center rounded-xl border px-3 text-[14px] font-medium ${media === m ? "border-signal bg-signal/10 text-white" : "border-line text-mute hover:border-mute"}`}>
              <input type="radio" name="media" value={m} checked={media === m} onChange={() => { setMedia(m); setDetails({}); }} className="sr-only" />
              {MEDIA_LABEL[m]}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="mt-4">
        <label className="label" htmlFor="placement-name">Name</label>
        <input id="placement-name" className="field" placeholder={media === "tv" ? "KTLA early news :30" : media === "print" ? "Orange Coast, March, page 14" : media === "ooh" ? "I-405 at Jamboree, northbound" : "Spring mailer"} value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {MEDIA_FIELDS[media].map((f) => (
          <div key={f.key}>
            <label className="label" htmlFor={`d-${f.key}`}>{f.label} <span className="font-normal text-mute/70">(optional)</span></label>
            <input id={`d-${f.key}`} className="field" placeholder={f.hint} value={details[f.key] ?? ""} onChange={(e) => setDetails({ ...details, [f.key]: e.target.value })} />
          </div>
        ))}
      </div>
      <button className="btn mt-5" disabled={action.busy || !name.trim()}>{action.busy ? "Creating…" : "Create placement and code"}</button>
      <ErrorLine error={action.error} />
    </form>
  );
}
