import { describe, expect, it } from "vitest";
import { addAtom, addBond, emptyDoc, Index, medianBondLength, newId } from "../src/model/doc";
import type { Doc } from "../src/model/types";
import { arcBranches } from "../src/render/branches";
import { toSVG } from "../src/render/svg";
import { writeCDXML } from "../src/io/cdxml-write";
import { hits } from "../src/mechanism/cycle";
import { closeSlot, contentsOf, emptyCycle, fitScale, isEmpty, openSlot, slotBox, slotBoxes } from "../src/mechanism/slots";

const cycle = (n: number, opts = {}): Doc => { const d = emptyDoc(); for (const a of emptyCycle(n, opts)) d.arcs.push({ ...a, id: newId(d) }); return d; };
const chain = (n: number): Doc => {
  const d = emptyDoc();
  for (let i = 0; i < n; i++) addAtom(d, i * 0.866, i % 2 ? 0.5 : 0);
  for (let i = 1; i < n; i++) addBond(d, d.atoms[i - 1].id, d.atoms[i].id);
  return d;
};

describe("spaces of a catalytic cycle", () => {
  it("leaves every arc clear and no two spaces touching", () => {
    for (const d of [cycle(2), cycle(3), cycle(6), cycle(8), cycle(4, { r: 7 }), cycle(5, { gapDeg: 30 })]) {
      const boxes = slotBoxes(d);
      expect(boxes).toHaveLength(d.arcs.length);
      boxes.forEach((b, i) => boxes.forEach((c, j) => { if (j > i) expect(hits(b, c)).toBe(false); }));
      for (const a of d.arcs) for (let u = 0; u <= 1; u += 0.05) {
        const t = a.a0 + (a.a1 - a.a0) * u, x = a.x + a.r * Math.cos(t), y = a.y + a.r * Math.sin(t);
        expect(boxes.some((b) => hits(b, { x0: x, y0: y, x1: x, y1: y }))).toBe(false);
      }
    }
  });
  it("shrinks a large drawing into its space and gives it back at full size", () => {
    const d = cycle(4), id = d.arcs[1].id, big = chain(24);
    const k = fitScale(d, id, big);
    expect(k).toBeLessThan(0.7);
    const out = closeSlot(d, id, big), box = slotBox(out.arcs[1])!;
    expect(medianBondLength(out)).toBeCloseTo(k, 2);
    expect(out.bonds[0].s).toBeCloseTo(k, 2);
    for (const a of out.atoms) expect(a.x > box.x0 && a.x < box.x1 && a.y > box.y0 && a.y < box.y1).toBe(true);
    const again = openSlot(out, id);
    expect(medianBondLength(again)).toBeCloseTo(1, 3);
    expect(again.bonds[0].s).toBeUndefined();
    // putting it back replaces the old copy
    expect(closeSlot(out, id, again).atoms).toHaveLength(24);
  });
  it("enlarges the cycle instead, moving the other species along", () => {
    let d = cycle(4);
    d = closeSlot(d, d.arcs[2].id, chain(4));
    const out = closeSlot(d, d.arcs[1].id, chain(24), true), idx = new Index(out);
    expect(medianBondLength(out)).toBeCloseTo(1, 3);
    expect(out.arcs.every((a) => a.r > d.arcs[0].r)).toBe(true);
    expect(slotBoxes(out).map((b) => contentsOf(out, idx, b).atoms.size)).toEqual([0, 24, 4, 0]);
  });
  it("never exports the placeholders", () => {
    const d = cycle(3);
    expect(isEmpty(contentsOf(d, new Index(d), slotBoxes(d)[0]))).toBe(true);
    expect(toSVG(d)).not.toContain("Click to draw");
  });
});

describe("reagent in and by-product out on an arc", () => {
  it("puts them on opposite faces, and exports them to ChemDraw", () => {
    const d = cycle(3), a = Object.assign(d.arcs[0], { side: "both" as const });
    const radius = () => arcBranches(a).map((b) => Math.hypot(b.far.x - a.x, b.far.y - a.y) > a.r);
    expect(radius()).toEqual([true, false]);
    Object.assign(a, { sideFlip: true });
    expect(radius()).toEqual([false, true]);
    expect(writeCDXML(d).match(/<curve /g)).toHaveLength(5);
  });
});
