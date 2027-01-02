// Works out the next intermediate from the curved arrows drawn on a species. Every arrow moves
// electrons (two, or one for a fishhook) from an atom or bond to an atom or bond; bond orders,
// formal charges, lone pairs and radicals follow from that bookkeeping, and the hydrogens each atom
// had stay on it. The product keeps the orientation of the drawing it came from.

import type { Anchor, Atom, Bond, Doc } from "../model/types";
import { Index, addBond, clone } from "../model/doc";
import { freeDirection, type Pt } from "../model/geometry";
import { atomInfo, validate } from "../model/valence";
import { ABBREVIATIONS } from "../chem/abbreviations";
import { cleanUp, expandAbbreviation, kekulise } from "../chem/rdkit";
import { H_BOND, fitTransform, separate } from "./draw";

export interface NextStep {
  /** The product species only (atoms keep the ids they had in the starting drawing). */
  doc: Doc;
  /** What stops an arrow from being applied, or looks wrong in the product. */
  problems: string[];
  arrows: number;
  formed: number;
  broken: number;
}

const joins = (idx: Index, a: Anchor): number[] => {
  if (a.kind === "atom") return idx.atom.has(a.id) ? [a.id] : [];
  if (a.kind === "gap") return idx.atom.has(a.a) && idx.atom.has(a.b) ? [a.a, a.b] : [];
  if (a.kind === "bond") { const b = idx.bond.get(a.id); return b ? [b.a, b.b] : []; }
  return [];
};

/**
 * What a curved arrow joins: the atom or bond the electrons leave, and the atom or pair of atoms they
 * go to. An end in empty space counts for the atom next to it, or for the bond about to form there
 * (halfway between the source and another atom). Empty when nothing is near.
 */
export function arrowEnds(idx: Index, k: { from: Anchor; to: Anchor }): { from: number[]; to: number[] } {
  const near = (p: Pt, max: number, skip?: number[]) => { const a = nearest(idx, p, max, new Set(skip)); return a === null ? [] : [a]; };
  const from = k.from.kind === "point" ? near(k.from, 0.9) : joins(idx, k.from);
  if (k.to.kind !== "point") return { from, to: joins(idx, k.to) };
  const p = k.to, own = from.length === 1 ? from : [];
  let to = near(p, 0.55, own);
  if (!to.length) {
    let best = 0.7;
    for (const s of from) for (const c of idx.doc.atoms) {
      if (from.includes(c.id)) continue;
      const S = idx.atom.get(s)!, d = Math.hypot((S.x + c.x) / 2 - p.x, (S.y + c.y) / 2 - p.y);
      if (d < best) { best = d; to = [s, c.id]; }
    }
  }
  return { from, to: to.length ? to : near(p, 1, own) };
}

/** Every atom at the ends of a curved arrow. */
export function arrowAtoms(idx: Index, k: { from: Anchor; to: Anchor }): number[] {
  const e = arrowEnds(idx, k);
  return [...e.from, ...e.to];
}

function nearest(idx: Index, p: Pt, max: number, skip = new Set<number>()): number | null {
  let best: number | null = null, d = max;
  for (const a of idx.doc.atoms) {
    const x = Math.hypot(a.x - p.x, a.y - p.y);
    if (x < d && !skip.has(a.id)) { d = x; best = a.id; }
  }
  return best;
}

/** Molecules held together as one species by curved arrows and hydrogen bonds. */
export function linkedFragments(doc: Doc, idx = new Index(doc)): number[][] {
  const frags = idx.fragments();
  const of = new Map<number, number>();
  frags.forEach((f, i) => f.forEach((id) => of.set(id, i)));
  const root = frags.map((_, i) => i);
  const find = (i: number): number => (root[i] === i ? i : (root[i] = find(root[i])));
  const join = (ids: number[]) => ids.slice(1).forEach((id) => (root[find(of.get(id)!)] = find(of.get(ids[0])!)));
  for (const b of doc.bonds) if (b.style === "hbond" && of.has(b.a) && of.has(b.b)) join([b.a, b.b]);
  for (const k of doc.curves) join(arrowAtoms(idx, k));
  const out = new Map<number, number[]>();
  frags.forEach((f, i) => out.set(find(i), [...(out.get(find(i)) ?? []), ...f]));
  return [...out.values()];
}

