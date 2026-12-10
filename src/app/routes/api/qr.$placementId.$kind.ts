import { createFileRoute } from "@tanstack/react-router";
import { NotFoundError } from "../../../lib/service";
import { MEDIA_FIELDS, MEDIA_LABEL } from "../../../lib/domain";
import { specSheet } from "../../../qr/spec-sheet";
import { EXPORT_KINDS, exportOne, type ExportKind } from "../../../qr/export";
import { env, NoDatabaseError, service, SignedOutError } from "../../server/context";

/** A verified QR file for one placement. The file is decoded before it is sent. */
export const Route = createFileRoute("/api/qr/$placementId/$kind")({
  server: {
    handlers: {
      GET: async ({ params }) => {
        try {
          const { placement, campaign } = await (await service()).placement(params.placementId);
          const kind = params.kind as ExportKind;
          const headers = (file: { type: string; name: string }) => ({ "content-type": file.type, "content-disposition": `attachment; filename="${file.name}"`, "cache-control": "private, no-store" });
          if (params.kind === "spec") {
            const slug = `${placement.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "code"}-${placement.code}`;
            const details = MEDIA_FIELDS[placement.media].filter((f) => placement.details[f.key]).map((f) => ({ label: f.label, value: placement.details[f.key]! }));
            const sheet = await specSheet({ url: `${env.SCAN_BASE_URL}/${placement.code}`, media: placement.media, mediaLabel: MEDIA_LABEL[placement.media], name: placement.name, campaign: campaign.name, details, date: new Date().toISOString().slice(0, 10), slug });
            return new Response(sheet.body as BodyInit, { headers: headers(sheet) });
          }
          if (!EXPORT_KINDS[placement.media].includes(kind)) return new Response("Unknown file type", { status: 400 });
          const slug = `${placement.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "code"}-${placement.code}`;
          const file = await exportOne(`${env.SCAN_BASE_URL}/${placement.code}`, placement.media, kind, slug);
          return new Response(file.body as BodyInit, {
            headers: { "content-type": file.type, "content-disposition": `attachment; filename="${file.name}"`, "cache-control": "private, no-store" },
          });
        } catch (e) {
          if (e instanceof SignedOutError || e instanceof NoDatabaseError) return new Response("Sign in first", { status: 401 });
          if (e instanceof NotFoundError) return new Response("Not found", { status: 404 });
          throw e;
        }
      },
    },
  },
});
