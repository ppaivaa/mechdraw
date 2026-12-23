// @vitest-environment node
import { describe, expect, it } from "vitest";
import { emptyDoc, addAtom, addBond, Index } from "../src/model/doc";
import { curveGeom, curveDistance, cycleArcs, arcDistance, defaultBend } from "../src/render/curves";
import { renderDoc } from "../src/render/svg";
import { insertResidue, RESIDUES } from "../src/chem/residues";
import { validate } from "../src/model/valence";
import { smilesOf } from "../src/chem/rdkit";

describe("curved arrows", () => {
  const doc = emptyDoc();
  const a = addAtom(doc, 0, 0, "O", { charge: -1 });
  const c = addAtom(doc, 3, 0, "C");
  const o = addAtom(doc, 4, -1, "O");
  const b = addBond(doc, c.id, o.id, 2);
  doc.curves.push({ id: 99, from: { kind: "atom", id: a.id }, to: { kind: "atom", id: c.id }, ...defaultBend(a, c), head: "full" });
  doc.curves.push({ id: 98, from: { kind: "bond", id: b.id }, to: { kind: "atom", id: o.id }, ...defaultBend({ x: 3.5, y: -0.5 }, o), head: "half" });
  const idx = new Index(doc);
  it("follows the atoms it is attached to", () => {
    const g1 = curveGeom(idx, doc.curves[0])!;
    c.x = 5;
    const g2 = curveGeom(new Index(doc), doc.curves[0])!;
    expect(g2.p3.x).toBeGreaterThan(g1.p3.x + 1.5);
    c.x = 3;
  });
  it("starts off the atom label and bends", () => {
    const g = curveGeom(idx, doc.curves[0])!;
    expect(Math.hypot(g.p0.x - a.x, g.p0.y - a.y)).toBeGreaterThan(0.3);
    expect(curveDistance(g, { x: 1.5, y: 0 })).toBeGreaterThan(0.5);
  });
  it("renders full and half heads", () => {
    const svg = renderDoc(doc).body;
    expect(svg).toContain('class="curves"');
    expect((svg.match(/<path d="M[^"]* C/g) ?? []).length).toBe(2);
  });
});

describe("cycle", () => {
  it("leaves gaps at each station", () => {
    const arcs = cycleArcs(0, 0, 5, 4, 40).map((a, i) => ({ ...a, id: i }));
    expect(arcs).toHaveLength(4);
    // top station (angle -90°) is in a gap
    expect(arcDistance(arcs[0], { x: 0, y: -5 })).toBeGreaterThan(0.5);
    // halfway between stations is on an arc
    expect(arcDistance(arcs[0], { x: 5 * Math.cos(-Math.PI / 4), y: 5 * Math.sin(-Math.PI / 4) })).toBeLessThan(1e-6);
  });
});

describe("residues", () => {
  it("inserts a side chain on a backbone stub", async () => {
    const doc = emptyDoc();
    const ser = RESIDUES.find((r) => r.name === "Ser")!;
    await insertResidue(doc, ser, { x: 0, y: 0 }, -Math.PI / 2);
    const stub = doc.atoms.find((a) => a.stub)!;
    expect(stub.label).toBe("Ser");
    expect(doc.atoms.filter((a) => !a.stub).map((a) => a.el).sort()).toEqual(["C", "O"]);
    // side chain points up
    expect(Math.min(...doc.atoms.map((a) => a.y))).toBeLessThan(-1.2);
    expect(validate(new Index(doc)).size).toBe(0);
    expect(renderDoc(doc).body).toContain(">Ser<");
    expect(await smilesOf(doc)).toBe("*CO");
  });
  it("draws histidine as a real imidazole", async () => {
    const doc = emptyDoc();
    await insertResidue(doc, RESIDUES.find((r) => r.name.startsWith("His (protonated)"))!, { x: 0, y: 0 });
    expect(doc.atoms.filter((a) => a.el === "N")).toHaveLength(2);
    expect(doc.atoms.some((a) => a.charge === 1)).toBe(true);
    expect(validate(new Index(doc)).size).toBe(0);
  });
});
