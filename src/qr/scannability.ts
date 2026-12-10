// "Will it scan?" for a code in print, on a billboard, or on a screen.
//
// These are starting rules, not measured results. The size rule is the common
// rule of thumb (code width of about one tenth of the scan distance), scaled
// for how many modules the code has. The screen rules (share of picture
// height, seconds on screen) are starting targets. All of them are to be
// tuned against real phone tests; until then the screen says so.

export type Verdict = "pass" | "warn" | "fail";
export interface Check { verdict: Verdict; title: string; why: string; fix?: string }
export interface Scannability { verdict: Verdict; checks: Check[]; validated: false }

/** A typical short-link code is 25 or 29 modules; with the 4-module margin each side, about 33 across. */
const BASE_MODULES_ACROSS = 33;
export const RULES = {
  /** Code width (margin included) of at least distance / 10 for a 33-across code. */
  distanceDivisor: 10,
  warnAt: 0.7,
  /** Under this a printed module is too fine for many presses and phone cameras, whatever the distance. */
  minPrintMm: 20,
  /** Share of picture height for the code square, margin included, for a 33-across code. */
  screenPass: 0.18, screenWarn: 0.12,
  secondsPass: 8, secondsWarn: 5,
};

const worst = (cs: Check[]): Verdict => (cs.some((c) => c.verdict === "fail") ? "fail" : cs.some((c) => c.verdict === "warn") ? "warn" : "pass");
/** How much larger a denser code must be than a 33-across one. */
export const density = (modules: number) => Math.max(1, (modules + 8) / BASE_MODULES_ACROSS);
const round = (n: number, step: number) => Math.ceil(n / step) * step;

export function formatLength(mm: number, system: "us" | "metric"): string {
  if (system === "metric") return mm >= 1000 ? `${(mm / 1000).toFixed(mm >= 10_000 ? 0 : 1)} m` : mm >= 100 ? `${Math.round(mm / 10)} cm` : `${(mm / 10).toFixed(1)} cm`;
  const inches = mm / 25.4;
  return inches >= 24 ? `${(inches / 12).toFixed(inches >= 120 ? 0 : 1)} ft` : `${inches.toFixed(inches >= 10 ? 0 : 1)} in`;
}

/**
 * Print and out-of-home: is the code wide enough for the distance people
 * will scan it from? `widthMm` is the whole code including its white margin.
 */
export function checkPrinted(input: { widthMm: number; distanceMm: number; modules: number; system?: "us" | "metric" }): Scannability {
  const { widthMm, distanceMm, modules } = input, sys = input.system ?? "us";
  const checks: Check[] = [];
  if (!(widthMm > 0) || !(distanceMm > 0)) return { verdict: "fail", validated: false, checks: [{ verdict: "fail", title: "Enter a size and a distance", why: "Both are needed to check the code." }] };
  const need = (distanceMm / RULES.distanceDivisor) * density(modules), ratio = widthMm / need;
  const reach = (widthMm / density(modules)) * RULES.distanceDivisor;
  if (ratio >= 1) checks.push({ verdict: "pass", title: "Large enough for the distance", why: `At ${formatLength(widthMm, sys)} wide, the rule of thumb puts comfortable scanning out to about ${formatLength(reach, sys)}.` });
  else checks.push({
    verdict: ratio >= RULES.warnAt ? "warn" : "fail",
    title: ratio >= RULES.warnAt ? "Borderline for the distance" : "Too small for the distance",
    why: `From ${formatLength(distanceMm, sys)}, the rule of thumb asks for a code about ${formatLength(need, sys)} wide. This one is ${formatLength(widthMm, sys)}.`,
    fix: `Make the code at least ${formatLength(round(need, sys === "us" ? 6.35 : 5), sys)} wide, or place it where people scan from within ${formatLength(reach, sys)}.`,
  });
  if (widthMm < RULES.minPrintMm) checks.push({ verdict: "fail", title: "Too small to print reliably", why: `Under ${formatLength(RULES.minPrintMm, sys)} the squares get too fine for many presses and phone cameras.`, fix: `Print it at ${formatLength(RULES.minPrintMm, sys)} or larger.` });
  const moduleMm = widthMm / (modules + 8);
  checks.push({ verdict: "pass", title: "White margin included", why: `The width above includes the white margin (4 squares each side). Each square prints at about ${moduleMm >= 10 ? `${(moduleMm / 10).toFixed(1)} cm` : `${moduleMm.toFixed(1)} mm`}. Keep the margin clear of art and trim.` });
  return { verdict: worst(checks), checks, validated: false };
}

