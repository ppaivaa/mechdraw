import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { readCDXML } from "../src/io/cdxml";
import { Index } from "../src/model/doc";
import { validate } from "../src/model/valence";

describe("cdxml", () => {
  const doc = readCDXML(readFileSync(`${__dirname}/fixtures/sample.cdxml`, "utf8"));
  it("reads atoms, labels, bonds and colours", () => {
    expect(doc.atoms.map((a) => a.el)).toEqual(["C", "C", "O", "N", "C"]);
    expect(doc.atoms[4].label).toBe("CO2Me");
    expect(doc.atoms[3].color).toBe("#0000FF");
    expect(doc.bonds[1]).toMatchObject({ order: 2, color: "#FF0000" });
    expect(doc.bonds[2].style).toBe("wedge");
  });
  it("scales to the document bond length", () => {
    const [a, b] = doc.atoms;
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeCloseTo(1, 2);
  });
  it("reads text with subscripts and arrows", () => {
    expect(doc.texts[0].text).toBe("Ser_{nuc}");
    expect(doc.arrows).toHaveLength(1);
  });
  it("gives a chemically valid structure", () => {
    expect(validate(new Index(doc)).size).toBe(0);
  });
});