const elName = (a: Atom) => a.label || (a.el === "*" ? "R" : a.el);

/** Apply the curved arrows between the given atoms. */
export async function nextStep(src: Doc, ids: Set<number>): Promise<NextStep> {
  const problems: string[] = [];
  const fail = (m: string) => { if (!problems.includes(m)) problems.push(m); };
  const doc = clone(src);
  const sidx = new Index(doc);
  const curves = doc.curves.filter((k) => { const e = arrowAtoms(sidx, k); return e.some((x) => ids.has(x)) && e.every((x) => ids.has(x)); });
  for (const [id, msg] of validate(sidx)) if (ids.has(id) && msg.startsWith("A curved arrow starts at")) fail(msg);
  doc.atoms = doc.atoms.filter((a) => ids.has(a.id));
  doc.bonds = doc.bonds.filter((b) => ids.has(b.a) && ids.has(b.b));
  doc.texts = []; doc.arrows = []; doc.arcs = []; doc.models = []; doc.curves = [];

  // groups such as OMe that an arrow touches are written out, so the charge can sit on the right atom
  let idx = new Index(doc);
  for (const id of new Set(curves.flatMap((k) => arrowAtoms(idx, k)))) {
    const a = idx.atom.get(id);
    if (a?.label && ABBREVIATIONS[a.label]) await expandAbbreviation(doc, id);
  }
  localise(doc, curves);
  idx = new Index(doc);
  const before = new Map(doc.atoms.map((a) => [a.id, atomInfo(idx, a).h]));
  const name = (id: number) => elName(idx.atom.get(id)!);
  const at = (id: number) => idx.atom.get(id)!;

  // ---- electron bookkeeping
  const order = new Map<string, number>(), lone = new Map<number, number>(), owned = new Map<number, number>();
  const key = (a: number, b: number) => (a < b ? `${a}-${b}` : `${b}-${a}`);
  const bump = <K>(m: Map<K, number>, k: K, d: number) => m.set(k, (m.get(k) ?? 0) + d);
  const bond = (a: number, b: number, n: number) => { bump(order, key(a, b), n / 2); bump(owned, a, n / 2); bump(owned, b, n / 2); };
  const pair = (a: number, n: number) => { bump(lone, a, n); bump(owned, a, n); };
  const targets = curves.map((k) => (k.to.kind === "atom" ? k.to.id : null));

  curves.forEach((k, i) => {
    const n = k.head === "half" ? 1 : 2;
    const { from, to } = arrowEnds(idx, k);
    if (!from.length) return fail("One curved arrow starts in empty space. Start it on an atom or a bond.");
    if (!to.length) return fail("One curved arrow ends in empty space. End it on an atom or a bond.");
    const text = `${from.map(name).join("–")} → ${to.map(name).join("–")}`;

    if (from.length === 1) {
      const s = from[0];
      const other = to.length === 1 ? to[0] : to[0] === s ? to[1] : to[1] === s ? to[0] : null;
      if (other === null) return fail(`The arrow ${text} points at a bond that ${name(s)} is not part of. Point it at the atom that ${name(s)} bonds to.`);
      if (other === s) return fail(`An arrow starts and ends on the same ${name(s)} atom.`);
      pair(s, -n);
      bond(s, other, n);
      return;
    }
    const [a, b] = from;
    const src = idx.bondBetween(a, b);
    if (!src || src.style === "hbond" || src.order === 0) return fail(`The arrow ${text} starts at a hydrogen bond, which has no electron pair to give.`);
    if (to.length === 1) {
      const t = to[0];
      bond(a, b, -n);
      if (t === a || t === b) return pair(t, n);
      return bond(shared(a, b, t, i), t, n);
    }
    if (to.includes(a) && to.includes(b)) return fail(`The arrow ${text} starts and ends on the same bond.`);
    if (!to.includes(a) && !to.includes(b)) return fail(`The arrow ${text} joins two bonds that share no atom.`);
    bond(a, b, -n);
    bond(to[0], to[1], n);
  });

  /** Which end of a bond makes the new bond when its electrons go to an atom outside it. */
  function shared(a: number, b: number, t: number, arrow: number): number {
    const attacked = (x: number) => targets.some((y, j) => j !== arrow && y === x);
    const hyd = [a, b].filter((x) => at(x).el === "H" && !attacked(x));
    if (hyd.length === 1) return hyd[0]; // hydride transfer: the H travels with the pair
    const free = [a, b].filter((x) => !attacked(x));
    const d = (x: number) => Math.hypot(at(x).x - at(t).x, at(x).y - at(t).y);
    // a C=C attacks through the end that leaves the more stable cation on the other one
    const cation = (x: number) => idx.neighbors(x).filter((y) => y.id !== a && y.id !== b).reduce((s, y) => s + (["O", "N", "S"].includes(y.el) ? 3 : y.el === "H" ? 0 : 1), 0);
    const left = (x: number) => cation(x === a ? b : a);
    return (free.length ? free : [a, b]).sort((x, y) => left(y) - left(x) || d(x) - d(y))[0];
  }

  // ---- bonds
  const oldBonds = new Set(doc.bonds.filter((b) => b.style !== "hbond" && b.order !== 0).map((b) => key(b.a, b.b)));
  const formed: [number, number][] = [], broken: [number, number][] = [];
  for (const [k, d] of order) {
    if (!d) continue;
    const [a, b] = k.split("-").map(Number);
    const bd = idx.bondBetween(a, b);
    const real = !!bd && bd.style !== "hbond" && bd.order !== 0;
    const now = (real ? bd!.order : 0) + d;
    const what = `${name(a)}–${name(b)}`;
    if (now % 1) { fail(`Only one electron moves in or out of the ${what} bond. One-electron arrows come in pairs.`); continue; }
    if (now < 0) { fail(`The arrows take more electrons from the ${what} bond than it has.`); continue; }
    if (now > 3) { fail(`The arrows would make more than a triple bond between ${what}.`); continue; }
    if (!now) { doc.bonds = doc.bonds.filter((x) => x !== bd); broken.push([a, b]); continue; }
    if (real) { Object.assign(bd!, { order: now, dbl: undefined }); if (now > 1) bd!.style = "plain"; }
    else {
      if (bd) doc.bonds = doc.bonds.filter((x) => x !== bd);
      addBond(doc, a, b, now as Bond["order"]);
      formed.push([a, b]);
    }
  }
  const moved = new Set([...formed, ...broken].flat());
  doc.bonds = doc.bonds.filter((b) => b.style !== "hbond" || (!moved.has(b.a) && !moved.has(b.b)));

  // ---- charges, lone pairs, radicals and hydrogens
  const showsPairs = doc.atoms.some((a) => a.lonePairs);
  idx = new Index(doc);
  for (const a of doc.atoms) {
    const dq = -(owned.get(a.id) ?? 0), dn = lone.get(a.id) ?? 0;
    if (dq % 1) { fail(`${elName(a)} ends up with half a charge. One-electron arrows come in pairs.`); continue; }
    if (dq) {
      if (a.label || a.el === "*") {
        const l = chargedLabel(a.label ?? "R", dq);
        a.label = l;
      } else a.charge = (a.charge ?? 0) + dq || undefined;
      a.hideCharge = undefined;
    }
    if (dn) {
      const r0 = a.radical ?? 0, r1 = dn % 2 ? (r0 === 1 ? 0 : 1) : r0;
      const lp = (a.lonePairs ?? 0) + (dn - (r1 - r0)) / 2;
      a.radical = r1 || undefined;
      if (a.lonePairs || (showsPairs && dn > 0)) a.lonePairs = Math.max(0, lp) || undefined;
    }
    // the hydrogens an atom had are still there, whatever valence would now suggest
    if (!a.label && a.el !== "*" && a.hCount === undefined && (dq || dn || moved.has(a.id) || [...order.keys()].some((k) => k.split("-").includes(String(a.id))))) {
      const h = before.get(a.id) ?? 0;
      if (atomInfo(idx, a).h !== h) a.hCount = h;
    }
    // a centre that becomes flat has no wedges
    const mine = idx.adj.get(a.id) ?? [];
    if (mine.some((b) => b.order === 2 && order.has(key(b.a, b.b)))) for (const b of mine) if (b.a === a.id && (b.style === "wedge" || b.style === "hash")) b.style = "plain";
  }
  const touched = new Set([...order.keys()].flatMap((k) => k.split("-").map(Number)));
  for (const [id, msg] of validate(idx)) {
    if (!touched.has(id) || /on top of each other/.test(msg)) continue;
    fail(msg + (before.get(id) && formed.some((f) => f.includes(id)) ? ` If the arrow takes one of its hydrogens, draw that H as its own atom and point the arrow at it.` : ""));
  }

  // ring marks and shading survive only on rings the step leaves alone
  const whole = (r: number[]) => r.every((x, i) => idx.bondBetween(x, r[(i + 1) % r.length]));
  doc.rings = doc.rings?.filter((r) => whole(r.atoms) && !r.atoms.some((x) => touched.has(x)));
  doc.fills = doc.fills?.filter((f) => whole(f.atoms));
  const bondIds = new Set(doc.bonds.map((b) => b.id));
  doc.highlights = doc.highlights?.filter((h) => h.atoms.every((x) => idx.atom.has(x))).map((h) => ({ ...h, bonds: h.bonds.filter((x) => bondIds.has(x)) }));

  await arrangeProduct(doc, oldBonds, formed, broken);
  return { doc, problems, arrows: curves.length, formed: formed.length, broken: broken.length };
}

