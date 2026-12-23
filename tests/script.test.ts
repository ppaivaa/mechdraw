// @vitest-environment node
import { describe, expect, it } from "vitest";
import { emptyDoc, Index } from "../src/model/doc";
import { parseScript, checkMechanism, isScript, EXAMPLE_SCRIPT } from "../src/mechanism/script";
import { drawMechanism, wrapText } from "../src/mechanism/draw";
import { stubLabelBounds } from "../src/render/svg";

const EXAMPLE = EXAMPLE_SCRIPT;

describe("mechanism script parser", () => {
  it("reads species, arrows and steps", () => {
    const { script, problems } = parseScript(EXAMPLE);
    expect(problems).toEqual([]);
    expect(script.title).toBe("Serine hydrolase");
    expect(script.layout).toBe("cycle");
    expect(script.species).toHaveLength(4);
    expect(script.species.map((s) => s.stage)).toEqual(["Acylation", undefined, "Deacylation", undefined]);
    const a = script.species[0].arrows;
    expect(a.map((x) => [x.from.atoms, x.to.atoms])).toEqual([[[9], [8]], [[7, 8], [7]], [[7], [2]], [[2, 3], [3]]]);
    expect(a[0].from.lonePair).toBe(true);
    expect(script.species[0].names.get(20)).toBe("Ser195");
    expect(script.steps[0].text).toEqual(["nucleophilic attack"]);
  });
  it("reports bad lines without giving up", () => {
    const { script, problems } = parseScript("arrow: 1 -> 2\nspecies: CCO\nfoo bar\narrow: x -> y\narrow: 1 -> 2 half color=#c00 # comment");
    expect(script.species).toHaveLength(1);
    expect(problems.map((p) => p.line)).toEqual([1, 3, 4]);
    expect(script.species[0].arrows[0]).toMatchObject({ half: true, color: "#c00" });
  });
  it("tells scripts from SMILES", () => {
    expect(isScript(EXAMPLE)).toBe(true);
    expect(isScript("CCO\nc1ccccc1")).toBe(false);
  });
});

describe("step checks", () => {
  const g = (bonds: [number, number, number][], charge = 0, els = [1, 2, 3]) => ({
    els: new Map(els.map((k) => [k, "C"])),
    bonds: new Map(bonds.map(([a, b, o]) => [a < b ? `${a}-${b}` : `${b}-${a}`, o])),
    charge,
  });
  it("flags a bond change no arrow explains", () => {
    const { script } = parseScript("species: x\nspecies: y");
    const p = checkMechanism(script, [g([[1, 2, 1]]), g([[1, 2, 1], [2, 3, 1]])]);
    expect(p.some((x) => /2–3 forms/.test(x.message))).toBe(true);
  });
  it("accepts an explained step and flags an arrow that does nothing", () => {
    const { script } = parseScript("species: x\narrow: 3 -> 2\narrow: 1-2 -> 1\nspecies: y");
    expect(checkMechanism(script, [g([[1, 2, 1]]), g([[2, 3, 1]])])).toEqual([]);
    const p = checkMechanism(script, [g([[1, 2, 1]]), g([[1, 2, 1], [2, 3, 1]])]);
    expect(p.some((x) => /arrow 1–2/.test(x.message))).toBe(true);
  });
  it("wants in/out lines when atoms or charge change", () => {
    const { script } = parseScript("species: x\nspecies: y");
    const p = checkMechanism(script, [g([], 0, [1, 2, 3]), g([], 1, [1, 2])]);
    expect(p.map((x) => x.message).join()).toMatch(/atom 3 disappears.*charge/);
  });
});

