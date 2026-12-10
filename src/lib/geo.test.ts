import { describe, expect, it } from "vitest";
import { layoutPoints, parseLatLng, scaleBar } from "./geo";

describe("billboard positions", () => {
  it("reads coordinates and refuses what is not a place", () => {
    expect(parseLatLng("33.6846, -117.8265")).toEqual({ lat: 33.6846, lng: -117.8265 });
    expect(parseLatLng(" 33.68;-117.82 ")).toEqual({ lat: 33.68, lng: -117.82 });
    for (const bad of ["", "Irvine", "33.68", "91, 10", "10, 181", "0, 0", "33.68, -117.82, 5", undefined]) expect(parseLatLng(bad)).toBeNull();
  });
  it("keeps north up, east right, and true proportions at the latitude", () => {
    // Irvine: one face 10 km north, one 10 km east of the first.
    const a = { lat: 33.68, lng: -117.82 }, north = { lat: 33.68 + 10 / 111.32, lng: -117.82 }, east = { lat: 33.68, lng: -117.82 + 10 / (111.32 * Math.cos((33.725 * Math.PI) / 180)) };
    const { xy, kmPerPx } = layoutPoints([a, north, east], 400, 300, 20);
    expect(xy[1]!.y).toBeLessThan(xy[0]!.y); expect(xy[2]!.x).toBeGreaterThan(xy[0]!.x);
    expect(Math.abs((xy[0]!.y - xy[1]!.y) - (xy[2]!.x - xy[0]!.x))).toBeLessThan(0.5);
    expect((xy[0]!.y - xy[1]!.y) * kmPerPx).toBeCloseTo(10, 1);
    for (const p of xy) { expect(p.x).toBeGreaterThanOrEqual(20 - 0.01); expect(p.x).toBeLessThanOrEqual(380.01); expect(p.y).toBeGreaterThanOrEqual(20 - 0.01); expect(p.y).toBeLessThanOrEqual(280.01); }
  });
  it("centres a single face and does not zoom in without limit", () => {
    const one = layoutPoints([{ lat: 33.68, lng: -117.82 }], 400, 300, 20);
    expect(one.xy[0]).toEqual({ x: 200, y: 150 });
    expect(one.kmPerPx).toBeGreaterThan(0);
    expect(layoutPoints([], 400, 300, 20).xy).toEqual([]);
  });
  it("picks a round scale bar that fits", () => {
    expect(scaleBar(0.1, 120, "km")).toEqual({ px: 100, label: "10 km" });
    const mi = scaleBar(0.1, 120, "mi"); expect(mi.label).toBe("5 mi"); expect(mi.px).toBeLessThanOrEqual(120);
  });
});
