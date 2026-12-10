import { describe, expect, it } from "vitest";
import { exportPlacementCode } from "./export";
import { buildMatrix, chooseEc, type MediaProfile } from "./matrix";
import { toPng, toSvg } from "./render";
import { decodePng, decodeSvg, mustEqual, QrDecodeError } from "./verify";
import { decodeFileNode, decodePngNode, decodeSvgNode } from "./verify-node";

const urls = ["https://smqr.co/k7Qm2x", "https://smartmediaqr-scan-staging.calm-snow-089c.workers.dev/Ab3dE9", "https://smqr.co/ZZZZZZZZZZZZ"];
const profiles: MediaProfile[] = ["tv", "print", "ooh", "other"];

describe("QR exports", () => {
  for (const profile of profiles) for (const url of urls) {
    it(`every ${profile} file decodes to ${url} in an independent renderer`, async () => {
      const files = await exportPlacementCode(url, profile); // each already read back at export time
      expect(files.length).toBe(3);
      for (const f of files) expect(decodeFileNode(f.name, f.body), f.name).toBe(url);
    });
  }

  it("TV uses the lowest correction, print and OOH a higher one, a logo the highest", () => {
    expect(chooseEc("tv")).toBe("L");
    expect(chooseEc("print")).toBe("Q");
    expect(chooseEc("ooh")).toBe("Q");
    expect(chooseEc("tv", true)).toBe("H");
    expect(buildMatrix(urls[0]!, "tv").size).toBeLessThanOrEqual(buildMatrix(urls[0]!, "ooh").size);
  });

  it("the Worker-side readers agree with the independent ones", async () => {
    const m = buildMatrix(urls[0]!, "print");
    const svg = toSvg(m);
    expect(decodeSvg(svg)).toBe(urls[0]);
    expect(decodeSvgNode(svg)).toBe(urls[0]);
    const png = await toPng(m, { minWidth: 600 });
    expect(await decodePng(png)).toBe(urls[0]);
    expect(decodePngNode(png)).toBe(urls[0]);
  });

  it("a wrong or unreadable file is refused", async () => {
    const m = buildMatrix(urls[0]!, "print");
    expect(() => mustEqual("svg", decodeSvg(toSvg(m)), "https://smqr.co/other")).toThrow(QrDecodeError);
    // Low contrast: light grey on white must not pass in either reader.
    const faint = toSvg(m, { fg: "#f4f4f4", bg: "#ffffff" });
    expect(decodeSvg(faint)).toBeNull();
    expect(decodeSvgNode(faint)).toBeNull();
    const png = await toPng(m, { minWidth: 300 });
    png[png.length - 20] = png[png.length - 20]! ^ 0xff; // damage the image data
    await expect(decodePng(png)).rejects.toThrow();
  });
});
