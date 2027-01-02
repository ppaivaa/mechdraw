import { localiseRings } from "../src/chem/rdkit";
import { describe, expect, it } from "vitest";
import { Index, addAtom, addBond, emptyDoc } from "../src/model/doc";
import { validate } from "../src/model/valence";

describe("electron checks", () => {
  it("flags too many electrons on N and a lone pair on a CH2", () => {
    const d = emptyDoc();
    const n = addAtom(d, 0, 0, "N", { lonePairs: 2 });
    const c = addAtom(d, 1, 0, "C", { lonePairs: 1 });
    const c2 = addAtom(d, 2, 0, "C");
    addBond(d, n.id, c.id, 1);
    addBond(d, c.id, c2.id, 1);
    const ph = addAtom(d, -1, 0, "C");
    addBond(d, n.id, ph.id, 1);
    const p = validate(new Index(d));
    expect(p.get(n.id)).toMatch(/electrons/);
    expect(p.get(c.id)).toMatch(/octet/);
  });
  it("accepts an amide N with one lone pair and a carbonyl O with two", () => {
    const d = emptyDoc();
    const n = addAtom(d, 0, 0, "N", { lonePairs: 1 });
    const c = addAtom(d, 1, 0, "C");
    const o = addAtom(d, 1.5, 0.8, "O", { lonePairs: 2 });
    addBond(d, n.id, c.id, 1);
    addBond(d, c.id, o.id, 2);
    expect(validate(new Index(d)).size).toBe(0);
  });
  it("flags a curved arrow from a saturated carbon and a reversed δ", () => {
    const d = emptyDoc();
    const c = addAtom(d, 0, 0, "C");
    const o = addAtom(d, 1, 0, "O");
    addBond(d, c.id, o.id, 2);
    d.curves.push({ id: d.nextId++, from: { kind: "atom", id: c.id }, to: { kind: "atom", id: o.id }, cx: 0, cy: -0.5, head: "full" });
    d.arrows.push({ id: d.nextId++, x1: 1.3, y1: -0.5, x2: 1.7, y2: -0.2, kind: "shape", shape: "sym-dplus" });
    const p = validate(new Index(d));
    expect(p.get(c.id)).toMatch(/no lone pair/);
    expect(p.get(o.id)).toMatch(/reversed/);
  });
});

describe("linear atoms in small rings", () => {
  const ring = (orders: (1 | 1.5 | 2 | 3)[], el: Record<number, string> = {}) => {
    const d = emptyDoc(), n = orders.length;
    const ids = orders.map((_, i) => addAtom(d, Math.cos((i * 2 * Math.PI) / n) * 2, Math.sin((i * 2 * Math.PI) / n) * 2, el[i] ?? "C").id);
    orders.forEach((o, i) => addBond(d, ids[i], ids[(i + 1) % n], o));
    return { d, ids, p: validate(new Index(d)) };
  };
  it("flags double bonds in a row, as in a benzene with one moved by hand", () => {
    const { ids, p } = ring([2, 2, 2, 1, 2, 1]);
    expect([...p.keys()]).toEqual([ids[1], ids[2]]);
    expect(p.get(ids[1])).toMatch(/two double bonds in a row/);
    expect(ring([2, 2, 1, 1, 1]).p.size).toBe(1);
  });
  it("accepts benzene, hybrid rings, pyridine, dienes, quinones, arynes and large rings", () => {
    for (const o of [[2, 1, 2, 1, 2, 1], [1.5, 1.5, 1.5, 1.5, 1.5, 1.5], [2, 1, 2, 1, 1], [3, 1, 2, 1, 2, 1], [3, 1.5, 1.5, 1.5, 1.5, 1.5], [3, 1, 1, 1, 1, 1, 1, 1], [2, 2, 1, 1, 1, 1, 1, 1, 1]] as (1 | 1.5 | 2 | 3)[][]) expect([o, ring(o).p.size]).toEqual([o, 0]);
    expect(ring([2, 1, 2, 1, 2, 1], { 0: "N" }).p.size).toBe(0);
    const { d, ids } = ring([1, 2, 1, 1, 2, 1]);
    for (const k of [0, 3]) { const o = addAtom(d, d.atoms[k].x * 1.5, d.atoms[k].y * 1.5, "O"); addBond(d, ids[k], o.id, 2); }
    expect(validate(new Index(d)).size).toBe(0);
    // an allene or CO2 outside a ring is fine
    const a = emptyDoc(), c = addAtom(a, 0, 0), x = addAtom(a, -1, 0, "O"), y = addAtom(a, 1, 0, "O");
    addBond(a, c.id, x.id, 2); addBond(a, c.id, y.id, 2);
    expect(validate(new Index(a)).size).toBe(0);
  });
  it("gives a resonance ring its three double bonds back", () => {
    const { d, ids } = ring([1.5, 1.5, 1.5, 1.5, 1.5, 1.5]);
    localiseRings(d, [ids]);
    expect(d.bonds.map((b) => b.order).join()).toMatch(/^(1,2,1,2,1,2|2,1,2,1,2,1)$/);
    expect(validate(new Index(d)).size).toBe(0);
  });
  it("flags a triple bond in a small ring that is no aryne", () => {
    expect(ring([3, 1, 1, 1, 1, 1]).p.size).toBe(2);
    expect(ring([3, 1, 1, 1, 1]).p.size).toBe(2);
  });
});
