import { describe, expect, it } from "vitest";
import { checkOnScreen, checkPrinted, formatLength, toMm } from "./scannability";

describe("printed and billboard codes", () => {
  it("passes a 25-module code at one tenth of the distance and says how far it reaches", () => {
    const r = checkPrinted({ widthMm: toMm(1, "ft"), distanceMm: toMm(10, "ft"), modules: 25 });
    expect(r.verdict).toBe("pass");
    expect(r.checks[0]!.why).toContain("about 10 ft");
    expect(r.validated).toBe(false);
  });
  it("asks more of a denser code", () => {
    expect(checkPrinted({ widthMm: 1000, distanceMm: 10_000, modules: 25 }).verdict).toBe("pass");
    const dense = checkPrinted({ widthMm: 1000, distanceMm: 10_000, modules: 37, system: "metric" });
    expect(dense.verdict).toBe("warn");
    expect(dense.checks[0]).toMatchObject({ title: "Borderline for the distance", fix: expect.stringContaining("at least 1.4 m wide") });
  });
  it("fails a billboard code that is far too small, with the size to use instead", () => {
    const r = checkPrinted({ widthMm: toMm(2, "ft"), distanceMm: toMm(300, "ft"), modules: 25 });
    expect(r.verdict).toBe("fail");
    expect(r.checks[0]!.fix).toMatch(/at least 30 ft wide.*within 20 ft/);
  });
  it("fails a code too small to print even when the distance is short", () => {
    const r = checkPrinted({ widthMm: 12, distanceMm: 100, modules: 25, system: "metric" });
    expect(r.verdict).toBe("fail");
    expect(r.checks.map((c) => c.title)).toContain("Too small to print reliably");
  });
  it("needs both numbers", () => { expect(checkPrinted({ widthMm: 0, distanceMm: 100, modules: 25 }).verdict).toBe("fail"); expect(checkPrinted({ widthMm: NaN, distanceMm: 100, modules: 25 }).verdict).toBe("fail"); });
  it("formats lengths in each system", () => {
    expect([formatLength(25.4, "us"), formatLength(304.8 * 3, "us"), formatLength(304.8 * 40, "us"), formatLength(45, "metric"), formatLength(450, "metric"), formatLength(4500, "metric")]).toEqual(["1.0 in", "3.0 ft", "40 ft", "4.5 cm", "45 cm", "4.5 m"]);
  });
});

describe("codes on a screen", () => {
  const ok = { heightShare: 0.2, seconds: 10, modules: 25, insideSafeArea: true };
  it("passes a code that is large, up long enough and in the safe area", () => { expect(checkOnScreen(ok)).toMatchObject({ verdict: "pass", validated: false }); });
  it("warns on 5 to 8 seconds and fails under 5", () => {
    expect(checkOnScreen({ ...ok, seconds: 6 }).verdict).toBe("warn");
    const brief = checkOnScreen({ ...ok, seconds: 3 });
    expect(brief.verdict).toBe("fail");
    expect(brief.checks.find((c) => c.verdict === "fail")!.fix).toContain("at least 8 seconds");
  });
  it("warns when small and fails when tiny, scaled for a denser code", () => {
    expect(checkOnScreen({ ...ok, heightShare: 0.14 }).verdict).toBe("warn");
    expect(checkOnScreen({ ...ok, heightShare: 0.08 }).verdict).toBe("fail");
    expect(checkOnScreen({ ...ok, heightShare: 0.2, modules: 37 }).verdict).toBe("warn");
  });
  it("warns outside the safe area and on a busy background, and the worst check wins", () => {
    const r = checkOnScreen({ ...ok, insideSafeArea: false, busyBackground: true });
    expect(r.verdict).toBe("warn");
    expect(r.checks.filter((c) => c.verdict === "warn").map((c) => c.title)).toEqual(["Outside the safe area", "Busy or fast-cutting picture behind it"]);
    expect(checkOnScreen({ ...ok, insideSafeArea: false, seconds: 2 }).verdict).toBe("fail");
  });
  it("speaks of width for a vertical video", () => { expect(checkOnScreen({ ...ok, vertical: true }).checks[0]!.why).toContain("picture width"); });
});