/** Add to the charge written at the end of a label: Nu^- becomes Nu, B becomes B^+. */
export function chargedLabel(label: string, dq: number): string {
  const m = /\^?\{?(\d*)([+\-−])\}?$/.exec(label);
  const q = (m ? (Number(m[1]) || 1) * (m[2] === "+" ? 1 : -1) : 0) + dq;
  const base = (m ? label.slice(0, m.index) : label).replace(/:$/, "");
  return q ? `${base}^{${Math.abs(q) > 1 ? Math.abs(q) : ""}${q > 0 ? "+" : "−"}}` : base;
}

/** Write hybrid bonds as alternating ones, with a double bond wherever an arrow takes electrons from. */
function localise(doc: Doc, curves: Doc["curves"]): void {
  if (!doc.bonds.some((b) => b.order === 1.5)) return;
  const sources = new Set(curves.flatMap((k) => (k.from.kind === "bond" ? [k.from.id] : [])));
  for (const wanted of [true, false]) {
    const t = clone(doc);
    if (wanted) {
      const forced = t.bonds.filter((b) => b.order === 1.5 && sources.has(b.id));
      const ends = new Set(forced.flatMap((b) => [b.a, b.b]));
      if (ends.size < forced.length * 2) continue;
      for (const b of t.bonds) if (b.order === 1.5 && (ends.has(b.a) || ends.has(b.b))) b.order = forced.includes(b) ? 2 : 1;
    }
    const { doubles, unmatched } = kekulise(t);
    if (unmatched.length && wanted) continue;
    for (const b of t.bonds) if (b.order === 1.5) b.order = doubles.has(b.id) ? 2 : 1;
    doc.bonds = t.bonds;
    return;
  }
}

