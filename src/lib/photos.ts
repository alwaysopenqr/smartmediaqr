// Photos an advertiser uploads for a landing page. The file is checked by its own bytes, never by its name.

export const PHOTO_BUCKET = "page-photos";
/** The editor shrinks a photo before sending it, so this is generous. */
export const PHOTO_MAX_BYTES = 3_000_000;
export type PhotoKind = "jpeg" | "png" | "webp";
export const PHOTO_TYPE: Record<PhotoKind, string> = { jpeg: "image/jpeg", png: "image/png", webp: "image/webp" };

/** What the bytes are, or null when they are not a photo this takes. */
export function sniffPhoto(b: Uint8Array): PhotoKind | null {
  if (b.length < 16) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpeg";
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return "png";
  const tag = (i: number) => String.fromCharCode(b[i]!, b[i + 1]!, b[i + 2]!, b[i + 3]!);
  if (tag(0) === "RIFF" && tag(8) === "WEBP") return "webp";
  return null;
}

/** Where a new photo is kept: under its workspace, with a name nobody can guess or collide with. */
export function photoPath(folder: string, kind: PhotoKind, id = crypto.randomUUID()): string {
  return `${folder}/${id}.${kind === "jpeg" ? "jpg" : kind}`;
}

export class PhotoError extends Error {}
/** Checks an upload and says where it goes. Throws a sentence the editor can show. */
export function checkPhoto(bytes: Uint8Array, folder: string): { path: string; type: string } {
  if (bytes.length > PHOTO_MAX_BYTES) throw new PhotoError("That photo is too large. Choose one under 3 MB.");
  const kind = sniffPhoto(bytes);
  if (!kind) throw new PhotoError("That file is not a photo this can use. Choose a JPEG, PNG or WebP.");
  return { path: photoPath(folder, kind), type: PHOTO_TYPE[kind] };
}

/** An uploaded photo is kept at least this long before it can be tidied away, so one being placed on a page is never removed. */
export const PHOTO_KEEP_MS = 60 * 60 * 1000;
/** Photos one workspace may keep. Unused ones are tidied first, so this only counts photos on pages. */
export const PHOTO_LIMIT = 200;

/**
 * Which stored photos can go: older than an hour and not on any page, evergreen or default of the workspace.
 * `inUse` is everything the workspace's codes can open, as text; a photo on a page is named in it.
 */
export function unusedPhotos(files: { name: string; created_at: string | null }[], folder: string, inUse: string, now = Date.now()): string[] {
  return files.filter((f) => {
    if (!/^[0-9a-f-]{36}\.(jpg|png|webp)$/.test(f.name)) return false;          // not one of ours: left alone
    const made = f.created_at ? Date.parse(f.created_at) : NaN;
    if (Number.isNaN(made) || now - made < PHOTO_KEEP_MS) return false;
    return !inUse.includes(`${folder}/${f.name}`);
  }).map((f) => `${folder}/${f.name}`);
}
