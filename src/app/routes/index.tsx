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
    <main className="mx-auto grid min-h-screen max-w-5xl items-center gap-12 px-5 py-12 md:grid-cols-[1.1fr_1fr]">
      <section>
        <p className="eyebrow">TV · Print · Billboards</p>
        <h1 className="mt-4 text-[40px] font-semibold leading-[1.05] tracking-tight sm:text-[52px]">Know which ad brought the customer.</h1>
        <p className="mt-5 max-w-md text-[17px] leading-relaxed text-mute">One code per placement. Change where it goes after the ad runs. See which station, page or billboard earned the scan.</p>
      </section>
      <section className="panel p-6 sm:p-8">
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
    </main>
  );
}
