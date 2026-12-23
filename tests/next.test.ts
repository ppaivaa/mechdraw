import { describe, expect, it } from "vitest";
import { emptyDoc, Index } from "../src/model/doc";
import type { Doc } from "../src/model/types";
import { drawMechanism } from "../src/mechanism/draw";
import { hits, layoutCycle } from "../src/mechanism/cycle";
import { chargedLabel, nextStep } from "../src/mechanism/next";
import { checkSteps, clusterSpecies, parseFormula } from "../src/mechanism/steps";
import { EXAMPLE_SCRIPT } from "../src/mechanism/script";
import { smilesOf } from "../src/chem/rdkit";
import { arcPoint } from "../src/render/curves";

const draw = async (script: string): Promise<Doc> => { const d = emptyDoc(); await drawMechanism(d, script); return d; };
const all = (d: Doc) => new Set(d.atoms.map((a) => a.id));
const product = async (script: string) => { const d = await draw(script); const r = await nextStep(d, all(d)); return { ...r, smiles: await smilesOf(r.doc) }; };

describe("next step from the curved arrows", () => {
  it("adds hydroxide to an ester", async () => {
    const r = await product("species: [CH3:1][C:2](=[O:3])[O:4][CH3:5].[OH-:6]\narrow: 6 -> 2\narrow: 2=3 -> 3");
    expect(r.problems).toEqual([]);
    expect(r.smiles).toBe("COC(C)([O-])O");
    // bonds come out at a normal length and four neighbours are spread around the carbon
    const idx = new Index(r.doc);
    for (const b of r.doc.bonds) { const p = idx.atom.get(b.a)!, q = idx.atom.get(b.b)!; expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeCloseTo(1, 0); }
    const c = r.doc.atoms.find((a) => idx.neighbors(a.id).length === 4)!;
    const t = idx.neighbors(c.id).map((n) => Math.atan2(n.y - c.y, n.x - c.x)).sort((x, y) => x - y);
    expect(Math.min(...t.map((x, i) => (i < 3 ? t[i + 1] : t[0] + 2 * Math.PI) - x))).toBeGreaterThan(1.1);
  });
  it("handles eliminations, additions and cycloadditions", async () => {
    expect((await product("species: [OH-:1].[H:2][CH2:3][CH2:4][Br:5]\narrow: 1 -> 2\narrow: 2-3 -> 3-4\narrow: 4-5 -> 5")).smiles).toBe("C=C.[Br-].[H]O");
    // the proton goes to the end that leaves the secondary cation
    expect((await product("species: C[CH:1]=[CH2:2].[H:3][Br:4]\narrow: 1=2 -> 3\narrow: 3-4 -> 4")).smiles).toBe("[Br-].[H]C[CH+]C");
    expect((await product("species: [CH2:1]=[CH:2][CH:3]=[CH2:4].[CH2:5]=[CH2:6]\narrow: 1=2 -> 2-3\narrow: 3=4 -> 4-5\narrow: 5=6 -> 6-1")).smiles).toBe("C1=CCCCC1");
  });
  it("splits a bond with two fishhooks, and reports a lone one", async () => {
    const r = await product("species: [CH3:1][Cl:2]\narrow: 1-2 -> 1 half\narrow: 1-2 -> 2 half");
    expect(r.problems).toEqual([]);
    expect(r.doc.atoms.map((a) => a.radical)).toEqual([1, 1]);
    expect((await product("species: [CH3:1][Cl:2]\narrow: 1-2 -> 1 half")).problems[0]).toMatch(/come in pairs/);
  });
  it("says what is wrong with arrows that can't be followed", async () => {
    const r = await product("species: [CH3:1][C:2](=[O:3])OC.[OH-:4]\narrow: 4 -> 2");
    expect(r.problems.join()).toMatch(/five bonds/);
  });
  it("puts the charge on the right atom of a leaving abbreviation", async () => {
    const d = await draw("species: [CH3:1][C:2]([O-:3])([CH3:4])[O:5][CH3:6]\narrow: 3 -> 2-3\narrow: 2-5 -> 5");
    const o = d.atoms.find((a) => a.el === "O" && !a.charge)!, idx = new Index(d);
    const me = idx.neighbors(o.id).find((n) => idx.neighbors(n.id).length === 1)!;
    d.atoms = d.atoms.filter((a) => a !== me);
    d.bonds = d.bonds.filter((b) => b.a !== me.id && b.b !== me.id);
    Object.assign(o, { el: "C", label: "OMe" });
    expect(await smilesOf((await nextStep(d, all(d))).doc)).toBe("CC(C)=O.C[O-]");
  });
  it("changes the charge written in a label", () => {
    expect(chargedLabel("Nu^-", 1)).toBe("Nu");
    expect(chargedLabel("B:", 1)).toBe("B^{+}");
    expect(chargedLabel("X^{2-}", 1)).toBe("X^{−}");
  });
});

