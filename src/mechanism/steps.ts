// Checks a drawn scheme or catalytic cycle from one species to the next: which structures each arrow
// joins, whether atoms and charge add up with what comes in and goes out, and whether the curved
// arrows on a species really lead to the one drawn after it.

import { detachConditions } from "../render/conditions";
import type { Arc, Arrow, Doc } from "../model/types";
import { Index, clone } from "../model/doc";
import type { Pt } from "../model/geometry";
import { segDist } from "../model/geometry";
import { isElement } from "../model/elements";
import { atomInfo } from "../model/valence";
import { expandForExport, toMolblocks } from "../chem/rdkit";
import { fromMolblock } from "../chem/molfile";
import { lookupName } from "../names/dictionary";
import { detachArcText } from "../render/arctext";
import { arcPoint, norm } from "../render/curves";
import { arcBranches, arrowBranches, forkPaths, type Branch } from "../render/branches";
import { textBoxBounds } from "../render/svg";
import { linkedFragments, nextStep } from "./next";

/** Atoms by element (residue names and other labels count as one of their own kind), plus the charge. */
export interface Composition { atoms: Map<string, number>; charge: number }

export interface StepIssue {
  /** "Step 2 (tetrahedral intermediate → acyl-enzyme)" */
  step: string;
  message: string;
  /** The two species, to show them. */
  atomIds: number[];
  /** The arrow or arc of the step, to mark it on the drawing. */
  path: Pt[];
}

export interface StepCheck { steps: number; issues: StepIssue[] }

const empty = (): Composition => ({ atoms: new Map(), charge: 0 });

function addTo(a: Composition, b: Composition, k = 1): Composition {
  const out = { atoms: new Map(a.atoms), charge: a.charge + k * b.charge };
  for (const [el, n] of b.atoms) {
    const v = (out.atoms.get(el) ?? 0) + k * n;
    if (v) out.atoms.set(el, v); else out.atoms.delete(el);
  }
  return out;
}
const isZero = (c: Composition) => !c.atoms.size && !c.charge;

const SUBS: Record<string, string> = { "₀": "0", "₁": "1", "₂": "2", "₃": "3", "₄": "4", "₅": "5", "₆": "6", "₇": "7", "₈": "8", "₉": "9", "⁺": "+", "⁻": "-", "−": "-", "–": "-", "²": "2", "³": "3" };
const plain = (s: string) => s.replace(/[_^{}*]/g, "").replace(/[₀-₉⁺⁻−–²³]/g, (c) => SUBS[c] ?? c).trim();

const GROUPS: Record<string, string> = { Me: "CH3", Et: "C2H5", Pr: "C3H7", Bu: "C4H9", Ac: "C2H3O", Ph: "C6H5", Bn: "C7H7" };

