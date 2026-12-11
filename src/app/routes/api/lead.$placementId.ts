import { createFileRoute } from "@tanstack/react-router";
import { renderLeadReply } from "../../../pages/render";
import { env, submitLead } from "../../server/context";

const HTML = { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "x-robots-tag": "noindex" };

/**
 * Where a landing page's contact form arrives (sent on by the scan Worker). Public, no session, no cookies:
 * it stores what the person typed for the placement named in the address, and nothing else about them.
 */
export const Route = createFileRoute("/api/lead/$placementId")({
  server: {
    handlers: {
      GET: () => new Response(null, { status: 303, headers: { location: env.SCAN_BASE_URL } }),
      POST: async ({ params, request }) => {
        const gone = new Response(null, { status: 303, headers: { location: env.SCAN_BASE_URL, "cache-control": "no-store" } });
        if (Number(request.headers.get("content-length") ?? 0) > 8000) return gone;
        let form: Record<string, unknown> = {};
        try { form = Object.fromEntries([...(await request.formData()).entries()].filter(([, v]) => typeof v === "string")); } catch { return gone; }
        const sent = await submitLead(params.placementId, form);
        if (!sent) return gone;
        return new Response(renderLeadReply(sent.page, sent.ok, `${env.SCAN_BASE_URL}/${sent.code}`), { status: sent.ok ? 200 : 422, headers: HTML });
      },
    },
  },
});
