import { describe, expect, it } from "vitest";
import { Index, addAtom, addBond, clone, emptyDoc, newId } from "../src/model/doc";
import { mergeInto } from "../src/model/merge";
import type { Arc, Arrow, Doc, Profile } from "../src/model/types";
import { arcCaption } from "../src/render/arctext";
import { drawProfile, parseProfile, profileSize, profileText } from "../src/render/profile";
import { atomsInside, inOutline, outlineDistance, outlineOf, pocketOutline, setOutline } from "../src/render/pocket";
import { anchorPoint, gapNear } from "../src/render/curves";
import { SHAPES } from "../src/render/shapes";
import { textBoxBounds, toSVG } from "../src/render/svg";
import { writeCDXML } from "../src/io/cdxml-write";
import { readCDXML } from "../src/io/cdxml";
import { checkSteps, arrowPairs } from "../src/mechanism/steps";
import { nextStep } from "../src/mechanism/next";
import { hits } from "../src/mechanism/cycle";
import { slotBoxes } from "../src/mechanism/slots";
import { twinCycles } from "../src/mechanism/twin";

const withArc = (x: Partial<Arc>): { d: Doc; a: Arc } => { const d = emptyDoc(); const a: Arc = { id: newId(d), x: 0, y: 0, r: 8, a0: -0.5, a1: 0.5, ...x }; d.arcs.push(a); return { d, a }; };
const atom = (d: Doc, x: number, y: number, el: string) => { addAtom(d, x, y, el); return d.atoms[d.atoms.length - 1]; };
const shape = (d: Doc, x: Partial<Arrow>): Arrow => { const a = { id: newId(d), x1: 0, y1: 0, x2: 4, y2: 3, kind: "shape", ...x } as Arrow; d.arrows.push(a); return a; };