describe("check from step to step", () => {
  it("accepts the worked example as a cycle and as a scheme", async () => {
    expect(await checkSteps(await draw(EXAMPLE_SCRIPT))).toEqual({ steps: 4, issues: [] });
    expect(await checkSteps(await draw(EXAMPLE_SCRIPT.replace("layout: cycle", "layout: linear")))).toEqual({ steps: 3, issues: [] });
  });
  it("names what disappears, appears or carries charge", async () => {
    const one = async (from: string, to: string) => { const r = await checkSteps(await draw(EXAMPLE_SCRIPT.replace(from, to))); expect(r.issues).toHaveLength(1); return r.issues[0]; };
    const gone = await one("out: EtOH\n", "");
    expect(gone.step).toBe("Step 2 (tetrahedral intermediate → acyl-enzyme)");
    expect(gone.message).toMatch(/^ethanol \(C2H6O\) disappears/);
    expect((await one("in: H2O", "in: buffer X")).message).toMatch(/water .* appears.*“buffer X”/);
  });
  it("notices curved arrows that lead somewhere else", async () => {
    const d = await draw(EXAMPLE_SCRIPT);
    // the tetrahedral intermediate loses its serine instead of ethoxide: same atoms, other structure
    const r = await checkSteps(await draw(`species: [CH3:1][C:2]([O-:3])([O:4][CH2:5][CH3:6])[O:7][CH3:8]\narrow: 3 -> 2-3\narrow: 2-7 -> 7\nspecies: [CH3:1][C:2](=[O:3])[O:7][CH3:8].[O-:4][CH2:5][CH3:6]`));
    expect(r.issues.map((i) => i.message).join()).toMatch(/different structure/);
    expect(clusterSpecies(d)).toHaveLength(4);
  });
  it("reads formulas", () => {
    const f = (s: string) => { const c = parseFormula(s); return c && [Object.fromEntries(c.atoms), c.charge]; };
    expect(f("NH4+")).toEqual([{ N: 1, H: 4 }, 1]);
    expect(f("HPO4^{2-}")).toEqual([{ H: 1, P: 1, O: 4 }, -2]);
    expect(f("Ca(OH)2")).toEqual([{ Ca: 1, O: 2, H: 2 }, 0]);
    expect(f("EtOH")).toEqual([{ C: 2, H: 6, O: 1 }, 0]);
    expect(f("heat")).toBeNull();
  });
});

describe("cycle layout", () => {
  it("keeps arcs long and clear of species of very different sizes", () => {
    for (const n of [2, 3, 5, 8]) {
      const sizes = Array.from({ length: n }, (_, i) => ({ w: i % 2 ? 3 : 15, h: i % 3 ? 4 : 9 }));
      const l = layoutCycle(sizes);
      l.arcs.forEach((a) => {
        expect((a.a1 - a.a0) * l.r).toBeGreaterThanOrEqual(4);
        for (let k = 0; k <= 20; k++) { const p = arcPoint({ id: 0, x: 0, y: 0, r: l.r, ...a }, a.a0 + ((a.a1 - a.a0) * k) / 20); expect(l.boxes.some((b) => hits(b, { x0: p.x, y0: p.y, x1: p.x, y1: p.y }))).toBe(false); }
      });
      l.boxes.forEach((b, i) => l.boxes.forEach((c, j) => { if (j > i) expect(hits(b, c, 0.9)).toBe(false); }));
    }
  });
});
