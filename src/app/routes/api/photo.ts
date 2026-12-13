import { createFileRoute } from "@tanstack/react-router";
import { ForbiddenError, NotFoundError } from "../../../lib/service";
import { checkPhoto, PHOTO_LIMIT, PHOTO_MAX_BYTES, PhotoError } from "../../../lib/photos";
import { NoDatabaseError, service, SignedOutError, storePhoto, tidyPhotos } from "../../server/context";

const json = (status: number, body: Record<string, string>) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store", "x-content-type-options": "nosniff" } });

/**
 * A photo for a landing page, sent by the page editor as the request body. Signed-in owners and editors
 * only; the file is checked by its bytes and kept under the person's workspace.
 */
export const Route = createFileRoute("/api/photo")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          // Only this site's own pages may send a photo.
          const from = request.headers.get("origin");
          if (!from || from !== new URL(request.url).origin) return json(403, { error: "Upload from the page editor." });
          if (Number(request.headers.get("content-length") ?? 0) > PHOTO_MAX_BYTES) return json(413, { error: "That photo is too large. Choose one under 3 MB." });
          const s = await service();
          // ?for=index: a reviewer adding a permitted photo to an index entry.
          const forIndex = new URL(request.url).searchParams.get("for") === "index";
          const folder = forIndex ? await s.indexPhotoFolder() : await s.photoWorkspace();
          // A workspace's unused photos are tidied away before a new one is kept. Index photos are left alone:
          // a published page can still show one until its creator publishes again.
          if (!forIndex && (await tidyPhotos(folder, await s.destinationsText())) >= PHOTO_LIMIT) return json(422, { error: `This workspace already has ${PHOTO_LIMIT} photos on its pages. Take one off a page to make room.` });
          const bytes = new Uint8Array(await request.arrayBuffer());
          const { path, type } = checkPhoto(bytes, folder);
          const url = await storePhoto(path, bytes, type);
          if (!url) return json(503, { error: "Photo upload is not set up here. Paste the photo's web address instead." });
          return json(200, { url });
        } catch (e) {
          if (e instanceof PhotoError) return json(422, { error: e.message });
          if (e instanceof SignedOutError || e instanceof NoDatabaseError) return json(401, { error: "You are signed out. Sign in and try again." });
          if (e instanceof NotFoundError) return json(404, { error: "Not found." });
          if (e instanceof ForbiddenError) return json(403, { error: e.message });
          console.error("photo upload failed", e instanceof Error ? e.message.slice(0, 200) : "unknown");
          return json(500, { error: "The photo could not be saved. Try again." });
        }
      },
    },
  },
});
