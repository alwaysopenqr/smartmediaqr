import { useState } from "react";
import { checkOnScreen, checkPrinted, toMm, VERDICT_LABEL, type Scannability, type Verdict } from "../../qr/scannability";

const TONE: Record<Verdict, { mark: string; cls: string }> = {
  pass: { mark: "✓", cls: "border-emerald-400/40 text-emerald-300" },
  warn: { mark: "!", cls: "border-amber-400/40 text-amber-300" },
  fail: { mark: "✕", cls: "border-rose-400/40 text-rose-300" },
};

const Mark = ({ verdict }: { verdict: Verdict }) => (
  <span aria-hidden="true" className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[12px] font-semibold ${TONE[verdict].cls}`}>{TONE[verdict].mark}</span>
);

/** The verdict, each check with its reason and fix, and the note that the rules are not yet measured. */
export function ScanResult({ result }: { result: Scannability }) {
  return (
    <div className="mt-4" data-scan-verdict={result.verdict} aria-live="polite">
      <p className="flex items-center gap-2 text-[15px] font-semibold text-white"><Mark verdict={result.verdict} />{VERDICT_LABEL[result.verdict]}</p>
      <ul className="mt-3 grid gap-3">
        {result.checks.map((c) => (
          <li key={c.title} className="flex gap-2.5">
            <Mark verdict={c.verdict} />
            <div className="min-w-0">
              <p className="text-[14px] font-medium text-white"><span className="sr-only">{VERDICT_LABEL[c.verdict]}: </span>{c.title}</p>
              <p className="text-[13px] leading-relaxed text-mute">{c.why}</p>
              {c.fix && <p className="mt-0.5 text-[13px] leading-relaxed text-white">{c.fix}</p>}
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-4 text-[12px] leading-relaxed text-mute">These are starting rules of thumb, not measured results. Print or play a proof and scan it with a phone from the real distance before it runs.</p>
    </div>
  );
}

const num = (s: string) => (s.trim() === "" ? NaN : Number(s));

function PrintedCheck({ modules }: { modules: number }) {
  const [width, setWidth] = useState(""), [wUnit, setWUnit] = useState("in");
  const [dist, setDist] = useState(""), [dUnit, setDUnit] = useState("ft");
  const ready = width.trim() !== "" && dist.trim() !== "";
  const system = wUnit === "in" || wUnit === "ft" ? "us" : "metric";
  return (
    <>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="sc-width">Printed width of the code, white margin included</label>
          <div className="flex gap-2">
            <input id="sc-width" className="field min-w-0 flex-1" inputMode="decimal" value={width} onChange={(e) => setWidth(e.target.value)} />
            <select aria-label="Unit for the width" className="field !w-auto" value={wUnit} onChange={(e) => setWUnit(e.target.value)}><option value="in">in</option><option value="ft">ft</option><option value="cm">cm</option><option value="m">m</option></select>
          </div>
        </div>
        <div>
          <label className="label" htmlFor="sc-dist">How far away people scan it from</label>
          <div className="flex gap-2">
            <input id="sc-dist" className="field min-w-0 flex-1" inputMode="decimal" value={dist} onChange={(e) => setDist(e.target.value)} />
            <select aria-label="Unit for the distance" className="field !w-auto" value={dUnit} onChange={(e) => setDUnit(e.target.value)}><option value="in">in</option><option value="ft">ft</option><option value="cm">cm</option><option value="m">m</option></select>
          </div>
        </div>
      </div>
      {ready ? <ScanResult result={checkPrinted({ widthMm: toMm(num(width), wUnit), distanceMm: toMm(num(dist), dUnit), modules, system })} /> : <p className="mt-3 text-[13px] text-mute">Enter both to see the check.</p>}
    </>
  );
}

function ScreenCheck({ modules }: { modules: number }) {
  const [share, setShare] = useState(""), [seconds, setSeconds] = useState("");
  const [safe, setSafe] = useState(true), [busy, setBusy] = useState(false);
  const ready = share.trim() !== "" && seconds.trim() !== "";
  return (
    <>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div><label className="label" htmlFor="sc-share">Code height as a percent of the picture height</label><input id="sc-share" className="field" inputMode="decimal" placeholder="e.g. 20" value={share} onChange={(e) => setShare(e.target.value)} /></div>
        <div><label className="label" htmlFor="sc-seconds">Seconds on screen</label><input id="sc-seconds" className="field" inputMode="decimal" placeholder="e.g. 8" value={seconds} onChange={(e) => setSeconds(e.target.value)} /></div>
      </div>
      <div className="mt-3 grid gap-2 text-[14px] text-white">
        <label className="flex items-center gap-2"><input type="checkbox" checked={safe} onChange={(e) => setSafe(e.target.checked)} />Inside the title-safe area</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={busy} onChange={(e) => setBusy(e.target.checked)} />Busy or fast-cutting picture behind it</label>
      </div>
      {ready ? <ScanResult result={checkOnScreen({ heightShare: num(share) / 100, seconds: num(seconds), modules, insideSafeArea: safe, busyBackground: busy })} /> : <p className="mt-3 text-[13px] text-mute">Enter both to see the check.</p>}
    </>
  );
}

/** "Will it scan?" for a placement's code: on-screen rules for TV, size against distance for everything printed. */
export function ScanCheckPanel({ media, modules }: { media: string; modules: number }) {
  return (
    <section className="panel p-5" id="scan-check">
      <h2 className="text-[17px] font-semibold">Will it scan?</h2>
      <p className="mt-1 text-[14px] text-mute">{media === "tv" ? "How large the code is in the picture and how long it stays up." : "How large the code prints against how far away people are."}</p>
      {media === "tv" ? <ScreenCheck modules={modules} /> : <PrintedCheck modules={modules} />}
    </section>
  );
}
