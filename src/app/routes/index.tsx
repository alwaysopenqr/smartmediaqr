import { createFileRoute, redirect } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState, type FormEvent } from "react";
import { ErrorLine } from "../components/ui";
import { getHome, googleSignInUrl, sendMagicLink } from "../server/fns";

export const Route = createFileRoute("/")({
  validateSearch: (s: Record<string, unknown>): { error?: "link" } => (s.error === "link" ? { error: "link" } : {}),
  loader: async () => {
    const home = await getHome();
    if (home.signedIn) throw redirect({ to: "/app" });
    return home;
  },
  component: SignIn,
});

function SignIn() {
  const home = Route.useLoaderData();
  const { error: linkError } = Route.useSearch();
  const send = useServerFn(sendMagicLink);
  const google = useServerFn(googleSignInUrl);
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "busy" | "sent">("idle");
  const [error, setError] = useState<string | null>(linkError ? "That sign-in link has expired or was already used. Send a new one." : null);

  async function submit(e: FormEvent) {
    e.preventDefault(); setState("busy"); setError(null);
    const res = await send({ data: { email } });
    if (res.ok) setState("sent"); else { setError(res.error); setState("idle"); }
  }
  async function withGoogle() {
    const res = await google();
    if (res.ok) window.location.href = res.data; else setError(res.error);
  }

  return (
    <main>
    <div className="mx-auto grid min-h-[80vh] max-w-5xl items-center gap-12 px-5 py-12 md:grid-cols-[1.1fr_1fr]">
      <section>
        <p className="eyebrow">Video · TV · Print · Billboards</p>
        <h1 className="mt-4 text-[40px] font-semibold leading-[1.05] tracking-tight sm:text-[52px]">Know which ad brought the customer.</h1>
        <p className="mt-5 max-w-md text-[17px] leading-relaxed text-mute">One code per placement. Change where it goes after the ad runs. See which video, station, page or billboard earned the scan.</p>
      </section>
      <section id="signin" className="panel scroll-mt-6 p-6 sm:p-8">
        <h2 className="text-[20px] font-semibold">Sign in</h2>
        {!home.database ? (
          <p className="mt-3 text-[15px] text-mute">Sign-in opens as soon as this staging site's database is connected.</p>
        ) : state === "sent" ? (
          <p role="status" className="mt-3 text-[15px] leading-relaxed text-mute">Check <span className="text-white">{email}</span> for a sign-in link. It works once and opens your dashboard. <button type="button" className="underline" onClick={() => setState("idle")}>Use a different email</button></p>
        ) : (
          <>
            <form onSubmit={submit} className="mt-5">
              <label className="label" htmlFor="email">Work email</label>
              <input id="email" type="email" required autoComplete="email" className="field" placeholder="you@company.com" value={email} onChange={(e) => setEmail(e.target.value)} />
              <button className="btn mt-3 w-full" disabled={state === "busy"}>{state === "busy" ? "Sending…" : "Email me a sign-in link"}</button>
            </form>
            {home.google && <button className="btn-quiet mt-3 w-full" onClick={withGoogle}>Continue with Google</button>}
            <ErrorLine error={error} />
            <p className="mt-5 text-[13px] text-mute">No password and no sign-up form. Your first sign-in sets up your account.</p>
          </>
        )}
      </section>
    </div>
    <About demo={home.demo} />
    </main>
  );
}

const STEPS = [
  ["Say where a scan should go", "Type a web address, point the camera at a code you already use, or build a page here. One tap makes the code."],
  ["Put the code in the ad", "Download it sized for the screen, the page or the board, with a sheet for the station or printer. We read every file back before you get it."],
  ["See what each one earned", "Requests by video, station, issue and billboard face. Change where a code goes whenever you like. The ad itself never changes."],
] as const;

const PLACES = [
  ["Creator video", "A small code in the corner for a moment in the video, plus a link for the description. The same code can answer with what is near the viewer."],
  ["TV", "One code per station and daypart. Upload the airing log and see the requests in the ten minutes after each spot."],
  ["Print", "One code per publication and issue, as vector files a printer can use, with the size it needs at reading distance."],
  ["Billboards", "One code per face. Add forty faces from a spreadsheet and compare them side by side."],
] as const;

const PAGES = ["Offer", "Call now", "Book", "Contact form", "Watch", "Get the app", "Event", "Shop"];

