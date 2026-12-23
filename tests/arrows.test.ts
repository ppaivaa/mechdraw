import { describe, expect, it } from "vitest";
import { addAtom, addBond, emptyDoc, Index } from "../src/model/doc";
import type { Anchor, Arc, Doc } from "../src/model/types";
import { arcPoint, curveGeom, cycleArcs, defaultBend, repairArc, reverseArc } from "../src/render/curves";
import { arcBranches } from "../src/render/branches";
import { labelBoxes, renderDoc } from "../src/render/svg";
import { emptyCycle, slotBox } from "../src/mechanism/slots";
import { writeCDXML } from "../src/io/cdxml-write";
import { readCDXML } from "../src/io/cdxml";

/** CH3–X with an arrow from X to a carbon at (tx, ty). */
function drawing(el: string, tx: number, ty: number, from: Partial<Extract<Anchor, { kind: "atom" }>> = {}, bonded = -1): Doc {
  const d = emptyDoc();
  const c = addAtom(d, bonded, 0, "C"), x = addAtom(d, 0, 0, el), t = addAtom(d, tx, ty, "C"), u = addAtom(d, tx + 1, ty, "C");
  addBond(d, c.id, x.id, 1); addBond(d, t.id, u.id, 1);
  d.curves.push({ id: 99, from: { kind: "atom", id: x.id, ...from }, to: { kind: "atom", id: t.id }, ...defaultBend(x, t), head: "full" });
  return d;
}
const start = (d: Doc) => {
  const idx = new Index(d), boxes = labelBoxes(d, idx), k = d.curves[0];
  return { p: curveGeom(idx, k, (id) => boxes.get(id))!.p0, box: boxes.get((k.from as { id: number }).id)! };
};
const off = (p: { x: number; y: number }, r: { x0: number; y0: number; x1: number; y1: number }) => Math.hypot(Math.max(r.x0 - p.x, p.x - r.x1, 0), Math.max(r.y0 - p.y, p.y - r.y1, 0));

describe("curved arrows from a label with an H", () => {
  it("start right at the H of OH and SH when they go to its side", () => {
    for (const el of ["O", "S"]) {
      const { p, box } = start(drawing(el, 3, 1.5));
      expect(off(p, box.h!)).toBeLessThan(0.1);
      expect(off(p, box.h!)).toBeGreaterThan(0.02);
    }
  });
  it("find the H of HO on the left too", () => {
    const { p, box } = start(drawing("O", -3, 1.5, {}, 1));
    expect(box.h!.x1).toBeLessThan(box.atom!.x0 + 0.01);
    expect(off(p, box.h!)).toBeLessThan(0.1);
  });
  it("start at the atom away from the H, for a lone pair, and for NH2", () => {
    for (const d of [drawing("O", -3, -1.5), drawing("O", 3, 1.5, { h: false }), drawing("N", 3, 1.5)]) {
      const { p, box } = start(d);
      expect(off(p, box.atom!)).toBeLessThan(0.12);
      expect(off(p, box.h!)).toBeGreaterThan(0.05);
    }
  });
  it("keep their place through ChemDraw files", () => {
    const back = readCDXML(writeCDXML(drawing("O", 3, 1.5)), emptyDoc().style);
    expect(back.curves[0].from).toMatchObject({ kind: "atom", h: true });
  });
});

describe("reversing a cycle arrow", () => {
  const cycle = () => emptyCycle(4).map((a, i): Arc => ({ ...a, id: i + 1 }));
  it("keeps the arc and its space, and moves the head to the other end", () => {
    const d = emptyDoc();
    d.arcs = cycle();
    const before = { ...d.arcs[0] }, space = slotBox(d.arcs[0]), svg = renderDoc(d).body;
    reverseArc(d.arcs[0]);
    expect(d.arcs[0]).toMatchObject({ a0: before.a0, a1: before.a1 });
    expect(slotBox(d.arcs[0])).toEqual(space);
    const L = d.style.bondLength, tip = (t: number) => { const p = arcPoint(before, t); return `<path d="M${(p.x * L).toFixed(2)} ${(p.y * L).toFixed(2)} L`; };
    expect(svg).toContain(tip(before.a1));
    expect(renderDoc(d).body).toContain(tip(before.a0));
    expect(renderDoc(d).body).not.toContain(tip(before.a1));
    reverseArc(d.arcs[0]);
    expect(renderDoc(d).body).toBe(svg);
  });
  it("turns the in and out branches with it", () => {
    const a: Arc = { ...cycle()[0], side: "in" };
    const mid = arcPoint(a, (a.a0 + a.a1) / 2), end = arcPoint(a, a.a1);
    reverseArc(a);
    const far = arcBranches(a)[0].far;
    // in comes from behind: now from the a1 end
    expect(Math.hypot(far.x - end.x, far.y - end.y)).toBeLessThan(Math.hypot(mid.x - end.x, mid.y - end.y) + 1);
  });
  it("repairs arcs saved after the old reverse", () => {
    const [a] = cycle(), good = structuredClone(a);
    a.slot!.back += a.a1 - a.a0;
    [a.a0, a.a1] = [a.a1, a.a0];
    repairArc(a);
    expect(a.a0).toBe(good.a0);
    expect(a.a1).toBe(good.a1);
    expect(a.slot!.back).toBeCloseTo(good.slot!.back);
    expect(a.rev).toBe(true);
    const again = structuredClone(a);
    repairArc(a);
    expect(a).toEqual(again);
  });
  it("survives ChemDraw files", () => {
    const d = emptyDoc();
    d.arcs = cycleArcs(20, 20, 6, 3, 20).map((a, i) => ({ ...a, id: i + 1 }));
    reverseArc(d.arcs[1]);
    const back = readCDXML(writeCDXML(d), d.style).arcs;
    expect(back.map((a) => !!a.rev)).toEqual([false, true, false]);
    back.forEach((a) => { expect(a.head).toBe(true); expect(a.a1 - a.a0).toBeCloseTo(d.arcs[0].a1 - d.arcs[0].a0, 1); });
  });
});
