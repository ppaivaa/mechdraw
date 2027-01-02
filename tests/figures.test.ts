import { describe, expect, it } from "vitest";
import { strToU8 } from "fflate";
import { addAtom, addBond, emptyDoc, newId } from "../src/model/doc";
import { mergeInto } from "../src/model/merge";
import { compoundNumbers, makeVariant, newCompound, renumber, retyped } from "../src/model/compounds";
import { addPicture, pictureData } from "../src/model/pictures";
import { conditionBoxes, detachConditions } from "../src/render/conditions";
import { formulaMarkup } from "../src/chem/formula";
import { insertText } from "../src/chem/rdkit";
import { stereoLabels, undefinedCentres } from "../src/chem/stereo";
import { drawingIn, drawingText, intoPNG, intoSVG, parseDrawing } from "../src/io/embed";
import { renderDoc, toSVG } from "../src/render/svg";
import type { Arrow, Doc } from "../src/model/types";

const DOT = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const from = async (smiles: string) => { const d = emptyDoc(); await insertText(d, smiles); return d; };

describe("stereo labels", () => {
  const labels = async (s: string) => { const r = await stereoLabels(await from(s)); return [...r.atoms, ...r.bonds].map(([, l]) => l).join(""); };
  it.each([
    ["N[C@@H](C)C(=O)O", "S"],
    ["N[C@H](C)C(=O)O", "R"],
    ["NC(C)C(=O)O", "?"],
    ["C/C=C/C(=O)O", "E"],
    ["C/C=C\\C(=O)O", "Z"],
    ["CCO", ""],
  ])("%s is %s", async (s, want) => expect(await labels(s)).toBe(want));

  it("keeps the question mark out of an exported figure", async () => {
    const d = await from("NC(C)C(=O)O");
    d.stereo = await stereoLabels(d);
    expect(undefinedCentres(d.stereo)).toHaveLength(1);
    expect(renderDoc(d).body).toContain(">?<");
    expect(toSVG(d)).not.toContain(">?<");
  });
});

describe("compound numbers", () => {
  const page = (...at: [number, number][]): Doc => {
    const d = emptyDoc();
    for (const [x, y] of at) d.texts.push({ id: newId(d), x, y, text: "", cpd: { n: newCompound(), fmt: "**#**" } });
    renumber(d);
    return d;
  };
  const read = (d: Doc) => [...compoundNumbers(d).values()];

  it("follow the reading order and close the gaps", () => {
    const d = page([10, 0.4], [0, 0], [0, 8]);
    expect(d.texts.map((t) => t.text)).toEqual(["**2**", "**1**", "**3**"]);
    d.texts.splice(1, 1);
    renumber(d);
    expect(d.texts.map((t) => t.text)).toEqual(["**1**", "**2**"]);
    d.firstCpd = 5;
    expect(read(d)).toEqual(["5", "6"]);
  });

  it("letter the variants of a compound", () => {
    const d = page([0, 0], [5, 0], [10, 0], [15, 0]);
    makeVariant(d, d.texts[2], d.texts[1]);
    expect(read(d)).toEqual(["1", "2a", "2b", "3"]);
  });

  it("keep the number when text is added, and let go when it is removed", () => {
    const d = page([0, 0], [5, 0]);
    retyped(d.texts[1], "**2** (92%)", "2");
    expect(d.texts[1].cpd!.fmt).toBe("**#** (92%)");
    retyped(d.texts[1], "product", "2");
    expect(d.texts[1].cpd).toBeUndefined();
  });

  it("go with their molecule, also when copied", () => {
    const d = emptyDoc(), a = addAtom(d, 0, 0), b = addAtom(d, 1, 0);
    addBond(d, a.id, b.id);
    d.texts.push({ id: newId(d), x: 0, y: 2, text: "", cpd: { n: 7, atom: a.id, fmt: "#" } });
    const e = emptyDoc();
    addAtom(e, 9, 9);
    mergeInto(e, d);
    expect(e.atoms.find((x) => x.id === e.texts[0].cpd!.atom)).toMatchObject({ x: 0, y: 0 });
    e.atoms = [];
    renumber(e);
    expect(e.texts).toHaveLength(0);
  });
});