function About({ demo }: { demo: { url: string; svg: string } | null }) {
  return (
    <div className="border-t border-line">
      {demo && (
        <section id="try" aria-labelledby="try-h" className="mx-auto grid max-w-5xl items-center gap-10 px-5 py-16 md:grid-cols-[1.35fr_1fr]">
          <figure className="m-0">
            <div className="relative aspect-video overflow-hidden rounded-2xl border border-line bg-[radial-gradient(120%_90%_at_30%_35%,#3a2a1c_0%,#1b1512_45%,#0d0e11_100%)]">
              <p className="absolute left-[5%] top-[7%] text-[11px] font-medium uppercase tracking-[0.14em] text-white/45">Sample video frame</p>
              <p className="absolute bottom-[9%] left-[5%] max-w-[50%] text-[clamp(14px,2.2vw,22px)] font-semibold leading-tight text-white/90">“These soup dumplings are worth the wait.”</p>
              <div className="absolute bottom-[5%] right-[3.5%] flex w-[31%] min-w-[104px] flex-col rounded-[8px] bg-white p-[2.5%] shadow-[0_6px_24px_rgba(0,0,0,.45)]">
                <div role="img" aria-label="A code you can scan to try a sample" className="aspect-square w-full [&>svg]:block [&>svg]:h-full [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: demo.svg }} />
                <p className="mt-[4%] text-center text-[clamp(8px,1.05vw,12px)] font-semibold leading-tight text-black">Soup dumplings near you</p>
              </div>
            </div>
            <figcaption className="mt-3 text-[13px] text-mute">A mock-up of a code in the corner of a video. The code is real; the businesses it shows are samples.</figcaption>
          </figure>
          <div>
            <p className="eyebrow">Try it</p>
            <h2 id="try-h" className="mt-3 text-[28px] font-semibold leading-tight tracking-tight sm:text-[34px]">Point your phone at the corner of the screen.</h2>
            <p className="mt-4 text-[16px] leading-relaxed text-mute">The video never changes, but the answer can. Someone in Irvine, Seattle or Chicago scans the same code and each sees the closest match, with its hours.</p>
            <p className="mt-5"><a id="try-link" className="btn-quiet" href={demo.url}>Already on your phone? Open it here</a></p>
          </div>
        </section>
      )}
      <section aria-labelledby="how-h" className="border-t border-line">
        <div className="mx-auto max-w-5xl px-5 py-16">
          <p className="eyebrow">How it works</p>
          <h2 id="how-h" className="mt-3 max-w-2xl text-[28px] font-semibold leading-tight tracking-tight sm:text-[34px]">Three steps, and the first is one screen.</h2>
          <ol className="mt-10 grid gap-8 md:grid-cols-3">
            {STEPS.map(([title, body], i) => (
              <li key={title}>
                <p aria-hidden="true" className="text-[44px] font-semibold leading-none tabular-nums text-signal">{i + 1}</p>
                <h3 className="mt-4 text-[18px] font-semibold">{title}</h3>
                <p className="mt-2 text-[15px] leading-relaxed text-mute">{body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>
      <section aria-labelledby="where-h" className="border-t border-line">
        <div className="mx-auto max-w-5xl px-5 py-16">
          <p className="eyebrow">Where the code goes</p>
          <h2 id="where-h" className="mt-3 max-w-2xl text-[28px] font-semibold leading-tight tracking-tight sm:text-[34px]">Made for a code that is on screen for seconds, or read from across a road.</h2>
          <div className="mt-10 grid gap-4 sm:grid-cols-2">
            {PLACES.map(([title, body]) => (
              <div key={title} className="panel p-6">
                <h3 className="text-[18px] font-semibold">{title}</h3>
                <p className="mt-2 text-[15px] leading-relaxed text-mute">{body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>
      <section aria-labelledby="opens-h" className="border-t border-line">
        <div className="mx-auto grid max-w-5xl gap-10 px-5 py-16 md:grid-cols-2">
          <div>
            <p className="eyebrow">What a scan opens</p>
            <h2 id="opens-h" className="mt-3 text-[28px] font-semibold leading-tight tracking-tight sm:text-[34px]">Your own site, or a page you build here in a few minutes.</h2>
            <ul className="mt-6 flex flex-wrap gap-2">{PAGES.map((p) => <li key={p} className="chip !text-[13px] !text-white">{p}</li>)}</ul>
          </div>
          <ul className="grid content-start gap-5 text-[15px] leading-relaxed">
            <li><span className="font-semibold">The preview is the page.</span> <span className="text-mute">What you see while editing is exactly what a scan opens.</span></li>
            <li><span className="font-semibold">A code never opens a dead page.</span> <span className="text-mute">When an offer ends, the code moves on to the page you chose to outlast it.</span></li>
            <li><span className="font-semibold">Counted honestly.</span> <span className="text-mute">Link checkers and previews are left out, and a tap is never called a sale.</span></li>
            <li><span className="font-semibold">No tracking of people.</span> <span className="text-mute">A scan records the code, the kind of device and the city. No IP address is kept.</span></li>
          </ul>
        </div>
      </section>
      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-5 py-10">
          <p className="text-[13px] text-mute">SmartMediaQR. This is a staging preview with sample data.</p>
          <a className="btn" href="#signin">Sign in and make a code</a>
        </div>
      </footer>
    </div>
  );
}
