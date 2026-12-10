import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { placementGuidance, specSheet } from "./spec-sheet";
import { decodePdfNode } from "./verify-node";

const pdfText = (pdf: Uint8Array) => { const f = join(mkdtempSync(join(tmpdir(), "spec-")), "s.pdf"); writeFileSync(f, pdf); return execFileSync("pdftotext", ["-layout", f, "-"]).toString(); };
const base = { url: "https://smqr.co/Ab3dE9", campaign: "Spring buy", date: "2026-12-10" };

describe("spec sheet", () => {
  it("is one page whose code decodes from the real PDF and which names the placement", async () => {
    const file = await specSheet({ ...base, media: "ooh", mediaLabel: "Billboard / OOH", name: "I-405 at Jamboree, northbound", details: [{ label: "Operator", value: "Outfront" }, { label: "Location", value: "I-405 at Jamboree" }], slug: "i-405" });
    expect(file.name).toBe("i-405-spec-sheet.pdf");
    const pdf = file.body as Uint8Array;
    expect(decodePdfNode(pdf)).toBe(base.url);
    const text = pdfText(pdf);
    expect(text).toContain("I-405 at Jamboree, northbound");
    expect(text).toContain("Operator: Outfront");
    expect(text).toContain("https://smqr.co/Ab3dE9");
    expect(text).toContain("not measured results");
    expect(text.split("\f").filter((p) => p.trim()).length).toBe(1);
  });
  it("gives TV its own guidance and decodes too", async () => {
    const file = await specSheet({ ...base, media: "tv", mediaLabel: "TV", name: "KTLA early news :30", details: [] });
    expect(decodePdfNode(file.body as Uint8Array)).toBe(base.url);
    const text = pdfText(file.body as Uint8Array);
    expect(text).toContain("title-safe"); expect(text).toContain("8 seconds or more"); expect(text).not.toContain("Minimum width");
  });
  it("survives names the built-in fonts cannot draw, and very long values", async () => {
    const file = await specSheet({ ...base, media: "print", mediaLabel: "Print", name: "小籠包 “Spring” — issue №4 ✓", details: [{ label: "Position", value: "x".repeat(200) }] });
    expect(decodePdfNode(file.body as Uint8Array)).toBe(base.url);
    expect(pdfText(file.body as Uint8Array)).toContain('"Spring" - issue');
  });
  it("scales its size guidance with how dense the code is", () => {
    expect(placementGuidance("tv", 25)[0]).toContain("18%");
    expect(placementGuidance("tv", 37)[0]).toContain("25%");
    expect(placementGuidance("print", 25)[2]).toContain("2.0 in");
  });
});
