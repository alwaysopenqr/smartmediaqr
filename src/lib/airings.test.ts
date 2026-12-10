import { describe, expect, it } from "vitest";
import { airingLift, daypart, localParts, parseAiringLog, zonedToUtc, type MinuteRow } from "./airings";

const LA = "America/Los_Angeles";
describe("airing log", () => {
  it("reads local times in the chosen zone, in winter and summer", () => {
    const rows = parseAiringLog("station,airtime,length\nKTLA,2026-12-10 18:05,30\nKTLA,7/4/2026 6:05 PM,:15\n", LA);
    expect(rows).toEqual([{ station: "KTLA", airedAt: "2026-07-05T01:05:00.000Z", spotSeconds: 15 }, { station: "KTLA", airedAt: "2026-12-11T02:05:00.000Z", spotSeconds: 30 }]);
    expect(parseAiringLog("Station,Date,Time\nWGN,\"Dec 10, 2026\",5:35 PM", "America/Chicago")[0]!.airedAt).toBe("2026-12-10T23:35:00.000Z");
  });
  it("an explicit offset wins over the chosen zone; duplicates collapse", () => {
    const rows = parseAiringLog("station\tairtime\nKOMO\t2026-12-10T18:05:00-08:00\nKOMO\t2026-12-11T02:05:00Z\n", "America/New_York");
    expect(rows).toEqual([{ station: "KOMO", airedAt: "2026-12-11T02:05:00.000Z", spotSeconds: null }]);
  });
  it("refuses a time skipped by daylight saving and takes the first of a repeated one", () => {
    expect(zonedToUtc(2026, 3, 8, 2, 30, 0, LA)).toBeNull();
    expect(zonedToUtc(2026, 11, 1, 1, 30, 0, LA)!.toISOString()).toBe("2026-11-01T08:30:00.000Z");
    expect(zonedToUtc(2026, 12, 10, 18, 5, 0, "America/Phoenix")!.toISOString()).toBe("2026-12-11T01:05:00.000Z");
  });
  it("names the row for each problem and saves nothing", () => {
    expect(() => parseAiringLog("station,airtime\nKTLA,yesterday\n,2026-12-10 18:05\nKTLA,2026-02-30 18:05", LA)).toThrow(/Row 2: .*Row 3: the station is missing\. Row 4: .*Nothing was saved\./);
    expect(() => parseAiringLog("station,airtime,length\nKTLA,2026-12-10 18:05,half a minute", LA)).toThrow(/Row 2: "half a minute" is not a spot length/);
    expect(() => parseAiringLog("a,b\n1,2", LA)).toThrow(/needs "station" and "airtime"/);
    expect(() => parseAiringLog("station,airtime\nKTLA,2026-12-10 18:05", "Mars/Olympus")).toThrow(/time zone/);
    expect(() => parseAiringLog(`station,airtime\n${"KTLA,2026-12-10 18:05\n".repeat(2001)}`, LA)).toThrow(/more than 2,000/);
  });
  it("dayparts follow the local hour", () => {
    expect(localParts(new Date("2026-12-11T02:05:00Z"), LA)).toMatchObject({ hour: 18, label: "Thu Dec 10, 6:05 PM" });
    expect([4, 6, 12, 18, 20, 23].map(daypart)).toEqual(["Overnight", "Early morning", "Daytime", "Early fringe", "Prime", "Late"]);
  });
});

describe("requests after an airing", () => {
  const T = Date.parse("2026-12-11T02:05:00Z");
  const min = (offset: number, n: number, code = "KTLA01"): MinuteRow => ({ minute: new Date(T + offset * 60_000).toISOString().slice(0, 16), code, n });
  const codes = (s: string) => (s.toLowerCase() === "ktla" ? ["KTLA01"] : s.toLowerCase() === "kabc" ? ["KABC01"] : []);
  const opts = { zone: LA, now: new Date(T + 3 * 3_600_000), countingSince: new Date(T - 5 * 3_600_000).toISOString() };

  it("compares the 10 minutes after with the hour before, on that station's codes only", () => {
    const rows = [min(-50, 3), min(-20, 3), min(0, 4), min(2, 9), min(9, 5), min(10, 7), min(1, 50, "KABC01")];
    const r = airingLift([{ station: "KTLA", airedAt: new Date(T).toISOString(), spotSeconds: 30 }], rows, codes, opts);
    expect(r.airings[0]).toMatchObject({ station: "KTLA", after: 18, expected: 1, lift: 17, daypart: "Early fringe", local: "Thu Dec 10, 6:05 PM" });
    expect(r.byStation).toEqual([{ station: "KTLA", airings: 1, judged: 1, after: 18, lift: 17 }]);
  });
  it("never reports a negative lift", () => {
    const r = airingLift([{ station: "KTLA", airedAt: new Date(T).toISOString(), spotSeconds: null }], [min(-30, 60), min(1, 2)], codes, opts);
    expect(r.airings[0]).toMatchObject({ after: 2, expected: 10, lift: 0 });
  });
  it("does not judge what it cannot: no matching placement, too recent, before counting, crowded", () => {
    const a = (station: string, offsetMin: number) => ({ station, airedAt: new Date(T + offsetMin * 60_000).toISOString(), spotSeconds: null });
    expect(airingLift([a("KCAL", 0)], [], codes, opts).airings[0]!.note).toMatch(/No TV placement/);
    expect(airingLift([a("KTLA", 0)], [], codes, { ...opts, now: new Date(T + 5 * 60_000) }).airings[0]!.note).toMatch(/Too recent/);
    expect(airingLift([a("KTLA", 0)], [], codes, { ...opts, countingSince: new Date(T + 60_000).toISOString() }).airings[0]!.note).toMatch(/Before counting began/);
    expect(airingLift([a("KTLA", 0)], [], codes, { ...opts, countingSince: null }).airings[0]!.note).toMatch(/Before counting began/);
    expect(airingLift([a("KTLA", 0)], [min(1, 4)], codes, { ...opts, countingSince: new Date(T - 10 * 60_000).toISOString() }).airings[0]).toMatchObject({ after: 4, lift: null, note: expect.stringMatching(/Not enough counting/) });
    const crowded = airingLift([a("KTLA", -30), a("KTLA", 0), a("KABC", -5)], [min(1, 4)], codes, opts).airings;
    expect(crowded.find((x) => x.airedAt === a("KTLA", 0).airedAt)!.note).toMatch(/Another airing on this station/);
    expect(crowded.find((x) => x.station === "KABC")!.lift).toBe(0); // a different station's airing does not crowd it
  });
});