describe("drawing a script", () => {
  it("draws the example with its arrows on the right atoms and no complaints", async () => {
    const doc = emptyDoc();
    const r = await drawMechanism(doc, EXAMPLE);
    expect(r.problems).toEqual([]);
    expect(doc.curves).toHaveLength(16);
    expect(doc.arcs).toHaveLength(4);
    // reagent in and by-product out are branches of the arcs; two dashed stage dividers
    expect(doc.arcs.map((a) => a.side)).toEqual([undefined, "both", undefined, "both"]);
    expect(doc.arrows.filter((a) => a.kind === "reaction")).toHaveLength(0);
    expect(doc.arrows.filter((a) => a.kind === "line" && a.dash)).toHaveLength(2);
    expect(doc.texts.map((t) => t.text)).toEqual(expect.arrayContaining(["Acylation", "Deacylation", "H_{2}O"]));
    const idx = new Index(doc);
    // lp 9 -> 8: from an N to an H
    const c0 = doc.curves[0];
    expect(c0.from.kind === "atom" && idx.atom.get(c0.from.id)!.el).toBe("N");
    expect(c0.to.kind === "atom" && idx.atom.get(c0.to.id)!.el).toBe("H");
    // 2=3 -> 3 sits on the C=O bond
    const c3 = doc.curves[3];
    expect(c3.from.kind).toBe("bond");
    const b = c3.from.kind === "bond" ? idx.bond.get(c3.from.id)! : null;
    expect(b?.order).toBe(2);
    // residue names on the stubs
    expect(doc.atoms.filter((a) => a.stub && a.label).map((a) => a.label).sort()).toEqual(["Asp102", "Asp102", "Asp102", "Asp102", "His57", "His57", "His57", "His57", "Ser195", "Ser195", "Ser195", "Ser195"]);
    // the triad's hydrogen bonds are drawn as dotted bonds: Ser–His and His–Asp in the first species, His–Asp after
    expect(doc.bonds.filter((b) => b.style === "hbond")).toHaveLength(6);
    // "lp 3 -> 2-3" lands on the C–O bond
    const c4 = doc.curves[4];
    expect(c4.to.kind).toBe("bond");
    expect(doc.texts.map((t) => t.text)).toContain("tetrahedral intermediate");
  });
  it("keeps numbered atoms in the same place from step to step", async () => {
    const doc = emptyDoc();
    await drawMechanism(doc, "species: [CH3:1][C:2](=[O:3])[O:4][CH3:5].[OH-:6]\narrow: 6 -> 2\narrow: 2=3 -> 3\nspecies: [CH3:1][C:2]([O-:3])([O:4][CH3:5])[OH:6]");
    const idx = new Index(doc);
    const frags = idx.fragments().sort((a, b) => Math.min(...a.map((i) => idx.atom.get(i)!.x)) - Math.min(...b.map((i) => idx.atom.get(i)!.x)));
    // the C=O / C–O- direction is the same in both drawings
    // C2 is the carbon with the most neighbours; compare its bonds to C1 and O4 in both drawings
    const dir = (f: number[]) => {
      const atoms = f.map((i) => idx.atom.get(i)!);
      const c2 = atoms.reduce((m, a) => (a.el === "C" && idx.neighbors(a.id).length > idx.neighbors(m.id).length ? a : m));
      const c1 = idx.neighbors(c2.id).find((n) => n.el === "C")!;
      const o4 = idx.neighbors(c2.id).find((n) => n.el === "O" && idx.neighbors(n.id).length === 2)!;
      return [Math.atan2(c1.y - c2.y, c1.x - c2.x), Math.atan2(o4.y - c2.y, o4.x - c2.x)];
    };
    const big = frags.filter((f) => f.length > 3);
    const [d0, d1] = [dir(big[0]), dir(big[1])];
    expect(Math.cos(d0[0] - d1[0])).toBeGreaterThan(0.7);
    expect(Math.cos(d0[1] - d1[1])).toBeGreaterThan(0.7);
  });
  it("puts residue names on backbone stubs where they can be clicked", async () => {
    const doc = emptyDoc();
    await drawMechanism(doc, "species: [*:20]C[OH:7]\nlabel 20: Ser195");
    const idx = new Index(doc);
    const stub = doc.atoms.find((a) => a.stub)!;
    expect(stub.label).toBe("Ser195");
    const b = stubLabelBounds(doc, idx, stub)!;
    const L = doc.style.bondLength;
    // the name sits beyond the stub, clear of the atom it belongs to
    const cx = (b.x0 + b.x1) / 2 / L, cy = (b.y0 + b.y1) / 2 / L;
    expect(Math.hypot(cx - stub.x, cy - stub.y)).toBeGreaterThan(0.4);
    expect(b.x1 - b.x0).toBeGreaterThan(0);
  });

  it("draws a long fatty acyl chain as one label and keeps fragments apart", async () => {
    const doc = emptyDoc();
    const r = await drawMechanism(doc, "species: CCCCCCCCCCCCCCC[C:2](=[O:3])[O:4]C.[*:20]C[O:7][H:8].[*:30]c1c[nH]c[n:9]1\narrow: lp 9 -> 8\narrow: 7-8 -> 7\narrow: lp 7 -> 2\narrow: 2=3 -> 3");
    expect(r.problems.filter((p) => p.level === "error")).toEqual([]);
    expect(doc.atoms.filter((a) => a.label === "C15H31")).toHaveLength(1);
    expect(doc.atoms.filter((a) => a.el === "C" && !a.label).length).toBeLessThan(10);
    const idx = new Index(doc);
    const frags = idx.fragments();
    expect(frags).toHaveLength(3);
    for (let i = 0; i < frags.length; i++) for (let j = i + 1; j < frags.length; j++) {
      for (const p of frags[i]) for (const q of frags[j]) {
        const a = idx.atom.get(p)!, b = idx.atom.get(q)!;
        expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(1.3);
      }
    }
  });
  it("puts the H-bonded triad side by side and points a lone pair at its new π bond", async () => {
    const doc = emptyDoc();
    await drawMechanism(doc, "species: [CH3:1][C:2](=[O:3])[O:4]C.[*:20]C[O:7][H:8].[*:30]c1c[nH:31]c[n:9]1.[*:40]C[C:42](=[O:43])[O-:44]\nhbond: 8 9\nhbond: 31 44\narrow: lp 9 -> 8\narrow: 7-8 -> 7\narrow: lp 7 -> 2\narrow: 2=3 -> 3\nspecies: [CH3:1][C:2]([O-:3])([O:4]C)[O:7]C[*:20].[*:30]c1c[nH:31]c[n+:9]1[H:8].[*:40]C[C:42](=[O:43])[O-:44]\narrow: lp 3 -> 2");
    const idx = new Index(doc);
    const hb = doc.bonds.filter((b) => b.style === "hbond").map((b) => Math.hypot(idx.atom.get(b.a)!.x - idx.atom.get(b.b)!.x, idx.atom.get(b.a)!.y - idx.atom.get(b.b)!.y));
    expect(hb).toHaveLength(2);
    for (const d of hb) expect(d).toBeLessThan(2.6);
    // explicit H on a full-length bond
    for (const h of doc.atoms.filter((a) => a.el === "H")) {
      const n = idx.neighbors(h.id)[0];
      expect(Math.hypot(h.x - n.x, h.y - n.y)).toBeCloseTo(1.15, 1);
    }
    const last = doc.curves[doc.curves.length - 1];
    expect(last.to.kind).toBe("bond");
  });
  it("wraps long step text and warns about it", () => {
    expect(wrapText("Collapse of the tetrahedral intermediate; histidine protonates the leaving group", 22).every((l) => l.length <= 22)).toBe(true);
    const { problems } = parseScript("species: CCO\nstep: Collapse of the tetrahedral intermediate and histidine protonates it\ntag 1: Carbonyl carbon");
    expect(problems.map((p) => p.line)).toEqual([2, 3]);
  });
  it("lays out a catalytic cycle", async () => {
    const doc = emptyDoc();
    const r = await drawMechanism(doc, "layout: cycle\ntitle: test\nspecies: [CH3:1][OH:2]\nin: H2O\nspecies: [CH3:1][O-:2]\nspecies: [CH2:1]=[O:2]");
    expect(doc.arcs.map((a) => a.side)).toEqual(["in", undefined, undefined]);
    expect(doc.arrows).toHaveLength(0);
    expect(r.problems.some((p) => p.level === "error")).toBe(false);
  });
  it("reports SMILES it cannot read", async () => {
    const r = await drawMechanism(emptyDoc(), "species: C(((");
    expect(r.problems.some((p) => p.level === "error" && p.line === 1)).toBe(true);
  });
});
