import { useRef, useState } from "react";

const MAX_EDGE = 1600;

/** Shrinks the photo in the browser (which also drops its location and camera data), then returns a JPEG. */
async function shrink(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale)); canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, canvas.width, canvas.height);   // a see-through PNG gets a white ground
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.85));
  if (!blob) throw new Error("unreadable");
  return blob;
}

/** "Choose a photo": picks one from the phone or computer, uploads it, and hands back its address. */
export function PhotoUpload({ has, onUploaded, target, id = "pg-photo" }: { has: boolean; onUploaded: (url: string) => void; target?: "index"; id?: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function chosen(file: File | undefined) {
    if (!file) return;
    setBusy(true); setError(null);
    try {
      let blob: Blob;
      try { blob = await shrink(file); } catch { throw new Error("That file could not be read as a photo. Choose a JPEG or PNG."); }
      const res = await fetch(target ? `/api/photo?for=${target}` : "/api/photo", { method: "POST", body: blob, headers: { "content-type": "image/jpeg" } });
      const body = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
      if (!res.ok || !body.url) throw new Error(body.error ?? "The photo could not be saved. Try again.");
      onUploaded(body.url);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The photo could not be saved. Try again.");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }
  return (
    <div>
      <input ref={input} id={`${id}-file`} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => void chosen(e.target.files?.[0])} />
      <button type="button" id={`${id}-choose`} className="btn-quiet" disabled={busy} onClick={() => input.current?.click()}>{busy ? "Uploading…" : has ? "Choose a different photo" : "Choose a photo"}</button>
      {error && <p id={`${id}-error`} role="alert" className="mt-2 text-[14px] text-red-300">{error}</p>}
    </div>
  );
}
