import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { MEDIA_FIELDS, MEDIA_LABEL } from "../../../lib/domain";
import type { ExportKind } from "../../../qr/export";
import { LeadsPanel } from "../../components/leads";
import { ScanCheckPanel } from "../../components/scan-check";
import { DestinationEditor, LocalTime, Shell, SourceChip, describeDestination } from "../../components/ui";
import { getPlacement } from "../../server/fns";

export const Route = createFileRoute("/app/p/$id")({ loader: ({ params }) => getPlacement({ data: { id: params.id } }), component: PlacementPage });

const KIND_LABEL: Record<ExportKind, { title: string; note: string }> = {
  svg: { title: "SVG", note: "Vector, any size" },
  pdf: { title: "PDF", note: "Vector, CMYK black" },
  eps: { title: "EPS", note: "Vector, for sign shops" },
  png: { title: "PNG", note: "2048 px proof" },
  "png-transparent": { title: "PNG, transparent", note: "For keying over video" },
  "png-broadcast": { title: "PNG, broadcast-safe", note: "No pure black or white" },
  "svg-broadcast": { title: "SVG, broadcast-safe", note: "Vector for the edit suite" },
};

function PlacementPage() {
  const { account, campaign, placement, live, role, scanUrl, qr } = Route.useLoaderData();
  const ownEnd = placement.destination && placement.destination.kind !== "moment" ? placement.destination.until ?? null : null;
  const [copied, setCopied] = useState(false);
  const facts = MEDIA_FIELDS[placement.media].filter((f) => placement.details[f.key]);
  return (
    <Shell account={account.name} crumbs={[{ label: "Campaigns", to: "/app" }, { label: campaign.name, to: "/app/c/$id", params: { id: campaign.id } }, { label: placement.name }]}>
      <p className="eyebrow">{MEDIA_LABEL[placement.media]} placement</p>
      <h1 className="mt-2 text-[30px] font-semibold tracking-tight">{placement.name}</h1>
      {facts.length > 0 && (
        <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-[14px] text-mute">
          {facts.map((f) => <div key={f.key} className="flex gap-1.5"><dt>{f.label}:</dt><dd className="text-white">{placement.details[f.key]}</dd></div>)}
        </dl>
      )}

      <div className="mt-6 grid gap-6 md:grid-cols-[300px_1fr]">
        <section className="panel p-5">
          <div className="overflow-hidden rounded-xl bg-white p-2" role="img" aria-label={`QR code for ${placement.name}`} dangerouslySetInnerHTML={{ __html: qr.svg }} />
          <p className="mt-3 break-all font-mono text-[13px] text-mute">{scanUrl}</p>
          <button className="btn-quiet mt-3 w-full" onClick={() => navigator.clipboard.writeText(scanUrl).then(() => setCopied(true))}>{copied ? "Copied" : "Copy scan link"}</button>
          <p className="mt-3 text-[12px] leading-relaxed text-mute">{qr.modules} × {qr.modules} modules, error correction {qr.ec}. {placement.media === "tv" ? "Kept coarse so it reads in a few seconds on screen." : "Raised so a creased or weathered code still reads."}</p>
        </section>

        <div className="grid content-start gap-6">
          {role !== "viewer" && placement.destination?.kind === "page" && placement.destination.page?.type === "lead" && <LeadsPanel placementId={placement.id} name={placement.name} />}
          <section className="panel p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-[17px] font-semibold">Where a scan goes now</h2>
              <SourceChip source={live.source} />
            </div>
            <p className="mt-1 break-all text-[15px] text-white">{describeDestination(live.destination)}</p>
            {ownEnd && (
              <p id="dest-end-note" className="mt-2 rounded-lg border border-line px-3 py-2 text-[14px]">
                {live.source === "placement"
                  ? <>Until <LocalTime iso={ownEnd} />. After that, scans go to the campaign's evergreen destination.</>
                  : <>Its own destination ended <LocalTime iso={ownEnd} />, so scans now follow the {live.source === "campaign" ? "campaign's evergreen" : live.source === "account" ? "account's default" : "default page"}.</>}
              </p>
            )}
            <p className="mb-4 mt-1 text-[14px] text-mute">Change it any time. The printed code stays the same.</p>
            <DestinationEditor scope="placement" id={placement.id} current={placement.destination} clearLabel="Clear and use the campaign evergreen" canEdit={role !== "viewer"} />
            {role !== "viewer" && (
              <p className="mt-4 border-t border-line pt-4 text-[14px] text-mute">
                No page of your own to send people to?{" "}
                <Link id="build-page" to="/app/page/$id" params={{ id: placement.id }} className="font-medium text-white underline underline-offset-4">
                  {placement.destination?.kind === "page" && placement.destination.page ? "Edit this code's page" : "Build a page for this code"}
                </Link>
              </p>
            )}
          </section>

          <section className="panel p-5">
            <h2 className="text-[17px] font-semibold">Download the code</h2>
            <p className="mt-1 text-[14px] text-mute">Each file is decoded by a QR reader before it reaches you.</p>
            <ul className={`mt-4 grid gap-2 grid-cols-2 ${qr.kinds.length > 3 ? "sm:grid-cols-4" : "sm:grid-cols-3"}`}>
              {qr.kinds.map((k) => (
                <li key={k}>
                  <a className="btn-quiet h-full w-full flex-col !items-start !gap-0 py-3" href={`/api/qr/${placement.id}/${k}`} download>
                    <span>{KIND_LABEL[k].title}</span>
                    <span className="text-[12px] font-normal text-mute">{KIND_LABEL[k].note}</span>
                  </a>
                </li>
              ))}
            </ul>
            <a className="btn-quiet mt-3" id="spec-sheet" href={`/api/qr/${placement.id}/spec`} download>Spec sheet (PDF) for the {placement.media === "tv" ? "station or editor" : placement.media === "ooh" ? "billboard operator" : "printer"}</a>
          </section>

          <ScanCheckPanel media={placement.media} modules={qr.modules} />
        </div>
      </div>
    </Shell>
  );
}
