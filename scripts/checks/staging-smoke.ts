// Checks staging by what each address SHOWS, not only that it answers: the default page answers 200 too,
// so a status code alone cannot tell a working sample from a missing one.
// Usage: bun scripts/checks/staging-smoke.ts [scan base] [app base]. Exits 1 on any failure. Sends about 15 requests.
const SCAN = process.argv[2] ?? "https://smartmediaqr-scan-staging.calm-snow-089c.workers.dev";
const APP = process.argv[3] ?? "https://smartmediaqr-app-staging.calm-snow-089c.workers.dev";
// "monitor" marks these as automated, so they are left out of the results screens.
const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1 smqr-smoke monitor";
const DEFAULT_PAGE = "Thanks for scanning.";
let failed = 0;
const say = (ok: boolean, what: string, got = "") => { if (!ok) failed++; console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok || !got ? "" : `  (got: ${got.slice(0, 120)})`}`); };
const get = (url: string, init: RequestInit = {}) => fetch(url, { redirect: "manual", ...init, headers: { "user-agent": UA, ...(init.headers ?? {}) } });
const heading = (html: string) => (html.match(/<h1[^>]*>([^<]*)/)?.[1] ?? "").trim();
const title = (html: string) => (html.match(/<title>([^<]*)/)?.[1] ?? "").trim();

// Each sample code must show its own page.
const samples: [string, string][] = [
  ["/Ab3dE9", "Destination switched."], ["/XLBtv1?geo=Irvine|CA", "Soup dumplings near you"], ["/ITAtv1", "Rome to Florence by train"],
  ["/DIYtv1", "Tools and steps for this shelf"], ["/BKGtv1?geo=Seattle|WA", "Beginner wheel-throwing class"], ["/EVTtv1", "Harbor Lantern Night"],
];
for (const [path, want] of samples) {
  const r = await get(SCAN + path); const html = await r.text(); const seen = `${title(html)} | ${heading(html)}`;
  say(r.status === 200 && seen.includes(want), `${path} shows "${want}"`, `${r.status} ${seen}`);
}
{ const r = await get(SCAN + "/Ur1Ab2"); say(r.status === 302 && !!r.headers.get("location")?.startsWith("https://"), "/Ur1Ab2 redirects to an https address", `${r.status} ${r.headers.get("location")}`); }
{ const r = await get(SCAN + "/nope1234"); const h = heading(await r.text()); say(r.status === 200 && h.includes(DEFAULT_PAGE), "an unknown code shows the default page, not an error", `${r.status} ${h}`); }
{ const r = await get(SCAN + "/nope1234", { method: "POST" }); say(r.status === 405, "a stray POST is refused", String(r.status)); }

// The front page: sign-in is there, and its sample code opens a real sample.
{
  const r = await get(APP + "/"); const html = await r.text();
  say(r.status === 200 && html.includes('id="email"'), "front page has the sign-in form", String(r.status));
  const link = html.match(/id="try-link"[^>]*href="([^"]+)"/)?.[1] ?? html.match(/href="([^"]+)"[^>]*id="try-link"/)?.[1];
  if (!link) say(true, "front page shows no sample code (allowed: the block hides when the sample is unpublished)");
  else { const p = await get(link); const h = heading(await p.text()); say(p.status === 200 && !!h && !h.includes(DEFAULT_PAGE), `front page sample opens a real page ("${h}")`, `${p.status} ${h}`); }
}
{ const r = await get(APP + "/app"); say(r.status >= 300 && r.status < 400 || (await r.text()).includes('id="email"'), "the dashboard asks a signed-out visitor to sign in", String(r.status)); }
{ const r = await get(APP + "/r/" + "x".repeat(32) + "?days=28"); const t = await r.text(); say(r.status === 404 && t.includes("no longer on"), "a wrong report address says the link is no longer on", String(r.status)); }
{ const r = await get(APP + "/api/lead/00000000-0000-0000-0000-000000000000", { method: "POST", body: new URLSearchParams({ name: "x" }) }); say(r.status !== 200 && r.status < 500, "a contact form for a code that does not exist stores nothing and does not error", String(r.status)); }

console.log(failed ? `\n${failed} check(s) failed` : "\nall checks passed");
process.exit(failed ? 1 : 0);
export {};