/** Composition of a formula such as H2O, NH4+, EtOH, Ca(OH)2, HPO4^{2-}; null when it isn't one. */
export function parseFormula(text: string): Composition | null {
  // a charge written with a caret keeps its number apart from the last subscript: HPO4^{2-}
  let q = 0;
  let t = text.trim();
  const sup = /\^\{?(\d*)([+\-−–])\}?$/.exec(t);
  if (sup) { q = (Number(sup[1]) || 1) * (sup[2] === "+" ? 1 : -1); t = t.slice(0, sup.index); }
  t = plain(t);
  if (!sup) { const m = /([+-]+)$/.exec(t); if (m) { q = m[1].length * (m[1][0] === "+" ? 1 : -1); t = t.slice(0, m.index); } }
  if (!/^[A-Z(]/.test(t)) return null;
  let i = 0;
  const group = (depth: number): Composition | null => {
    let c = empty();
    while (i < t.length && t[i] !== ")") {
      let part: Composition | null;
      if (t[i] === "(") {
        i++;
        part = group(depth + 1);
        if (!part || t[i] !== ")") return null;
        i++;
      } else {
        const two = t.slice(i, i + 2), one = t[i];
        if (GROUPS[two]) { i += 2; part = parseFormula(GROUPS[two]); }
        else if (/^[A-Z][a-z]$/.test(two) && isElement(two)) { i += 2; part = { atoms: new Map([[two, 1]]), charge: 0 }; }
        else if (/[A-Z]/.test(one) && isElement(one) && !/[a-z]/.test(t[i + 1] ?? "")) { i++; part = { atoms: new Map([[one, 1]]), charge: 0 }; }
        else return null;
      }
      const n = /^\d+/.exec(t.slice(i));
      if (n) i += n[0].length;
      c = addTo(c, part!, n ? Number(n[0]) : 1);
    }
    return depth === 0 && i < t.length ? null : c;
  };
  const c = group(0);
  return c && c.atoms.size ? { atoms: c.atoms, charge: q } : null;
}

/** Atoms and charge of drawn structures (abbreviations already written out). */
export function compositionOf(doc: Doc, idx: Index, ids: Iterable<number>): Composition {
  let c = empty();
  for (const id of ids) {
    const a = idx.atom.get(id);
    if (!a) continue;
    if (a.label || a.el === "*") {
      const f = a.stub ? null : parseFormula(a.label ?? "");
      c = addTo(c, f ?? { atoms: new Map([[`[${a.label || "R"}]`, 1]]), charge: 0 });
      if (a.charge) c.charge += a.charge;
      continue;
    }
    c = addTo(c, { atoms: new Map([[a.el, 1]]), charge: a.charge ?? 0 });
    const h = atomInfo(idx, a).h;
    if (h) c = addTo(c, { atoms: new Map([["H", h]]), charge: 0 });
  }
  return c;
}

/** What a word beside an arrow stands for: a formula, or a compound in the name dictionary. */
async function composition(text: string): Promise<Composition | null> {
  const m = /^(\d+)\s*(?:x|×|equiv\.?)?\s*(?=[A-Za-z([])/.exec(plain(text));
  const n = m ? Number(m[1]) : 1;
  const word = m ? text.trim().replace(/^\d+\s*(?:x|×|equiv\.?)?\s*/, "") : text;
  let c = parseFormula(word);
  if (!c) {
    const e = lookupName(plain(word));
    if (!e) return null;
    const { doc } = fromMolblock((await toMolblocks(e.smiles))[0]);
    c = compositionOf(doc, new Index(doc), doc.atoms.map((a) => a.id));
  }
  return addTo(empty(), c, n);
}

function show(c: Composition): string {
  const rank = (k: string) => (k === "C" ? 0 : k === "H" ? 1 : 2);
  const keys = [...c.atoms.keys()].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  const f = keys.filter((k) => !k.startsWith("[")).map((k) => k + (c.atoms.get(k)! > 1 ? c.atoms.get(k) : "")).join("");
  const labels = keys.filter((k) => k.startsWith("[")).map((k) => k.slice(1, -1) + (c.atoms.get(k)! > 1 ? ` ×${c.atoms.get(k)}` : ""));
  const q = c.charge ? `${Math.abs(c.charge) > 1 ? Math.abs(c.charge) : ""}${c.charge > 0 ? "+" : "−"}` : "";
  return [f ? f + (q ? (/\d$/.test(f) || q.length > 1 ? `(${q})` : q) : "") : "", ...labels].filter(Boolean).join(" and ") || (q ? `a charge of ${q}` : "nothing");
}

const COMMON: [string, string][] = [["water", "H2O"], ["a proton", "H^+"], ["hydroxide", "OH^-"], ["methanol", "MeOH"], ["ethanol", "EtOH"], ["acetic acid", "AcOH"], ["acetate", "C2H3O2^-"], ["ammonia", "NH3"], ["ammonium", "NH4^+"], ["CO₂", "CO2"], ["H₂", "H2"], ["hydronium", "H3O^+"], ["chloride", "Cl^-"], ["bromide", "Br^-"], ["HCl", "HCl"], ["phosphate", "HPO4^{2-}"]];
const nameOf = (c: Composition) => COMMON.find(([, f]) => isZero(addTo(c, parseFormula(f)!, -1)))?.[0];
const describe = (c: Composition) => { const n = nameOf(c); return n ? `${n} (${show(c)})` : show(c); };

// ---------------------------------------------------------------- which structures an arrow joins

interface Step { tail: Pt; head: Pt; path: Pt[]; arc?: Arc; arrow?: Arrow }

const branchesOf = (s: Step): Branch[] => (s.arc ? arcBranches(s.arc) : s.arrow ? arrowBranches(s.arrow) : []);

const pathDist = (path: Pt[], p: Pt) => Math.min(...path.slice(1).map((q, i) => segDist(p, path[i], q)));
const cross = (a: Pt, b: Pt, c: Pt, d: Pt) => {
  const s = (p: Pt, q: Pt, r: Pt) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  return s(a, b, c) * s(a, b, d) < 0 && s(c, d, a) * s(c, d, b) < 0;
};

function stepsIn(doc: Doc): { steps: Step[]; sides: Arrow[] } {
  const steps: Step[] = doc.arcs.filter((a) => a.head !== false).map((arc) => {
    const span = norm(arc.a1 - arc.a0);
    const path = Array.from({ length: 13 }, (_, i) => arcPoint(arc, arc.a0 + (span * (arc.rev ? 12 - i : i)) / 12));
    return { tail: path[0], head: path[12], path, arc };
  });
  const sides: Arrow[] = [];
  const flow = doc.arrows.filter((a) => ["reaction", "equilibrium", "unequal", "resonance", "bent"].includes(a.kind) && a.heads !== "none");
  for (const a of flow) {
    const p = { x: a.x1, y: a.y1 }, q = { x: a.x2, y: a.y2 };
    // a small arrow that touches the middle of an arc or of a longer arrow brings something in or out
    const touches = (e: Pt) => doc.arcs.some((c) => { const t = norm(Math.atan2(e.y - c.y, e.x - c.x) - c.a0); return Math.abs(Math.hypot(e.x - c.x, e.y - c.y) - c.r) < 1.2 && t < norm(c.a1 - c.a0); })
      || flow.some((o) => { if (o === a) return false; const L = Math.hypot(o.x2 - o.x1, o.y2 - o.y1); const t = ((e.x - o.x1) * (o.x2 - o.x1) + (e.y - o.y1) * (o.y2 - o.y1)) / (L * L); return t > 0.15 && t < 0.85 && segDist(e, { x: o.x1, y: o.y1 }, { x: o.x2, y: o.y2 }) < 0.8; });
    if (touches(p) || touches(q)) { sides.push(a); continue; }
    steps.push(a.heads === "start" ? { tail: q, head: p, path: [q, p], arrow: a } : { tail: p, head: q, path: [p, q], arrow: a });
  }
  // a forked arrow is two steps from the same species
  for (const a of doc.arrows) if (a.kind === "fork") for (const k of [0, 1]) { const g = forkPaths(a)[k]; steps.push({ tail: g.p0, head: g.p3, path: [g.p0, g.split, g.p3], arrow: a }); }
  return { steps, sides };
}

/** Structures drawn as one species: close together or joined by a "+", with no reaction arrow in between. */
export function clusterSpecies(doc: Doc, steps = stepsIn(doc).steps): number[][] {
  const idx = new Index(doc);
  const groups = linkedFragments(doc, idx);
  const root = groups.map((_, i) => i);
  const find = (i: number): number => (root[i] === i ? i : (root[i] = find(root[i])));
  const plus: Pt[] = [
    ...doc.texts.filter((t) => plain(t.text) === "+").map((t) => ({ x: t.x, y: t.y })),
    ...doc.arrows.filter((a) => a.kind === "shape" && a.shape === "sym-plus").map((a) => ({ x: (a.x1 + a.x2) / 2, y: (a.y1 + a.y2) / 2 })),
  ];
  for (let i = 0; i < groups.length; i++) for (let j = i + 1; j < groups.length; j++) {
    let d = Infinity, p!: Pt, q!: Pt;
    for (const a of groups[i]) for (const b of groups[j]) {
      const A = idx.atom.get(a)!, B = idx.atom.get(b)!, x = Math.hypot(A.x - B.x, A.y - B.y);
      if (x < d) { d = x; p = A; q = B; }
    }
    if (d > 7 || steps.some((s) => s.path.slice(1).some((e, k) => cross(p, q, s.path[k], e)))) continue;
    const joined = plus.some((c) => segDist(c, p, q) < 1.2);
    if (d < 3.2 || joined) root[find(i)] = find(j);
  }
  const out = new Map<number, number[]>();
  groups.forEach((g, i) => out.set(find(i), [...(out.get(find(i)) ?? []), ...g]));
  return [...out.values()];
}

// ---------------------------------------------------------------- the check

/** How atoms are joined, ignoring bond orders, charges and hydrogens: the same for resonance forms. */
function skeleton(idx: Index, frag: number[]): string {
  const heavy = frag.filter((id) => idx.atom.get(id)!.el !== "H" || (idx.adj.get(id) ?? []).filter((b) => b.style !== "hbond").length !== 1);
  const set = new Set(heavy);
  let c = new Map(heavy.map((id) => { const a = idx.atom.get(id)!; return [id, a.label && !a.stub ? a.label.replace(/\^.*$/, "") : a.el]; }));
  const ranks = (m: Map<number, string>) => { const u = [...new Set(m.values())].sort(); return new Map([...m].map(([k, v]) => [k, String(u.indexOf(v))])); };
  let all = [...c.values()].sort().join();
  for (let i = 0; i < Math.min(heavy.length, 12); i++) {
    c = new Map(heavy.map((id) => [id, `${c.get(id)}(${(idx.adj.get(id) ?? []).filter((b) => b.style !== "hbond").map((b) => (b.a === id ? b.b : b.a)).filter((x) => set.has(x)).map((x) => c.get(x)).sort().join(" ")})`]));
    all += "|" + [...c.values()].sort().join();
    c = ranks(c);
  }
  return all;
}

/** The structures of a species with what each one is made of; keeps those with the same key apart by count. */
function pieces(doc: Doc, ids: Set<number>): { key: string; comp: Composition }[] {
  const idx = new Index(doc);
  return idx.fragments().filter((f) => f.some((id) => ids.has(id))).map((f) => {
    const comp = compositionOf(doc, idx, f);
    return { key: skeleton(idx, f) + "#" + show(comp), comp };
  });
}

/** The species of a drawing and which two of them each arrow or arc joins, in the order they are read. */
function readSteps(src: Doc, steps: Step[], sides: Arrow[]) {
  const idx = new Index(src);
  const clusters = clusterSpecies(src, steps).filter((c) => c.some((id) => { const a = idx.atom.get(id)!; return a.el !== "*" || a.stub || !!a.label; }));
  const linked = new Set(src.curves.flatMap((k) => [k.from, k.to]).flatMap((e) => (e.kind === "atom" ? [e.id] : e.kind === "gap" ? [e.a, e.b] : e.kind === "bond" ? [idx.bond.get(e.id)?.a ?? -1] : [])));
  const L = src.style.bondLength;
  const texts = src.texts.map((t) => { const b = textBoxBounds(src, t); return { t, x0: b.x0 / L, y0: b.y0 / L, x1: b.x1 / L, y1: b.y1 / L }; });
  const toBox = (b: { x0: number; y0: number; x1: number; y1: number }, p: Pt) => Math.hypot(Math.max(b.x0 - p.x, p.x - b.x1, 0), Math.max(b.y0 - p.y, p.y - b.y1, 0));
  const dist = (c: number[], p: Pt) => Math.min(...c.map((id) => { const a = idx.atom.get(id)!; return Math.hypot(a.x - p.x, a.y - p.y); }));

  // small structures drawn beside an arrow, not at its ends, are reagents rather than species
  const beside = new Map<number[], Step>();
  for (const c of clusters) {
    if (c.some((id) => linked.has(id))) continue;
    const m = { x: c.reduce((s, id) => s + idx.atom.get(id)!.x, 0) / c.length, y: c.reduce((s, id) => s + idx.atom.get(id)!.y, 0) / c.length };
    for (const s of steps) {
      const d = pathDist(s.path, m);
      if (d < 3.5 && d + 0.3 < Math.min(Math.hypot(m.x - s.tail.x, m.y - s.tail.y), Math.hypot(m.x - s.head.x, m.y - s.head.y))) beside.set(c, s);
    }
    for (const a of sides) if (Math.min(dist(c, { x: a.x1, y: a.y1 }), dist(c, { x: a.x2, y: a.y2 })) < 1.6) {
      const s = steps.reduce((x, y) => (pathDist(x.path, m) <= pathDist(y.path, m) ? x : y));
      beside.set(c, s);
    }
  }
  for (const c of clusters) if (!beside.has(c) && !c.some((id) => linked.has(id))) {
    const s = steps.find((x) => branchesOf(x).some((b) => dist(c, b.far) < 1.6));
    if (s) beside.set(c, s);
  }
  const species = clusters.filter((c) => !beside.has(c));
  const span = new Map(species.map((c) => { const p = c.map((id) => idx.atom.get(id)!); return [c, { left: Math.min(...p.map((a) => a.x)), right: Math.max(...p.map((a) => a.x)), top: Math.min(...p.map((a) => a.y)), bottom: Math.max(...p.map((a) => a.y)) }]; }));
  const joined = steps.map((s) => {
    let best: { d: number; a: number[]; b: number[] } | null = null;
    // an arrow that opens a new row of a scheme comes from the last species of the row above
    if (!s.arc && s.head.x > s.tail.x && Math.abs(s.head.y - s.tail.y) < 1 && !species.some((c) => { const b = span.get(c)!; return b.top - 1 < s.tail.y && b.bottom + 1 > s.tail.y && b.left < s.tail.x; })) {
      const b = [...species].sort((x, y) => dist(x, s.head) - dist(y, s.head))[0];
      const above = species.filter((c) => c !== b && span.get(c)!.bottom < s.tail.y).sort((x, y) => span.get(y)!.bottom - span.get(x)!.bottom);
      const row = above.filter((c) => span.get(c)!.bottom > span.get(above[0])!.top).sort((x, y) => span.get(y)!.right - span.get(x)!.right);
      if (row.length && dist(b, s.head) < 9) return { s, pair: { d: 0, a: row[0], b } };
    }
    for (const a of species) for (const b of species) {
      if (a === b) continue;
      const da = dist(a, s.tail), db = dist(b, s.head);
      if (da > 9 || db > 9) continue;
      if (!best || da + db < best.d) best = { d: da + db, a, b };
    }
    return { s, pair: best };
  }).filter((x) => x.pair);
  // number the steps the way they are read: clockwise from the top of a cycle, left to right in a scheme
  joined.sort((x, y) => {
    if (x.s.arc && y.s.arc) { const top = (a: Arc) => norm(a.a0 + Math.PI / 2 + 0.01); return top(x.s.arc) - top(y.s.arc); }
    return Math.abs(x.s.tail.y - y.s.tail.y) > 4 ? x.s.tail.y - y.s.tail.y : x.s.tail.x - y.s.tail.x;
  });
  return { idx, species, beside, joined, texts, linked, toBox, dist };
}

/** Which species each reaction arrow leads from and to: one atom of either, with the arrow itself. */
export function arrowPairs(doc: Doc): { arrow: Arrow; from: number; to: number }[] {
  const { steps, sides } = stepsIn(doc);
  if (!steps.length || !doc.atoms.length) return [];
  return readSteps(doc, steps, sides).joined.flatMap(({ s, pair }) => (s.arrow && s.arrow.kind !== "fork" ? [{ arrow: s.arrow, from: pair!.a[0], to: pair!.b[0] }] : []));
}

/** Compare every species in the drawing with the one its arrow leads to. */
export async function checkSteps(src: Doc): Promise<StepCheck> {
  // conditions written on an arrow are read like captions beside it
  if (src.arrows.some((a) => a.above || a.below) || src.arcs.some((a) => a.text)) { src = clone(src); detachConditions(src); detachArcText(src); }
  const { steps, sides } = stepsIn(src);
  const issues: StepIssue[] = [];
  if (!steps.length || !src.atoms.length) return { steps: 0, issues };
  const { idx, species, beside, joined, texts, linked, toBox, dist } = readSteps(src, steps, sides);
  if (species.length < 2) return { steps: 0, issues };

  const caption = (c: number[]) => {
    const pts = c.map((id) => idx.atom.get(id)!), x0 = Math.min(...pts.map((p) => p.x)), x1 = Math.max(...pts.map((p) => p.x)), y1 = Math.max(...pts.map((p) => p.y));
    const t = texts.filter((b) => (b.x0 + b.x1) / 2 > x0 && (b.x0 + b.x1) / 2 < x1 && b.y0 > y1 - 0.3 && b.y0 < y1 + 2.2).sort((a, b) => a.y0 - b.y0)[0];
    return t ? plain(t.t.text.replace(/\n/g, " ")) : "";
  };
  const captions = new Set(species.map(caption).filter(Boolean));
  const full = await expandForExport(src);
  const fidx = new Index(full.doc);
  const wide = (c: number[]) => { const out = new Set(c); for (const f of fidx.fragments()) if (f.some((id) => out.has(id))) f.forEach((id) => out.add(id)); return out; };

  for (const [i, { s, pair }] of joined.entries()) {
    const { a, b } = pair!;
    const ca = caption(a), cb = caption(b);
    const step = `Step ${i + 1}${ca && cb ? ` (${ca} → ${cb})` : ""}`;
    const report = (message: string) => issues.push({ step, message, atomIds: [...a, ...b], path: s.path });
    // what comes in and goes out: words at the side arrows, "+ X" and "− X" on the arrow, structures beside it
    const ins: Composition[] = [], outs: Composition[] = [], maybe: Composition[] = [], unknown: string[] = [];
    const take = async (text: string, where: "in" | "out" | "maybe") => {
      for (const w of text.split(/\n|,|;/).map((x) => x.trim()).filter(Boolean)) {
        const sign = /^([+\-−–])\s*(.+)$/.exec(w);
        const to = sign ? (sign[1] === "+" ? "in" : "out") : where;
        const c = await composition(sign ? sign[2] : w);
        if (c) (to === "in" ? ins : to === "out" ? outs : maybe).push(c);
        else if (to !== "maybe") unknown.push(plain(sign ? sign[2] : w));
      }
    };
    const used = new Set<unknown>();
    const mine = (e: Pt) => steps.every((o) => pathDist(s.path, e) <= pathDist(o.path, e) + 1e-6);
    const ends = branchesOf(s).map((b) => ({ far: b.far, inward: b.kind === "in", reach: 1 }));
    for (const ar of sides) {
      const p = { x: ar.x1, y: ar.y1 }, q = { x: ar.x2, y: ar.y2 };
      const inward = pathDist(s.path, q) < pathDist(s.path, p), near = inward ? q : p;
      if (mine(near)) ends.push({ far: inward ? p : q, inward, reach: 1.6 });
    }
    for (const { far, inward, reach } of ends) {
      const t = texts.filter((x) => !used.has(x)).sort((x, y) => toBox(x, far) - toBox(y, far))[0];
      if (t && toBox(t, far) < reach) { used.add(t); await take(t.t.text, inward ? "in" : "out"); }
      for (const c of beside.keys()) if (!used.has(c) && dist(c, far) < 1.6) { used.add(c); (inward ? ins : outs).push(compositionOf(full.doc, fidx, wide(c))); }
    }
    for (const t of texts) {
      const mid = { x: (t.x0 + t.x1) / 2, y: (t.y0 + t.y1) / 2 };
      if (used.has(t) || captions.has(plain(t.t.text.replace(/\n/g, " "))) || pathDist(s.path, mid) > 3.5 || !mine(mid)) continue;
      await take(t.t.text, "maybe");
    }
    for (const [c, o] of beside) if (o === s && !used.has(c)) maybe.push(compositionOf(full.doc, fidx, wide(c)));

    const A = compositionOf(full.doc, fidx, wide(a)), B = compositionOf(full.doc, fidx, wide(b));
    // left over = species before + in − out − species after
    let left = addTo(A, B, -1);
    for (const c of ins) left = addTo(left, c);
    for (const c of outs) left = addTo(left, c, -1);
    // unsigned words on the arrow may be reactants, by-products or only conditions: any reading that adds up will do
    const opt = maybe.slice(0, 6);
    let solved: number[] | null = null;
    for (let n = 0; n < 3 ** opt.length && !solved; n++) {
      const pick = opt.map((_, k) => Math.floor(n / 3 ** k) % 3);
      if (isZero(pick.reduce((c, v, k) => (v ? addTo(c, opt[k], v === 1 ? 1 : -1) : c), left))) solved = pick;
    }
    if (!solved) {
      const gone = empty(), extra = empty();
      for (const [el, n] of left.atoms) (n > 0 ? gone : extra).atoms.set(el, Math.abs(n));
      const known = unknown.length ? ` (“${unknown.join("”, “")}” is not a formula or name mechdraw knows, so it is not counted.)` : "";
      if (left.charge && (gone.atoms.size === 0) !== (extra.atoms.size === 0)) { if (gone.atoms.size) gone.charge = left.charge; else extra.charge = -left.charge; left.charge = 0; }
      const parts: string[] = [];
      if (!isZero(gone)) parts.push(`${describe(gone)} disappears. Show it leaving, or keep it in the next structure.`);
      if (!isZero(extra)) parts.push(`${describe(extra)} appears from nowhere. Show it coming in, or draw it in the structure before.`);
      if (left.charge) parts.push(`The total charge changes by ${left.charge < 0 ? "+" : "−"}${Math.abs(left.charge)}. Check the charges on both structures.`);
      report(parts.join(" ") + known);
      continue;
    }
    // the curved arrows on this species, applied, should give the next one
    const ids = new Set(a);
    if (![...linked].some((id) => ids.has(id))) continue;
    const n = await nextStep(src, ids);
    if (n.problems.length) { report(`The curved arrows can't be followed: ${n.problems[0]}`); continue; }
    const got = await expandForExport(n.doc);
    const P = pieces(got.doc, got.atomIds), Q = pieces(full.doc, wide(b));
    for (const p of [...P]) { const j = Q.findIndex((q) => q.key === p.key); if (j >= 0) { Q.splice(j, 1); P.splice(P.indexOf(p), 1); } }
    const sum = (xs: { comp: Composition }[]) => xs.reduce((c, x) => addTo(c, x.comp), empty());
    const inAll = [...ins, ...opt.filter((_, k) => solved![k] === 1)], outAll = [...outs, ...opt.filter((_, k) => solved![k] === 2)];
    // what is left may only be the molecules that leave or join
    const ok = P.length <= outAll.length && Q.length <= inAll.length
      && isZero(addTo(sum(P), outAll.reduce((c, x) => addTo(c, x), empty()), -1)) && isZero(addTo(sum(Q), inAll.reduce((c, x) => addTo(c, x), empty()), -1));
    if (!ok) report("The curved arrows lead to a different structure from the one drawn next. Use Structure → Draw next step on it to compare.");
  }
  return { steps: joined.length, issues };
}

