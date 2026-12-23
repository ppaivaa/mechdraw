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
