import { describe, expect, it } from "vitest";
import { parseMarkup } from "../src/chem/labels";
import { emptyDoc } from "../src/model/doc";
import { toSVG } from "../src/render/svg";
import { fontsUsed, pdfFamily, withPdfFont } from "../src/io/pdf";
import { writeCDXML } from "../src/io/cdxml-write";

describe("text styling", () => {
  it("reads italic and underline markup in captions only", () => {
    const s = parseMarkup("a *b* __c__ d", false);
    expect(s.find((x) => x.text === "b")?.italic).toBe(true);
    expect(s.find((x) => x.text === "c")?.underline).toBe(true);
    // in chemical labels a star stays a star
    expect(parseMarkup("R*", true).map((x) => x.text).join("")).toBe("R*");
    // a lone star is just a character
    expect(parseMarkup("5 * 3", false).map((x) => x.text).join("")).toBe("5 * 3");
  });

  it("draws font, italic and underline, and maps them to embedded PDF fonts", () => {
    const doc = emptyDoc();
    doc.texts.push({ id: 1, x: 0, y: 0, text: "Serif", font: "serif", italic: true, underline: true });
    doc.texts.push({ id: 2, x: 0, y: 2, text: "Mono **bold**", font: "mono" });
    const svg = toSVG(doc);
    expect(svg).toContain('font-style="italic"');
    expect(svg).toMatch(/<line [^>]*stroke-width/);
    const pdf = withPdfFont(svg);
    expect(pdf).toContain('font-family="LiberationSerif"');
    expect(pdf).toContain('font-family="LiberationMono"');
    expect(fontsUsed(pdf)).toEqual(expect.arrayContaining([["LiberationSerif", "italic"], ["LiberationMono", "bold"], ["LiberationSans", "normal"]]));
    expect(pdfFamily("Arial, Helvetica, sans-serif")).toBe("LiberationSans");
  });

  it("writes italic and underline faces to CDXML", () => {
    const doc = emptyDoc();
    doc.texts.push({ id: 1, x: 0, y: 0, text: "x", italic: true, underline: true });
    expect(writeCDXML(doc)).toMatch(/face="6"/);
  });
});