describe("text and reversible steps on a cycle", () => {
  it("keeps a name clear of its arc, outside or inside, wherever the arc is", () => {
    for (let t = 0; t < 6.3; t += 0.35) for (const textAt of [undefined, "in"] as const) for (const eq of [undefined, "even"] as const) {
      const { d, a } = withArc({ a0: t - 0.5, a1: t + 0.5, text: "Nucleophilic attack", textAt, eq });
      const b = textBoxBounds(d, arcCaption(d, a)!), L = d.style.bondLength, R = a.r * L;
      for (let u = a.a0; u <= a.a1; u += 0.02) { const x = R * Math.cos(u), y = R * Math.sin(u); expect(x > b.x0 - 2 && x < b.x1 + 2 && y > b.y0 - 2 && y < b.y1 + 2).toBe(false); }
      const far = Math.hypot((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2);
      expect(textAt ? far < R : far > R).toBe(true);
    }
  });
  it("draws two opposite lines, and a tag on the line itself", () => {
    const { d, a } = withArc({ eq: "unequal", text: "SET", textAt: "on" });
    expect(toSVG(d).match(/ A\d/g)).toHaveLength(2);
    const b = textBoxBounds(d, arcCaption(d, a)!);
    expect((b.x0 + b.x1) / 2).toBeCloseTo(a.r * d.style.bondLength, 1);
    const x = writeCDXML(d);
    expect(x.match(/="HalfLeft"/g)).toHaveLength(2);
    expect(x).toContain("SET");
  });
  it("counts what a step's name brings in or takes out", async () => {
    const d = emptyDoc();
    const C = atom(d, -8, 0, "C"), O = atom(d, -7, 0, "O");
    addBond(d, C.id, O.id);
    atom(d, 8, 0, "C");
    d.arcs.push({ id: newId(d), x: 0, y: 0, r: 7.5, a0: Math.PI + 0.35, a1: 2 * Math.PI - 0.35 });
    expect((await checkSteps(d)).issues.length).toBe(1);
    d.arcs[0].text = "−H2O\n+H2";
    expect((await checkSteps(d)).issues).toEqual([]);
    expect(d.texts).toHaveLength(0);
  });
});

describe("energy profiles", () => {
  const src = "wild type\nES 0.0\nTS1‡ 16.2\nEP -6.3\n\nmutant\nES 0\n-\nEP −5,1";
  it("reads names, energies, named paths and gaps", () => {
    const { paths, problems } = parseProfile(src);
    expect(problems).toEqual([]);
    expect(paths.map((p) => p.name)).toEqual(["wild type", "mutant"]);
    expect(paths[0].states.map((s) => s && [s.name, s.g])).toEqual([["ES", 0], ["TS1‡", 16.2], ["EP", -6.3]]);
    expect(paths[1].states[1]).toBeNull();
    expect(paths[1].states[2]!.g).toBe(-5.1);
    expect(parseProfile(profileText({ paths })).paths).toEqual(paths);
    expect(parseProfile("TS1\nTS2").paths).toEqual([]);
    expect(parseProfile("ES 0\nTS1").problems.length + parseProfile("ES 0\nTS1").paths.length).toBeGreaterThan(0);
  });
  it("puts higher states higher and keeps the names apart", () => {
    for (const t of ["ES 0\nTS1‡ 16.2\nINT 4.8\nTS2‡ 12.1\nEP -6.3", "a\nES 0\nTS1‡ 16.2\nINT 4.8\nTS2‡ 12.1\nEP -6.3\n\nb\nES 0\nTS1‡ 19.5\nINT 6\nTS2‡ 12.9\nEP -5.1"]) {
      const profile: Profile = { paths: parseProfile(t).paths, axis: "ΔG (kcal/mol)" }, s = profileSize(profile), d = emptyDoc();
      const a = shape(d, { shape: "profile", profile, x2: s.w, y2: s.h }), p = drawProfile(d, a), L = d.style.bondLength;
      const boxes = p.texts.map((x) => textBoxBounds(d, x));
      boxes.forEach((b, i) => boxes.forEach((c, j) => { if (j > i) expect(b.x0 < c.x1 && b.x1 > c.x0 && b.y0 + 2 < c.y1 && b.y1 - 2 > c.y0).toBe(false); }));
      for (const b of boxes) { expect(b.y0).toBeGreaterThan(-2); expect(b.y1).toBeLessThan(s.h * L + 2); }
      const bars = p.lines.filter((l) => !l.dash && !l.head).slice(0, 5);
      expect(bars[1].pts[0].y).toBeLessThan(bars[0].pts[0].y);
      expect(bars[4].pts[0].y).toBeGreaterThan(bars[0].pts[0].y);
      expect(toSVG(d)).toContain("TS1");
      expect(writeCDXML(d)).toContain("TS1");
    }
  });
});

describe("curved arrow to a bond about to form", () => {
  const make = () => {
    const d = emptyDoc(), N = atom(d, 0, 0, "N"), C = atom(d, 3, 0, "C"), O = atom(d, 4, 0, "O");
    addBond(d, C.id, O.id, 2);
    return { d, N, C, O };
  };
  it("finds the middle between two atoms, not a bond or a far point", () => {
    const { d, N, C, O } = make(), idx = new Index(d);
    expect(gapNear(idx, { kind: "atom", id: N.id }, { x: 1.6, y: 0.1 })).toEqual({ kind: "gap", a: N.id, b: C.id });
    expect(gapNear(idx, { kind: "atom", id: N.id }, { x: 1.5, y: 2 })).toBeNull();
    expect(gapNear(idx, { kind: "atom", id: C.id }, { x: 3.5, y: 0 })).toEqual(null);
    C.x = 5;
    expect(anchorPoint(new Index(d), { kind: "gap", a: N.id, b: C.id })).toEqual({ x: 2.5, y: 0 });
    void O;
  });
  it("survives pasting and means the same to Draw next step", async () => {
    const { d, N, C, O } = make();
    d.curves.push({ id: newId(d), from: { kind: "atom", id: N.id }, to: { kind: "gap", a: N.id, b: C.id }, cx: 0, cy: -1, head: "full" });
    d.curves.push({ id: newId(d), from: { kind: "bond", id: d.bonds[0].id }, to: { kind: "atom", id: O.id }, cx: 0, cy: -1, head: "full" });
    const r = await nextStep(d, new Set([N.id, C.id, O.id]));
    expect(r.problems).toEqual([]);
    expect(r.formed).toBe(1);
    const two = clone(d);
    mergeInto(two, clone(d), 10, 0);
    const g = two.curves[2].to;
    expect(g.kind === "gap" && anchorPoint(new Index(two), g)).toEqual({ x: 11.5, y: 0 });
  });
  it("comes back from a ChemDraw file", async () => {
    const { d, N, C } = make();
    d.curves.push({ id: newId(d), from: { kind: "atom", id: N.id }, to: { kind: "gap", a: N.id, b: C.id }, cx: 0, cy: -1, head: "full" });
    const back = readCDXML(writeCDXML(d));
    expect(back.curves[0].to.kind).toBe("gap");
  });
});

describe("active-site pocket", () => {
  const sites = (...c: [number, number][]) => { const d = emptyDoc(); for (const [x, y] of c) { const p = Array.from({ length: 6 }, (_, i) => atom(d, x + Math.cos((i * Math.PI) / 3), y + Math.sin((i * Math.PI) / 3), "C")); p.forEach((a, i) => addBond(d, a.id, p[(i + 1) % 6].id)); } return d; };
  it("goes round everything in one piece, close or far apart, at a distance", () => {
    for (const d of [sites([0, 0]), sites([0, 0], [6, 1], [2, -6]), sites([0, 0], [25, 3])]) {
      const a = shape(d, { shape: "pocket" }), ids = d.atoms.map((x) => x.id);
      setOutline(a, pocketOutline(new Index(d), ids));
      for (const p of d.atoms) { expect(inOutline(a, p)).toBe(true); expect(outlineDistance(a, p)).toBeGreaterThan(0.5); }
      expect(atomsInside(d, a)).toEqual(ids);
      // follows its box
      const was = outlineOf(a)[3];
      a.x1 += 5; a.x2 += 5;
      expect(outlineOf(a)[3].x).toBeCloseTo(was.x + 5);
      expect(toSVG(d)).toContain('fill="#F1F5FA"');
      expect(writeCDXML(d)).toContain('Closed="yes"');
    }
  });
});

describe("forked arrows, symbols and linked cycles", () => {
  it("reads a forked arrow as two steps from one species", async () => {
    const d = emptyDoc();
    atom(d, -1, 0, "C"); atom(d, 7, -3, "C"); atom(d, 7, 3, "O");
    d.arrows.push({ id: newId(d), x1: 0, y1: 0, x2: 6, y2: 0, kind: "fork", bend: 0.5, above: "path a" });
    const r = await checkSteps(d);
    expect(r.steps).toBe(2);
    expect(r.issues).toHaveLength(1);
    expect(arrowPairs(d)).toEqual([]);
    expect(writeCDXML(d).match(/ArrowheadHead="Full"/g)).toHaveLength(2);
  });
  it("draws every symbol and writes the new ones for ChemDraw", () => {
    for (const s of SHAPES.filter((x) => ["sym-e", "sym-bolt", "sym-hv", "sym-chelate", "sym-sphere"].includes(x.id))) {
      const d = emptyDoc();
      shape(d, { shape: s.id, x2: s.size[0], y2: s.size[1] });
      expect(toSVG(d)).not.toContain("NaN");
      expect(writeCDXML(d)).toMatch(/<(curve|t) /);
      expect(writeCDXML(d)).not.toContain("NaN");
    }
  });
  it("lays out two cycles that touch without running into each other", () => {
    for (const [m, n] of [[2, 2], [3, 3], [2, 5], [4, 3]]) {
      const d = emptyDoc(), t = twinCycles(m, n, "HAT");
      for (const a of t.arcs) d.arcs.push({ ...a, id: newId(d) });
      const boxes = slotBoxes(d);
      expect(boxes).toHaveLength(m + n);
      boxes.forEach((b, i) => boxes.forEach((c, j) => { if (j > i) expect(hits(b, c)).toBe(false); }));
      const tags = d.arcs.filter((a) => a.textAt === "on");
      expect(tags).toHaveLength(1);
      const at = arcCaption(d, tags[0])!;
      expect(at.x).toBeCloseTo(t.r[0], 1);
      expect(Math.abs(at.y)).toBeLessThan(0.5);
      for (const a of d.arcs) for (let u = 0; u <= 1; u += 0.1) { const s = a.a0 + (a.a1 - a.a0) * u, x = a.x + a.r * Math.cos(s), y = a.y + a.r * Math.sin(s); expect(boxes.some((b) => hits(b, { x0: x, y0: y, x1: x, y1: y }))).toBe(false); }
    }
  });
});