/** Chair and other perspective rings: laying the molecule out again would flatten them. */
function hasPerspective(idx: Index, frag: number[]): boolean {
  const set = new Set(frag);
  for (const b of idx.doc.bonds) {
    if (!set.has(b.a)) continue;
    const ring = idx.smallestRing(b, 8);
    if (!ring) continue;
    const pts = ring.map((id) => idx.atom.get(id)!), n = pts.length, want = 180 - 360 / n;
    let off = 0;
    pts.forEach((p, i) => {
      const u = pts[(i + n - 1) % n], v = pts[(i + 1) % n];
      const d = Math.abs(Math.atan2(u.y - p.y, u.x - p.x) - Math.atan2(v.y - p.y, v.x - p.x)) * (180 / Math.PI);
      if (Math.abs(Math.min(d, 360 - d) - want) > 14) off++;
    });
    if (off >= 3) return true;
  }
  return false;
}

/** Bring atoms that now share a bond together, tidy the centres that reacted, and part what came loose. */
async function arrangeProduct(doc: Doc, oldBonds: Set<string>, formed: [number, number][], broken: [number, number][]): Promise<void> {
  const idx = new Index(doc);
  const key = (a: number, b: number) => (a < b ? `${a}-${b}` : `${b}-${a}`);
  const isH = (id: number) => idx.atom.get(id)!.el === "H" && (idx.adj.get(id) ?? []).filter((b) => b.style !== "hbond").length <= 1;
  for (const frag of idx.fragments()) {
    const set = new Set(frag);
    const mine = formed.filter(([a]) => set.has(a));
    const cut = broken.filter(([a, b]) => (set.has(a) || set.has(b)) && !isH(a) && !isH(b));
    if (!mine.length && !cut.length) continue;
    // pieces that kept all their bonds move as one
    const piece = new Map<number, number[]>();
    for (const id of frag) {
      if (piece.has(id)) continue;
      const comp: number[] = [], stack = [id];
      piece.set(id, comp);
      while (stack.length) {
        const x = stack.pop()!;
        comp.push(x);
        for (const b of idx.adj.get(x) ?? []) {
          const o = b.a === x ? b.b : b.a;
          if (b.style !== "hbond" && oldBonds.has(key(b.a, b.b)) && !piece.has(o)) { piece.set(o, comp); stack.push(o); }
        }
      }
    }
    const main = [...new Set(piece.values())].sort((a, b) => b.length - a.length)[0];
    const old = main.map((id) => ({ x: idx.atom.get(id)!.x, y: idx.atom.get(id)!.y }));
    const placed = new Set(main);
    for (let go = true; go; ) {
      go = false;
      for (const [p, q] of mine) {
        const [f, l] = placed.has(p) ? [p, q] : [q, p];
        if (!placed.has(f) || placed.has(l)) continue;
        // directions are measured among the atoms already in place
        const view = (ids: Set<number>) => new Index({ ...doc, bonds: doc.bonds.filter((b) => b.style !== "hbond" && ids.has(b.a) && ids.has(b.b)) });
        const F = idx.atom.get(f)!, Lp = idx.atom.get(l)!, group = piece.get(l)!;
        const dir = freeDirection(view(placed), F);
        const rot = group.length > 1 ? dir + Math.PI - freeDirection(view(new Set(group)), Lp) : 0;
        const len = isH(l) || isH(f) ? H_BOND : 1;
        const c = Math.cos(rot), s = Math.sin(rot), lx = Lp.x, ly = Lp.y, tx = F.x + len * Math.cos(dir), ty = F.y + len * Math.sin(dir);
        for (const id of group) {
          const a = idx.atom.get(id)!, dx = a.x - lx, dy = a.y - ly;
          a.x = dx * c - dy * s + tx;
          a.y = dx * s + dy * c + ty;
          placed.add(id);
        }
        go = true;
      }
    }
    // good enough as it is? otherwise lay the molecule out again, turned to match the old drawing
    const reacted = new Set([...mine.filter(([a, b]) => !isH(a) && !isH(b)), ...cut].flat().filter((id) => set.has(id)));
    if (!reacted.size || hasPerspective(idx, frag)) continue;
    const poor = [...reacted].some((id) => {
      const a = idx.atom.get(id)!, nb = idx.neighbors(id);
      if (nb.some((n) => { const d = Math.hypot(n.x - a.x, n.y - a.y); return d > 1.5 || d < 0.6; })) return true;
      if (nb.length < 3) return false;
      const ang = nb.map((n) => Math.atan2(n.y - a.y, n.x - a.x)).sort((x, y) => x - y);
      const gaps = ang.map((x, i) => (i + 1 < ang.length ? ang[i + 1] : ang[0] + 2 * Math.PI) - x);
      return Math.min(...gaps) < 1.2 || (nb.length === 3 && Math.max(...gaps) > 2.6);
    }) || overlaps(idx, frag);
    if (!poor) continue;
    await cleanUp(doc, set);
    for (const id of frag) {
      if (!isH(id)) continue;
      const a = idx.atom.get(id)!, n = idx.neighbors(id)[0];
      if (!n) continue;
      const L = Math.hypot(a.x - n.x, a.y - n.y) || 1;
      a.x = n.x + ((a.x - n.x) / L) * H_BOND;
      a.y = n.y + ((a.y - n.y) / L) * H_BOND;
    }
    for (const id of reacted) spread(idx, id);
    const wedged = doc.bonds.some((b) => set.has(b.a) && (b.style === "wedge" || b.style === "hash"));
    const fit = fitTransform(main.map((id) => ({ ...idx.atom.get(id)! })), old, !wedged);
    for (const id of frag) Object.assign(idx.atom.get(id)!, fit({ ...idx.atom.get(id)! }));
  }
  separate(doc);
}

