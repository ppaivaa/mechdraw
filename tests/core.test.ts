import { describe, expect, it } from "vitest";
import { emptyDoc, addAtom, addBond, Index } from "../src/model/doc";
import { atomInfo, validate } from "../src/model/valence";
import { interpretLabel, parseMarkup } from "../src/chem/labels";
import { toMolblock, fromMolblock } from "../src/chem/molfile";
import { renderDoc, toSVG } from "../src/render/svg";
import { allowedValences } from "../src/model/elements";

function chain(els: string[], orders: number[] = []) {
  const doc = emptyDoc();
  const ids = els.map((el, i) => addAtom(doc, i, 0, el).id);
  for (let i = 1; i < ids.length; i++) addBond(doc, ids[i - 1], ids[i], (orders[i - 1] ?? 1) as any);
  return { doc, ids };
}

describe("valence", () => {
  it("adds implicit hydrogens", () => {
    const { doc, ids } = chain(["C", "C", "O"]);
    const idx = new Index(doc);
    expect(atomInfo(idx, idx.atom.get(ids[0])!).h).toBe(3);
    expect(atomInfo(idx, idx.atom.get(ids[2])!).h).toBe(1);
  });
  it("flags five-bonded carbon", () => {
    const doc = emptyDoc();
    const c = addAtom(doc, 0, 0, "C");
    for (let i = 0; i < 5; i++) addBond(doc, c.id, addAtom(doc, Math.cos(i), Math.sin(i), "C").id);
    const problems = validate(new Index(doc));
    expect(problems.get(c.id)).toMatch(/valence 5/);
  });
  it("accepts ammonium only with a + charge", () => {
    const doc = emptyDoc();
    const n = addAtom(doc, 0, 0, "N");
    for (let i = 0; i < 4; i++) addBond(doc, n.id, addAtom(doc, Math.cos(i), Math.sin(i), "C").id);
    expect(validate(new Index(doc)).has(n.id)).toBe(true);
    n.charge = 1;
    expect(validate(new Index(doc)).has(n.id)).toBe(false);
  });
  it("knows charged valences", () => {
    expect(allowedValences("O", -1)).toEqual([1]);
    expect(allowedValences("N", 1)).toEqual([4]);
    expect(allowedValences("C", 1)).toEqual([3]);
    expect(allowedValences("B", -1)).toEqual([4]);
  });
  it("skips atoms marked don't check", () => {
    const doc = emptyDoc();
    const c = addAtom(doc, 0, 0, "C", { noCheck: true });
    for (let i = 0; i < 5; i++) addBond(doc, c.id, addAtom(doc, Math.cos(i), Math.sin(i), "C").id);
    expect(validate(new Index(doc)).size).toBe(0);
  });
});

describe("labels", () => {
  it("reads elements, H counts and charges", () => {
    expect(interpretLabel("Cl")).toMatchObject({ el: "Cl" });
    expect(interpretLabel("NH2")).toMatchObject({ el: "N", hCount: 2 });
    expect(interpretLabel("NH3+")).toMatchObject({ el: "N", hCount: 3, charge: 1 });
    expect(interpretLabel("O-")).toMatchObject({ el: "O", charge: -1 });
    expect(interpretLabel("HO")).toMatchObject({ el: "O", hCount: 1 });
    expect(interpretLabel("n")).toMatchObject({ el: "N" });
  });
  it("keeps abbreviations and free labels", () => {
    expect(interpretLabel("CO2Me")).toMatchObject({ label: "CO2Me" });
    expect(interpretLabel("MeO2C")).toMatchObject({ label: "CO2Me" });
    expect(interpretLabel("Ser_nuc")).toMatchObject({ el: "*", label: "Ser_nuc", noCheck: true });
  });
  it("formats sub- and superscripts", () => {
    expect(parseMarkup("CO2Me", true)).toEqual([{ text: "CO", kind: "n" }, { text: "2", kind: "sub" }, { text: "Me", kind: "n" }]);
    expect(parseMarkup("His^41", true)).toEqual([{ text: "His", kind: "n" }, { text: "41", kind: "sup" }]);
    expect(parseMarkup("Ser_{nuc}", false)).toEqual([{ text: "Ser", kind: "n" }, { text: "nuc", kind: "sub" }]);
    expect(parseMarkup("Fe2+", true)).toEqual([{ text: "Fe", kind: "n" }, { text: "2+", kind: "sup" }]);
  });
});

describe("molfile", () => {
  it("round-trips atoms, bonds and charges", () => {
    const { doc } = chain(["C", "C", "O"], [1, 2]);
    doc.atoms[2].charge = 1;
    const block = toMolblock(doc);
    expect(block).toMatch(/M {2}CHG {2}1 {3}3 {3}1/);
    const back = fromMolblock(block).doc;
    expect(back.atoms.map((a) => a.el)).toEqual(["C", "C", "O"]);
    expect(back.bonds.map((b) => b.order)).toEqual([1, 2]);
    expect(back.atoms[2].charge).toBe(1);
    expect(Math.abs(back.atoms[1].x - back.atoms[0].x)).toBeCloseTo(1);
  });
});

describe("render", () => {
  it("draws labels and bonds", () => {
    const { doc } = chain(["C", "C", "O"]);
    const r = renderDoc(doc);
    expect(r.body).toContain(">O<");
    expect(r.body).toContain(">H<");
    expect(r.labels.size).toBe(1);
    expect(toSVG(doc)).toMatch(/^<\?xml/);
  });
});