describe("conditions on an arrow", () => {
  const arrow = (o: Partial<Arrow> = {}): Arrow => ({ id: 1, kind: "reaction", x1: 0, y1: 0, x2: 4, y2: 0, above: "K2CO3", below: "DMF, 80 °C", ...o });
  const st = emptyDoc().style;

  it("sit centred above and below, and follow the arrow", () => {
    const [up, down] = conditionBoxes(st, arrow());
    expect(up.y1).toBeLessThan(0);
    expect(down.y0).toBeGreaterThan(0);
    expect((up.x0 + up.x1) / 2).toBeCloseTo(2 * st.bondLength);
    const [moved] = conditionBoxes(st, arrow({ x1: 3, x2: 7 }));
    expect(moved.x0 - up.x0).toBeCloseTo(3 * st.bondLength);
  });

  it("go beside an upright arrow", () => {
    const [r, l] = conditionBoxes(st, arrow({ x2: 0, y2: 4 }));
    expect(r.x0).toBeGreaterThan(0);
    expect(l.x1).toBeLessThan(0);
  });

  it("can become captions", () => {
    const d = emptyDoc();
    d.nextId = 2;
    d.arrows.push(arrow());
    expect(detachConditions(d)).toHaveLength(2);
    expect(d.arrows[0].above).toBeUndefined();
    expect(d.texts.map((t) => t.text).join()).toContain("K_{2}CO_{3}");
  });

  it("lower the numbers of formulas only", () => {
    expect(formulaMarkup("K2CO3, H2O (2 equiv), P450, 24 h")).toBe("K_{2}CO_{3}, H_{2}O (2 equiv), P450, 24 h");
  });
});

describe("exported figures that open again", () => {
  const same = (a: Doc, b: Doc) => { expect(b.atoms).toEqual(a.atoms); expect(b.bonds).toEqual(a.bonds); };

  it("through SVG and PNG", async () => {
    const d = await from("CC(=O)O");
    same(d, parseDrawing(drawingIn(strToU8(intoSVG(toSVG(d), d)))!));
    const png = Uint8Array.from(atob(DOT.split(",")[1]), (c) => c.charCodeAt(0));
    same(d, parseDrawing(drawingIn(intoPNG(png, d))!));
    expect(drawingIn(png)).toBeNull();
  });

  it("with their pictures", () => {
    const d = emptyDoc(), pic = addPicture(DOT);
    d.arrows.push({ id: newId(d), kind: "shape", shape: "image", pic, x1: 0, y1: 0, x2: 3, y2: 3 });
    const back = parseDrawing(drawingIn(strToU8(drawingText(d)))!);
    expect(pictureData(back.arrows[0].pic)).toBe(DOT);
    expect(toSVG(d)).toContain(DOT);
  });

  it("without letting markup in", () => {
    const evil = { ...emptyDoc(), atoms: [{ id: 1, x: 0, y: 0, el: "N", color: '"/><script>x</script>' }], pictures: { k: "javascript:alert(1)" } };
    const d = parseDrawing(JSON.stringify(evil));
    expect(toSVG(d)).not.toContain("<script");
    expect(pictureData("k")).toBeUndefined();
  });
});

describe("bonds between two labels", () => {
  const strokes = async (s: string) => { const d = await from(s); return (renderDoc(d).body.match(/<line /g) ?? []).length; };
  it("stay visible in phosphate, sulfonyl and nitro groups", async () => {
    expect(await strokes("OP(=O)(O)O")).toBe(5);
    expect(await strokes("CS(=O)(=O)C")).toBe(6);
    expect(await strokes("C[N+](=O)[O-]")).toBe(4);
  });
  it("reach the ring N of proline on both sides", async () => {
    const d = await from("O=C(O)C1CCCN1"), n = d.atoms.find((a) => a.el === "N")!, all = (renderDoc(d).body.match(/<line /g) ?? []).length;
    expect(d.bonds.filter((b) => b.a === n.id || b.b === n.id)).toHaveLength(2);
    expect(all).toBe(d.bonds.length + 1);
  });
});