/** Give the end groups of a four-bonded centre equal angles in the widest gap, so they don't bunch up. */
function spread(idx: Index, id: number): void {
  const a = idx.atom.get(id)!, nb = (idx.adj.get(id) ?? []).filter((b) => b.style !== "hbond").map((b) => idx.other(b, id));
  if (nb.length !== 4 || (idx.adj.get(id) ?? []).some((b) => b.style === "wedge" || b.style === "hash")) return;
  const dir = (n: Atom) => Math.atan2(n.y - a.y, n.x - a.x);
  const ends = nb.filter((n) => idx.neighbors(n.id).length === 1), fixed = nb.filter((n) => !ends.includes(n)).map(dir).sort((x, y) => x - y);
  if (ends.length < 2 || !fixed.length) return;
  let from = fixed[0], gap = 0;
  fixed.forEach((t, i) => { const g = (i + 1 < fixed.length ? fixed[i + 1] : fixed[0] + 2 * Math.PI) - t; if (g > gap) { gap = g; from = t; } });
  const rel = (n: Atom) => (dir(n) - from + 4 * Math.PI) % (2 * Math.PI);
  ends.sort((x, y) => rel(x) - rel(y)).forEach((n, i) => {
    const d = Math.hypot(n.x - a.x, n.y - a.y), t = from + (gap * (i + 1)) / (ends.length + 1);
    n.x = a.x + d * Math.cos(t);
    n.y = a.y + d * Math.sin(t);
  });
}

function overlaps(idx: Index, frag: number[]): boolean {
  const pts = frag.map((id) => idx.atom.get(id)!);
  return pts.some((a, i) => pts.some((b, j) => j > i && Math.hypot(a.x - b.x, a.y - b.y) < 0.6));
}
