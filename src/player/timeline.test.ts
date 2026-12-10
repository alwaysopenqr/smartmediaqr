import { describe, expect, it } from "vitest";
import { overlayCard } from "../overlay/card";
import scanWorker from "../scan-worker/handler";
import type { Env } from "../scan-worker/handler";
import { playerDemoPage } from "./demo-page";
import { activeAt, validateTimeline, type Timeline } from "./timeline";

const card = (code: string) => { const c = overlayCard({ url: `https://s.test/${code}`, label: code }); return { code, label: code, svg: c.svg, width: c.width, height: c.height }; };
const TL: Timeline = { id: "demo-reel", version: 3, title: "Demo", durationSec: 20, moments: [{ id: "m-one", startSec: 2, endSec: 7, ...card("XLBtv1") }, { id: "m-two", startSec: 9, endSec: 14, ...card("DIYtv1") }] };
const NOW = Date.parse("2026-12-10T12:00:00Z");

describe("owned-player timeline", () => {
  it("shows each moment in its own range and nothing between", () => {
    const at = (t: number) => activeAt(TL, t, NOW)?.id ?? null;
    expect([0, 1.99, 2, 4.5, 6.99, 7, 8, 9, 13.99, 14, 19].map(at)).toEqual([null, null, "m-one", "m-one", "m-one", null, null, "m-two", "m-two", null, null]);
  });

  it("follows scrubbing in any direction, with no memory of where it was", () => {
    expect([12, 3, 8, 12, 0].map((t) => activeAt(TL, t, NOW)?.code ?? null)).toEqual(["DIYtv1", "XLBtv1", null, "DIYtv1", null]);
  });

  it("where two ranges overlap, the one that started later wins", () => {
    const over = { ...TL, moments: [{ ...TL.moments[0]!, endSec: 12 }, TL.moments[1]!] };
    expect(activeAt(over, 10, NOW)?.id).toBe("m-two");
    expect(activeAt(over, 8, NOW)?.id).toBe("m-one");
  });

  it("shows nothing for an expired, missing or malformed timeline", () => {
    expect(activeAt({ ...TL, validUntil: "2026-12-10T11:59:59Z" }, 3, NOW)).toBeNull();
    expect(activeAt({ ...TL, validUntil: "2026-12-11T00:00:00Z" }, 3, NOW)?.id).toBe("m-one");
    expect(activeAt({ ...TL, validUntil: "not a date" }, 3, NOW)).toBeNull();
    expect(activeAt(null, 3, NOW)).toBeNull();
    expect(activeAt({ ...TL, moments: "x" as never }, 3, NOW)).toBeNull();
    expect(activeAt({ ...TL, moments: [{ ...TL.moments[0]!, startSec: 7, endSec: 2 }, null as never] }, 3, NOW)).toBeNull();
    expect(activeAt(TL, Number.NaN, NOW)).toBeNull();
    expect(activeAt(TL, -1, NOW)).toBeNull();
  });

  it("refuses to publish operator mistakes", () => {
    expect(validateTimeline(TL)).toEqual([]);
    expect(validateTimeline({ ...TL, moments: [{ ...TL.moments[0]!, endSec: 25 }] }).join(" ")).toContain("inside the video");
    expect(validateTimeline({ ...TL, moments: [{ ...TL.moments[0]!, startSec: 7, endSec: 2 }] }).join(" ")).toContain("time range");
    expect(validateTimeline({ ...TL, moments: [{ ...TL.moments[0]!, svg: "<g><script>1</script></g>" }] }).join(" ")).toContain("card graphic");
    expect(validateTimeline({ ...TL, validUntil: "soon" }).join(" ")).toContain("validUntil");
  });

  it("the demo page embeds the same function the tests run", () => {
    const page = playerDemoPage("/live/t/demo-reel");
    const embedded = /var pick=([\s\S]*?);\nvar tl=null/.exec(page)?.[1];
    expect(embedded).toBeTruthy();
    const pick = new Function(`return (${embedded})`)() as typeof activeAt;
    for (const t of [0, 2, 6.99, 7, 9, 13.99, 14]) expect(pick(TL, t, NOW)?.id ?? null).toBe(activeAt(TL, t, NOW)?.id ?? null);
    expect(pick({ ...TL, validUntil: "2026-12-10T11:00:00Z" }, 3, NOW)).toBeNull();
  });
});

describe("timeline routes", () => {
  const run = async (path: string, simulate = "on", method = "GET") => {
    const env = { SIMULATE: simulate, CODES: { get: async (k: string) => (k === "t:demo-reel" ? TL : null) } } as unknown as Env;
    const res = await scanWorker.fetch(new Request(`https://s.test${path}`, { method }), env, { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext);
    return { status: res.status, text: await res.text() };
  };
  it("serves a published timeline read-only and the demo player only where simulation is on", async () => {
    expect(JSON.parse((await run("/live/t/demo-reel")).text).version).toBe(3);
    expect((await run("/live/t/unknown-one")).status).toBe(404);
    expect((await run("/live/t/demo-reel", "on", "POST")).status).toBe(405);
    expect((await run("/live/player/demo-reel")).text).toContain("/live/t/demo-reel");
    expect((await run("/live/player/demo-reel", "")).status).toBe(404);
  });
});