/**
 * A code on a screen (a TV spot, a YouTube video, a live overlay): is it a
 * large enough share of the picture, up long enough, and in a safe place?
 * `heightShare` is the code square (margin included) over the picture height.
 */
export function checkOnScreen(input: { heightShare: number; seconds: number; modules: number; insideSafeArea?: boolean; busyBackground?: boolean; vertical?: boolean }): Scannability {
  const { heightShare, seconds, modules } = input;
  const checks: Check[] = [];
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  const d = density(modules), pass = RULES.screenPass * d, warn = RULES.screenWarn * d;
  // A vertical video is watched on a phone: someone scans it from a second screen at arm's length, where width limits.
  const of = input.vertical ? "picture width" : "picture height";
  if (!(heightShare > 0)) checks.push({ verdict: "fail", title: "Enter the code's size", why: `Give the code's size as a share of the ${of}.` });
  else if (heightShare >= pass) checks.push({ verdict: "pass", title: "Large enough on screen", why: `The code is ${pct(heightShare)} of the ${of}. The starting target for a code this dense is ${pct(pass)} or more.` });
  else checks.push({ verdict: heightShare >= warn ? "warn" : "fail", title: heightShare >= warn ? "Small on screen" : "Too small on screen", why: `The code is ${pct(heightShare)} of the ${of}. The starting target is ${pct(pass)}; under ${pct(warn)} it is likely too small to read from a couch.`, fix: `Scale the code up to at least ${pct(pass)} of the ${of}.` });

  if (!(seconds > 0)) checks.push({ verdict: "fail", title: "Enter how long it is on screen", why: "A viewer needs time to notice the code, raise a phone and focus." });
  else if (seconds >= RULES.secondsPass) checks.push({ verdict: "pass", title: "On screen long enough", why: `${fmtSeconds(seconds)} gives a viewer time to notice it, raise a phone and focus.` });
  else checks.push({ verdict: seconds >= RULES.secondsWarn ? "warn" : "fail", title: seconds >= RULES.secondsWarn ? "Short time on screen" : "Too brief", why: `${fmtSeconds(seconds)} on screen. Under ${RULES.secondsWarn} seconds almost nobody gets a phone up in time; ${RULES.secondsPass} or more is the target.`, fix: `Keep it up for at least ${RULES.secondsPass} seconds, or say "scan the code" just before it appears.` });

  if (input.insideSafeArea === false) checks.push({ verdict: "warn", title: "Outside the safe area", why: "Some TVs crop the picture edges, and players put controls and captions there.", fix: "Move it inside the title-safe area, away from the bottom centre where captions sit." });
  else if (input.insideSafeArea) checks.push({ verdict: "pass", title: "Inside the safe area", why: "Clear of edges that some TVs crop and of player controls." });
  if (input.busyBackground) checks.push({ verdict: "warn", title: "Busy or fast-cutting picture behind it", why: "A phone camera struggles when the picture around the code flickers or cuts.", fix: "Keep the code on its solid white card with the full margin, and hold the shot while it is up." });
  return { verdict: worst(checks), checks, validated: false };
}

const fmtSeconds = (s: number) => (s >= 60 ? `${Math.floor(s / 60)} min ${Math.round(s % 60)} s` : `${Math.round(s * 10) / 10} seconds`);
export const VERDICT_LABEL: Record<Verdict, string> = { pass: "Should scan", warn: "Check before it runs", fail: "Likely to fail" };

const UNIT_MM: Record<string, number> = { in: 25.4, ft: 304.8, cm: 10, m: 1000, mm: 1 };
export const toMm = (value: number, unit: string): number => value * (UNIT_MM[unit] ?? NaN);
