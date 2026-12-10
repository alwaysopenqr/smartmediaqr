import { describe, expect, it } from "vitest";
import { DEMO_AT, DUMPLING_MOMENT } from "../../fixtures/dumplings";
import { SPONSORED_ENTRIES, SPONSORED_MOMENT } from "../../fixtures/sponsored";
import worker, { type Env } from "../scan-worker/handler";
import { renderMoment } from "./render";
import type { Moment } from "./types";
import { validateMoment } from "./validate";
import { buildView } from "./view";

const IRVINE = { city: "Irvine", regionCode: "CA", country: "US" };
const at = new Date(DEMO_AT);
const page = (m: Moment, on: boolean, geo = IRVINE) => { const v = buildView(m, { geo, at, sponsored: on }); return { v, html: renderMoment(v, { path: "/SPNtv1", carry: "" }) }; };

describe("sponsored results", () => {
  it("are off unless switched on: the page is byte for byte the page without them", () => {
    const { sponsored: _s, ...plain } = SPONSORED_MOMENT;
    expect(page(SPONSORED_MOMENT, false).html).toBe(page(plain, false).html);
    expect(page(SPONSORED_MOMENT, false).html).not.toContain("Harbor Tea Bar");
  });

  it("never change the main result, the order of the others, or the main button", () => {
    const off = page(SPONSORED_MOMENT, false).v, on = page(SPONSORED_MOMENT, true).v;
    expect(on.best).toEqual(off.best);
    expect(on.more).toEqual(off.more);
    expect(on.sponsored.map((r) => r.result.id)).toEqual(["ad-harbor-tea"]);
    const cta = (h: string) => /class="cta"[^>]*>([^<]+)</.exec(h)?.[0];
    expect(cta(page(SPONSORED_MOMENT, true).html)).toBe(cta(page(SPONSORED_MOMENT, false).html));
  });

  it("sit in their own labelled section below every organic result, with the creator's disclosure", () => {
    const { html } = page(SPONSORED_MOMENT, true);
    const section = html.indexOf('id="sponsored"');
    expect(section).toBeGreaterThan(html.indexOf('id="more"'));
    expect(section).toBeGreaterThan(html.indexOf("Jade Steam House"));
    const body = html.slice(section, html.indexOf("</section>", section));
    expect(body).toContain("<h2>Sponsored</h2>");
    expect(body).toContain("Paid placement.");
    expect(body).toContain("did not change their order");
    expect(body).toContain("was paid by Harbor Tea Bar");
    expect(body).toContain('<span class="tag ad">Sponsored</span><b>Harbor Tea Bar</b>');
    expect(body).toContain('rel="nofollow sponsored"');
    expect(html.slice(0, section)).not.toContain("Harbor Tea Bar");
  });

  it("show only in their own city", () => {
    expect(page(SPONSORED_MOMENT, true, { city: "Seattle", regionCode: "WA", country: "US" }).html).not.toContain("Sponsored");
    expect(page(SPONSORED_MOMENT, true, { city: "Boise", regionCode: "ID", country: "US" }).html).not.toContain("Sponsored");
  });

  it("a place already in the results is not repeated as an ad, and a removed item is never advertised", () => {
    const organic = DUMPLING_MOMENT.markets.irvine![1]!;
    const dup: Moment = { ...SPONSORED_MOMENT, sponsored: { disclosure: "Paid.", markets: { irvine: [organic, { ...SPONSORED_MOMENT.sponsored!.markets!.irvine![0]!, itemRemovedOn: "2026-12-01" }] } } };
    expect(page(dup, true).v.sponsored).toEqual([]);
  });

  it("cannot be published without a disclosure, with more than two, or with an unsafe link", () => {
    expect(validateMoment(SPONSORED_MOMENT)).toEqual([]);
    const ad = SPONSORED_MOMENT.sponsored!.markets!.irvine![0]!;
    expect(validateMoment({ ...SPONSORED_MOMENT, sponsored: { disclosure: "", markets: { irvine: [ad] } } }).join()).toContain("disclosure is missing");
    expect(validateMoment({ ...SPONSORED_MOMENT, sponsored: { disclosure: "Paid.", markets: { irvine: [ad, { ...ad, id: "ad2" }, { ...ad, id: "ad3" }] } } }).join()).toContain("at most 2");
    expect(validateMoment({ ...SPONSORED_MOMENT, sponsored: { disclosure: "Paid.", markets: { irvine: [{ ...ad, actions: { site: "javascript:alert(1)" } }] } } }).join()).toContain("must be an https address");
    // No disclosure in the data: nothing is shown even with the switch on.
    expect(page({ ...SPONSORED_MOMENT, sponsored: { disclosure: "", markets: { irvine: [ad] } } }, true).v.sponsored).toEqual([]);
  });

  it("through the scan Worker: hidden by default, shown with the switch, and a tap is logged as sponsored", async () => {
    const store: Record<string, unknown> = { "p:SPNtv1": SPONSORED_ENTRIES.SPNtv1, [`m:${SPONSORED_MOMENT.id}`]: SPONSORED_MOMENT };
    const run = async (path: string, on: boolean) => {
      const points: any[] = [], waits: Promise<unknown>[] = [];
      const env = { CODES: { get: async (k: string) => store[k] ?? null }, SCANS: { writeDataPoint: (p: any) => points.push(p) }, SIMULATE: "on", SPONSORED: on ? "on" : undefined } as unknown as Env;
      const ctx = { waitUntil: (p: Promise<unknown>) => waits.push(p), passThroughOnException() {} } as unknown as ExecutionContext;
      const res = await worker.fetch(new Request(`https://s.test${path}`, { headers: { "user-agent": "Mozilla/5.0 (iPhone)" } }), env, ctx);
      await Promise.all(waits);
      return { res, body: await res.text(), points };
    };
    const q = `geo=${encodeURIComponent("Irvine|CA")}&at=${encodeURIComponent(DEMO_AT)}`;
    expect((await run(`/SPNtv1?${q}`, false)).body).not.toContain("Harbor Tea Bar");
    expect((await run(`/SPNtv1?${q}`, true)).body).toContain("Harbor Tea Bar");
    const tapOff = await run(`/a/SPNtv1?r=ad-harbor-tea&t=menu&${q}`, false);
    expect(tapOff.res.status).toBe(302);
    expect(tapOff.points).toHaveLength(0);
    const tap = await run(`/a/SPNtv1?r=ad-harbor-tea&t=menu&${q}`, true);
    expect(tap.res.status).toBe(200);
    expect(tap.points[0].blobs[0]).toBe("action");
    expect(tap.points[0].blobs).toContain("sponsored");
    const organic = await run(`/a/SPNtv1?r=irv-lantern&t=menu&${q}`, true);
    expect(organic.points[0].blobs).not.toContain("sponsored");
  });
});
