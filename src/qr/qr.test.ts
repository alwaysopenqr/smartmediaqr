import { describe, expect, it } from "vitest";
import { exportPlacementCode } from "./export";
import { buildMatrix, chooseEc, type MediaProfile } from "./matrix";
import { toSvg } from "./render";
import { assertDecodes, decodeSvg, QrDecodeError } from "./verify";

const urls = ["https://smqr.co/k7Qm2x", "https://staging-scan.example.workers.dev/Ab3dE9", "https://smqr.co/ZZZZZZZZZZZZ"];
const profiles: MediaProfile[] = ["tv", "print", "ooh", "other"];

describe("QR exports", () => {
  for (const profile of profiles) for (const url of urls) {
    it(`every ${profile} file decodes to ${url}`, async () => {
      const files = await exportPlacementCode(url, profile);
      expect(files.length).toBe(3);
      // exportPlacementCode already asserted each one; decode again independently.
      for (const f of files) assertDecodes(f.name.split(".").pop() as "svg" | "png" | "pdf", f.body, url);
    });
  }

  it("TV uses the lowest correction, print and OOH a higher one, a logo the highest", () => {
    expect(chooseEc("tv")).toBe("L");
    expect(chooseEc("print")).toBe("Q");
    expect(chooseEc("ooh")).toBe("Q");
    expect(chooseEc("tv", true)).toBe("H");
    expect(buildMatrix(urls[0]!, "tv").size).toBeLessThanOrEqual(buildMatrix(urls[0]!, "ooh").size);
  });

  it("a broken file is refused", () => {
    const svg = toSvg(buildMatrix(urls[0]!, "print"));
    expect(decodeSvg(svg)).toBe(urls[0]);
    expect(() => assertDecodes("svg", svg, "https://smqr.co/other")).toThrow(QrDecodeError);
    // Low contrast: light grey on white must not pass.
    const faint = toSvg(buildMatrix(urls[0]!, "print"), { fg: "#f4f4f4", bg: "#ffffff" });
    expect(() => assertDecodes("svg", faint, urls[0]!)).toThrow(QrDecodeError);
  });
});
