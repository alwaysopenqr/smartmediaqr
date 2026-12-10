import { useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import jsQR from "jsqr";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { MEDIA_LABEL } from "../../lib/domain";
import type { MediaProfile } from "../../qr/matrix";
import { quickStart } from "../server/fns";
import { ErrorLine, useAction } from "./ui";

const MEDIA: MediaProfile[] = ["tv", "print", "ooh", "other"];

/** Reads a QR code out of an image or a video frame, in the browser. Nothing is uploaded. */
function decode(source: CanvasImageSource, w: number, h: number): string | null {
  const scale = Math.min(1, 1000 / Math.max(w, h)), cw = Math.max(1, Math.round(w * scale)), ch = Math.max(1, Math.round(h * scale));
  const canvas = document.createElement("canvas"); canvas.width = cw; canvas.height = ch;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(source, 0, 0, cw, ch);
  const px = ctx.getImageData(0, 0, cw, ch);
  return jsQR(px.data, cw, ch)?.data ?? null;
}

/**
 * The shortest way to a working code: say where the scan should go (type it,
 * or point the camera at a code you already use), choose where it will
 * appear, and the campaign, placement and code are made in one step.
 */
export function QuickStart({ first }: { first: boolean }) {
  const start = useServerFn(quickStart);
  const action = useAction<string>();
  const navigate = useNavigate();
  const [url, setUrl] = useState(""), [media, setMedia] = useState<MediaProfile>("print");
  const [scanning, setScanning] = useState(false), [note, setNote] = useState<string | null>(null);
  // An error belongs to the address that was sent; it goes away once the address changes.
  const [sent, setSent] = useState<string | null>(null);
  const video = useRef<HTMLVideoElement>(null), stream = useRef<MediaStream | null>(null), frame = useRef(0);

  function stop() { cancelAnimationFrame(frame.current); stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; setScanning(false); }
  useEffect(() => stop, []);

  function found(text: string) {
    stop();
    if (/^https?:\/\//i.test(text) || /^[\w-]+(\.[\w-]+)+(\/|$)/.test(text)) { setUrl(text); setNote("Read from your code. Check it, then make your new code."); }
    else setNote(`That code holds "${text.slice(0, 80)}", which is not a web address. Type where the scan should go instead.`);
  }

  async function camera() {
    setNote(null);
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
      stream.current = s; setScanning(true);
      // The video element exists after the next paint.
      requestAnimationFrame(() => {
        const v = video.current; if (!v) return;
        v.srcObject = s; void v.play();
        const tick = () => {
          if (!stream.current) return;
          if (v.videoWidth) { const text = decode(v, v.videoWidth, v.videoHeight); if (text) return found(text); }
          frame.current = requestAnimationFrame(tick);
        };
        frame.current = requestAnimationFrame(tick);
      });
    } catch { setNote("The camera is not available here. Choose a photo of the code, or type the address."); }
  }

  async function photo(file: File | undefined) {
    if (!file) return;
    setNote(null);
    try { const bmp = await createImageBitmap(file); const text = decode(bmp, bmp.width, bmp.height); bmp.close(); if (text) found(text); else setNote("No QR code was found in that picture. Try a closer, sharper photo."); }
    catch { setNote("That file could not be read as a picture."); }
  }

  function submit(e: FormEvent) {
    e.preventDefault(); stop(); setSent(url);
    void action.run(() => start({ data: { url, media } }), (id) => navigate({ to: "/app/p/$id", params: { id } }));
  }

  return (
    <form onSubmit={submit} className="panel mt-6 border-signal/40 p-5" id="quick-start">
      <h2 className="text-[20px] font-semibold tracking-tight">{first ? "Make your first code" : "Make a code in one step"}</h2>
      <p className="mt-1 text-[14px] text-mute">Tell us where a scan should go. You get a code you can download right away, and you can change where it leads later without reprinting.</p>
      <label className="label mt-4" htmlFor="qs-url">Where should a scan go?</label>
      <input id="qs-url" className="field" inputMode="url" autoComplete="url" placeholder="yourbusiness.com/offer" value={url} onChange={(e) => { setUrl(e.target.value); setNote(null); }} />
      <div className="mt-2 flex flex-wrap items-center gap-2 text-[14px]">
        <span className="text-mute">Already have a QR code?</span>
        <button type="button" className="btn-quiet !min-h-9 px-3" onClick={() => (scanning ? stop() : void camera())}>{scanning ? "Stop camera" : "Scan it with the camera"}</button>
        <label className="btn-quiet !min-h-9 cursor-pointer px-3">Choose a photo of it<input id="qs-photo" type="file" accept="image/*" className="sr-only" onChange={(e) => { void photo(e.target.files?.[0]); e.target.value = ""; }} /></label>
      </div>
      {scanning && <video ref={video} muted playsInline className="mt-3 aspect-video w-full max-w-md rounded-xl border border-line bg-black object-cover" aria-label="Camera view. Hold your existing QR code in front of it." />}
      <p className="mt-2 min-h-5 text-[13px] text-mute" aria-live="polite" id="qs-note">{note ?? (scanning ? "Hold the code steady in front of the camera. The picture stays on this device." : "")}</p>
      <fieldset className="mt-2">
        <legend className="label">Where will the code appear?</legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {MEDIA.map((m) => (
            <label key={m} className={`flex min-h-11 cursor-pointer items-center justify-center rounded-xl border px-3 text-[14px] font-medium ${media === m ? "border-signal bg-signal/10 text-white" : "border-line text-mute hover:border-mute"}`}>
              <input type="radio" name="qs-media" value={m} checked={media === m} onChange={() => setMedia(m)} className="sr-only" />
              {MEDIA_LABEL[m]}
            </label>
          ))}
        </div>
      </fieldset>
      <button className="btn mt-5 w-full sm:w-auto" disabled={action.busy || !url.trim()}>{action.busy ? "Making your code…" : "Make my code"}</button>
      <ErrorLine error={sent === url ? action.error : null} />
    </form>
  );
}
