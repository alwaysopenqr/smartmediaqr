import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState } from "react";
import { ErrorLine, Shell } from "../../components/ui";
import { getLive, liveCommand, openLive } from "../../server/fns";

export const Route = createFileRoute("/app/live/$id")({ loader: ({ params }) => getLive({ data: { id: params.id } }), component: LivePage });

const TTLS = [[30, "30 seconds"], [60, "1 minute"], [120, "2 minutes"], [300, "5 minutes"], [900, "15 minutes"]] as const;
const clock = (ms: number) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };

function LivePage() {
  const first = Route.useLoaderData();
  const { id } = Route.useParams();
  const load = useServerFn(getLive), send = useServerFn(liveCommand), open = useServerFn(openLive);
  const [data, setData] = useState(first);
  /** When `data.state` was read, so the countdown runs between polls. */
  const [readAt, setReadAt] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  const [lost, setLost] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: "error" | "info"; text: string } | null>(null);
  const [ttl, setTtl] = useState(120);
  const [copied, setCopied] = useState(false);
  const busyRef = useRef(false);
  const canEdit = data.role !== "viewer";

  async function refresh() {
    try { const d = await load({ data: { id } }); if (!busyRef.current) { setData(d); setReadAt(Date.now()); } setLost(d.overlayPath != null && d.state == null); }
    catch { setLost(true); }
  }
  useEffect(() => {
    const poll = setInterval(refresh, 1000), tick = setInterval(() => setNow(Date.now()), 250);
    return () => { clearInterval(poll); clearInterval(tick); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  async function run(command: Record<string, unknown>) {
    if (!data.state) return;
    setBusy(true); busyRef.current = true; setNote(null);
    try {
      const res = await send({ data: { id, command: { ...command, expectSeq: data.state.seq, ttlSec: ttl } } });
      if (!res.ok) setNote({ tone: "error", text: res.error });
      else {
        setData((d) => ({ ...d, state: res.data.state })); setReadAt(Date.now());
        if (res.data.conflict) setNote({ tone: "error", text: "Someone else changed the channel first, so nothing was sent. The screen now shows what is on air; check it and press again." });
        else if (!res.data.ok) setNote({ tone: "error", text: res.data.error ?? "That was refused." });
      }
    } catch { setNote({ tone: "error", text: "The command may not have arrived. Look at what is on screen below before pressing again." }); }
    finally { setBusy(false); busyRef.current = false; void refresh(); }
  }
  async function openChannel() {
    setBusy(true); setNote(null);
    try { const res = await open({ data: { id } }); if (!res.ok) setNote({ tone: "error", text: res.error }); await refresh(); }
    catch { setNote({ tone: "error", text: "The channel could not be opened. Try again." }); }
    finally { setBusy(false); }
  }

  const s = data.state;
  const left = s ? s.expiresInMs - (now - readAt) : 0;
  const onAir = !!s && s.visible && left > 0;
  const ranOut = !!s && !onAir && (s.timedOut || (s.visible && left <= 0));
  const overlayUrl = data.overlayPath ? `${data.scanBase}${data.overlayPath}` : null;
  const disabled = busy || lost || !s || !canEdit;

  return (
    <Shell account={data.account.name} crumbs={[{ label: "Campaigns", to: "/app" }, { label: data.campaign.name, to: "/app/c/$id", params: { id } }, { label: "Live" }]}>
      <p className="eyebrow">Live operator</p>
      <h1 className="mt-2 text-[30px] font-semibold tracking-tight">{data.campaign.name}</h1>

      {!overlayUrl ? (
        <section className="panel mt-8 p-5">
          <h2 className="text-[17px] font-semibold">This campaign has no live channel yet</h2>
          <p className="mt-1 max-w-2xl text-[14px] text-mute">A live channel gives you one overlay link for OBS or a production partner, and this screen to put a moment's code on air and take it off.</p>
          {canEdit ? <button className="btn mt-4" disabled={busy} onClick={openChannel}>{busy ? "Opening…" : "Open live channel"}</button> : <p className="mt-3 text-[14px] text-mute">Ask an editor to open it.</p>}
        </section>
      ) : (
        <>
          <section className={`mt-8 rounded-2xl border p-6 ${lost ? "border-red-400/60 bg-red-950/30" : onAir ? "border-emerald-400/60 bg-emerald-950/30" : "border-line bg-ink"}`} aria-live="polite" aria-label="On screen now">
            {lost ? (
              <>
                <p className="text-[13px] font-semibold uppercase tracking-wider text-red-300">Connection lost</p>
                <p className="mt-1 text-[22px] font-semibold">This screen cannot reach the channel</p>
                <p className="mt-1 text-[14px] text-mute">Buttons are off until it reconnects. A card that is on air still hides itself when its time runs out.</p>
              </>
            ) : onAir ? (
              <>
                <p className="text-[13px] font-semibold uppercase tracking-wider text-emerald-300">On screen now</p>
                <p className="mt-1 text-[26px] font-semibold">{s!.label} <span className="font-mono text-[15px] font-normal text-mute">{s!.code}</span></p>
                <p className="mt-1 text-[15px]">Hides itself in <span className="font-mono text-[18px] font-semibold tabular-nums">{clock(left)}</span></p>
              </>
            ) : (
              <>
                <p className="text-[13px] font-semibold uppercase tracking-wider text-mute">Nothing on screen</p>
                <p className="mt-1 text-[22px] font-semibold">{ranOut ? "The last card ran out of time and hid itself" : "The overlay is clear"}</p>
              </>
            )}
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <button className="btn min-h-12 px-6 text-[16px]" disabled={disabled || !onAir} onClick={() => run({ type: "hide" })}>Hide now</button>
              <button className="btn-quiet min-h-12" disabled={disabled || !onAir} onClick={() => run({ type: "extend" })}>Keep it up</button>
              <label className="flex items-center gap-2 text-[14px] text-mute">for
                <select className="field w-auto" value={ttl} onChange={(e) => setTtl(Number(e.target.value))} aria-label="How long a card stays up">{TTLS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
              </label>
            </div>
            {note && <p className={`mt-4 text-[14px] ${note.tone === "error" ? "text-red-300" : "text-white"}`} role="alert">{note.text}</p>}
          </section>

          <section className="mt-8">
            <h2 className="text-[17px] font-semibold">Moments</h2>
            <p className="mt-1 text-[14px] text-mute">Only published moments can go on screen. One code at a time: showing another replaces the current one.</p>
            {data.moments.length === 0 ? <p className="mt-3 text-[14px] text-mute">This campaign has no moments yet.</p> : (
              <ul className="mt-3 grid gap-2">
                {data.moments.map((m) => {
                  const current = onAir && s!.code === m.code;
                  return (
                    <li key={m.id} className={`panel flex flex-wrap items-center justify-between gap-4 px-5 py-4 ${current ? "border-emerald-400/60" : ""}`}>
                      <div className="min-w-0"><p className="font-semibold text-white">{m.label}</p><p className="font-mono text-[12px] text-mute">{m.code}{m.why ? ` · ${m.why}` : ""}</p></div>
                      {m.ready ? <button className={current ? "btn-quiet min-h-12" : "btn min-h-12"} disabled={disabled} onClick={() => run({ type: "show", momentId: m.id })}>{current ? "Show again" : onAir ? "Change to this" : "Show"}</button> : <span className="text-[13px] text-mute">{m.why}</span>}
                    </li>
                  );
                })}
              </ul>
            )}
            {!canEdit && <p className="mt-3 text-[13px] text-mute">Your role can watch this screen but not change what is on air.</p>}
          </section>

          <section className="panel mt-10 p-5">
            <h2 className="text-[17px] font-semibold">Overlay link</h2>
            <p className="mt-1 max-w-2xl text-[14px] text-mute">Add it in OBS as a Browser Source at 1920 × 1080, or send it to your production partner. It is transparent, it can only read, and it hides the card by itself if it loses its connection for 5 seconds. Add <span className="font-mono">?frame=9x16</span> for vertical.</p>
            <p className="mt-3 break-all rounded-xl border border-line bg-ink p-3 font-mono text-[13px]">{overlayUrl}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button className="btn-quiet" onClick={() => navigator.clipboard.writeText(overlayUrl).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); })}>{copied ? "Copied" : "Copy link"}</button>
              {canEdit && <button className="btn-quiet" disabled={busy} onClick={openChannel}>Register channel again</button>}
            </div>
            <p className="mt-2 text-[12px] text-mute">Use "Register channel again" only if the screen above says it cannot reach the channel. The link stays the same.</p>
          </section>
        </>
      )}
      {!overlayUrl && note && <ErrorLine error={note.text} />}
    </Shell>
  );
}
