import type { Anchor, Arc, CurvedArrow, Doc } from "../model/types";
import type { Index } from "../model/doc";
import type { Pt } from "../model/geometry";

// Geometry of electron-pushing arrows and cycle arcs, in bond units. Shared by the renderer,
// hit-testing and the editor's handles.

export function anchorPoint(idx: Index, a: Anchor): Pt | null {
  if (a.kind === "point") return { x: a.x, y: a.y };
  if (a.kind === "atom") {
    const t = idx.atom.get(a.id);
    return t ? { x: t.x, y: t.y } : null;
  }
  const b = a.kind === "gap" ? a : idx.bond.get(a.id);
  if (!b) return null;
  const A = idx.atom.get(b.a), B = idx.atom.get(b.b);
  return A && B ? { x: (A.x + B.x) / 2, y: (A.y + B.y) / 2 } : null;
}

/**
 * The bond about to form near p for electrons that leave `from`: the middle between one of its atoms
 * and another atom that is not bonded to it.
 */
export function gapNear(idx: Index, from: Anchor, p: Pt, max = 0.4): Anchor | null {
  const b = from.kind === "bond" ? idx.bond.get(from.id) : undefined;
  const own = from.kind === "atom" ? [from.id] : b ? [b.a, b.b] : [];
  let best: Anchor | null = null, d = max;
  for (const s of own) {
    const S = idx.atom.get(s);
    if (!S) continue;
    for (const c of idx.doc.atoms) {
      if (own.includes(c.id) || Math.hypot(c.x - S.x, c.y - S.y) > 7 || idx.neighbors(s).some((n) => n.id === c.id)) continue;
      const x = Math.hypot((S.x + c.x) / 2 - p.x, (S.y + c.y) / 2 - p.y);
      if (x < d) { d = x; best = { kind: "gap", a: s, b: c.id }; }
    }
  }
  return best;
}

export interface CurveGeom {
  p0: Pt;
  c1: Pt;
  c2: Pt;
  p3: Pt;
  /** the editable control point */
  cp: Pt;
}

/** Default control-point offset: bulge to the left of the from->to direction by 40% of its length. */
export function defaultBend(p: Pt, q: Pt): { cx: number; cy: number } {
  const dx = q.x - p.x, dy = q.y - p.y;
  const L = Math.hypot(dx, dy) || 1;
  // short hops (a bond's electrons onto its own atom) still get a visible arc
  const k = Math.max(0.45, 0.55 / L);
  return { cx: dy * k, cy: -dx * k };
}

/** A label's box, in bond units. */
export interface LabelBox extends Rect {
  /** The atom's own letters, without margin. */
  atom?: Rect;
  /** The H next to them, without margin, and how many hydrogens it stands for. */
  h?: Rect;
  hCount?: number;
  /** Nothing but a charge beside the letters. */
  signOnly?: boolean;
  /** The letter is a round one (O, S, C). */
  round?: boolean;
}
interface Rect { x0: number; y0: number; x1: number; y1: number }

/** Label boxes as measured by the renderer (points) in bond units. */
export function inBonds(b: LabelBox | undefined, L: number): LabelBox | undefined {
  const k = (r: Rect): Rect => ({ x0: r.x0 / L, y0: r.y0 / L, x1: r.x1 / L, y1: r.y1 / L });
  return b && { ...k(b), atom: b.atom && k(b.atom), h: b.h && k(b.h), hCount: b.hCount };
}

const middle = (r: Rect): Pt => ({ x: (r.x0 + r.x1) / 2, y: (r.y0 + r.y1) / 2 });

/**
 * Whether an arrow end sits on the H of its atom's label. Unless chosen, an arrow leaves "OH", "SH" or
 * "NH" from the H when it goes to that side: the electrons of the bond to H, as mechanisms are usually
 * drawn. Groups with more hydrogens (NH2, H2O) use their lone pair, and heads point at the atom.
 */
export function endsOnH(a: Anchor, p: Pt, other: Pt, label: boolean | LabelBox | undefined, start: boolean): boolean {
  if (a.kind !== "atom" || typeof label !== "object" || !label.h) return false;
  if (a.h !== undefined) return a.h;
  const side = Math.sign(middle(label.h).x - p.x), dx = other.x - p.x;
  return start && label.hCount === 1 && dx * side > 0.3 * Math.hypot(dx, other.y - p.y);
}

/** Where an arrow meets one letter of a label: just off its edge toward `toward`, clear of the letters beside it. */
function offLetter(letter: Rect, whole: Rect, round: boolean, toward: Pt): Pt {
  const gap = 0.07, m = middle(letter);
  const dx = toward.x - m.x, dy = toward.y - m.y, l = Math.hypot(dx, dy) || 1, ux = dx / l, uy = dy / l;
  const rx = (letter.x1 - letter.x0) / 2, ry = (letter.y1 - letter.y0) / 2;
  const tx = rx / Math.max(1e-6, Math.abs(ux)), ty = ry / Math.max(1e-6, Math.abs(uy));
  // the label's own box has a margin: only another letter reaches further than this
  const beside = ux < 0 ? letter.x0 - whole.x0 > 0.2 : whole.x1 - letter.x1 > 0.2;
  if (beside && tx <= ty) return { x: m.x, y: uy > 0 ? letter.y1 + gap : letter.y0 - gap };
  const r = round ? 1 / Math.hypot(ux / rx, uy / ry) : Math.min(tx, ty);
  return { x: m.x + ux * (r + gap), y: m.y + uy * (r + gap) };
}

/**
 * Pull an end point off its atom or bond toward the control point, so the arrow doesn't sit on the
 * label. With the label's box (e.g. "OH₂", which reaches far to the right) the end leaves the whole box.
 */
function trimEnd(a: Anchor, p: Pt, toward: Pt, label: boolean | LabelBox): Pt {
  let gap = a.kind === "atom" ? (label ? 0.42 : 0.22) : a.kind === "bond" ? 0.12 : 0;
  if (!gap) return p;
  const dx = toward.x - p.x, dy = toward.y - p.y;
  const L = Math.hypot(dx, dy) || 1;
  const ux = dx / L, uy = dy / L;
  if (a.kind === "atom" && typeof label === "object") {
    // The arrow belongs to the atom's own letter (the N of "HN"), not to its H or charge. Leave that
    // letter's box toward the control point; if that side is covered by the rest of the label, leave
    // from the letter's top or bottom instead, so the arrow never starts over the H.
    const pad = 0.05;
    const hh = (label.y1 - label.y0) / 2;
    const g = { x0: Math.max(label.x0, p.x - hh * 0.8), x1: Math.min(label.x1, p.x + hh * 0.8), y0: label.y0, y1: label.y1 };
    const covered = (ux < 0 && label.x0 < g.x0 - 0.05) || (ux > 0 && label.x1 > g.x1 + 0.05);
    const tx = ux > 1e-6 ? (g.x1 + pad - p.x) / ux : ux < -1e-6 ? (g.x0 - pad - p.x) / ux : Infinity;
    const ty = uy > 1e-6 ? (g.y1 + pad - p.y) / uy : uy < -1e-6 ? (g.y0 - pad - p.y) / uy : Infinity;
    if (covered && tx <= ty) {
      // leave vertically, on the side nearer the control point, slightly toward it
      const up = uy < 0 || (Math.abs(uy) < 1e-6 && toward.y <= p.y);
      return { x: p.x, y: up ? g.y0 - pad : g.y1 + pad };
    }
    const exit = Math.min(tx, ty);
    if (isFinite(exit) && exit > 0) gap = Math.min(Math.max(exit + 0.06, 0.28), L * 0.45);
  }
  return { x: p.x + ux * gap, y: p.y + uy * gap };
}

export function curveGeom(idx: Index, c: CurvedArrow, labelled: (atomId: number) => boolean | LabelBox | undefined = () => true): CurveGeom | null {
  const P = anchorPoint(idx, c.from), Q = anchorPoint(idx, c.to);
  if (!P || !Q) return null;
  const cp = { x: (P.x + Q.x) / 2 + c.cx, y: (P.y + Q.y) / 2 + c.cy };
  const label = (a: Anchor) => (a.kind === "atom" ? labelled(a.id) ?? false : false);
  const from = label(c.from), to = label(c.to);
  let p0 = trimEnd(c.from, P, cp, from);
  let p3 = trimEnd(c.to, Q, cp, to);
  if (c.from.kind === "atom" && typeof from === "object") {
    const a = idx.atom.get(c.from.id)!, onH = endsOnH(c.from, P, Q, from, true);
    if (onH) p0 = offLetter(from.h!, from, false, cp);
    // drawn lone pairs sit around the atom: the arrow stays outside them
    else if (from.atom && !a.lonePairs) p0 = offLetter(from.atom, from, /^[OSCQ]$/.test(a.el), cp);
  }
  if (typeof to === "object" && endsOnH(c.to, Q, P, to, false)) p3 = offLetter(to.h!, to, false, cp);
  // A bond's electrons onto one of its own atoms (or an atom's onto its own bond): a short hop. Trimmed
  // toward the control point, both ends would land next to each other and draw a tight hook. Start on
  // the bond's side instead and finish past the atom, so the arrow reads as a clear arc.
  const hop = (bondEnd: Anchor, atomEnd: Anchor) => {
    if (bondEnd.kind !== "bond" || atomEnd.kind !== "atom") return false;
    const b = idx.bond.get(bondEnd.id);
    return !!b && (b.a === atomEnd.id || b.b === atomEnd.id);
  };
  const fromBond = hop(c.from, c.to), toBond = hop(c.to, c.from);
  if (fromBond || toBond) {
    const M = fromBond ? P : Q, A = fromBond ? Q : P, atomId = (fromBond ? c.to : c.from) as { id: number };
    const L = Math.hypot(A.x - M.x, A.y - M.y) || 1;
    const u = { x: (A.x - M.x) / L, y: (A.y - M.y) / L };
    let n = { x: -u.y, y: u.x };
    if (n.x * (cp.x - M.x) + n.y * (cp.y - M.y) < 0) n = { x: -n.x, y: -n.y };
    const lab = labelled(atomId.id);
    const r = lab ? (typeof lab === "object" ? Math.max(0.42, (lab.y1 - lab.y0) / 2 + 0.12) : 0.42) : 0.24;
    const dx = u.x * 0.55 + n.x * 0.85, dy = u.y * 0.55 + n.y * 0.85, dl = Math.hypot(dx, dy);
    const onBond = { x: M.x + n.x * 0.14, y: M.y + n.y * 0.14 };
    const pastAtom = { x: A.x + (dx / dl) * r, y: A.y + (dy / dl) * r };
    if (fromBond) { p0 = onBond; p3 = pastAtom; } else { p0 = pastAtom; p3 = onBond; }
  }
  // quadratic through cp, raised to a cubic
  const c1 = { x: p0.x + (2 / 3) * (cp.x - p0.x), y: p0.y + (2 / 3) * (cp.y - p0.y) };
  const c2 = { x: p3.x + (2 / 3) * (cp.x - p3.x), y: p3.y + (2 / 3) * (cp.y - p3.y) };
  return { p0, c1, c2, p3, cp };
}

export function bezierAt(g: CurveGeom, t: number): Pt {
  const u = 1 - t;
  return {
    x: u * u * u * g.p0.x + 3 * u * u * t * g.c1.x + 3 * u * t * t * g.c2.x + t * t * t * g.p3.x,
    y: u * u * u * g.p0.y + 3 * u * u * t * g.c1.y + 3 * u * t * t * g.c2.y + t * t * t * g.p3.y,
  };
}

/** Point on the curve where the quadratic's apex is (t = 0.5): where the bend handle is drawn. */
export function curveMid(g: CurveGeom): Pt {
  return bezierAt(g, 0.5);
}

export function curveDistance(g: CurveGeom, p: Pt): number {
  let best = Infinity;
  let prev = g.p0;
  for (let i = 1; i <= 32; i++) {
    const q = bezierAt(g, i / 32);
    const dx = q.x - prev.x, dy = q.y - prev.y;
    const L2 = dx * dx + dy * dy || 1e-9;
    const t = Math.max(0, Math.min(1, ((p.x - prev.x) * dx + (p.y - prev.y) * dy) / L2));
    best = Math.min(best, Math.hypot(p.x - (prev.x + t * dx), p.y - (prev.y + t * dy)));
    prev = q;
  }
  return best;
}

export function arcPoint(a: Arc, ang: number): Pt {
  return { x: a.x + a.r * Math.cos(ang), y: a.y + a.r * Math.sin(ang) };
}

/** Turn an arc's arrow round: the arc itself, and the space before it, stay where they are. */
export function reverseArc(a: Arc): void {
  a.rev = !a.rev || undefined;
}

/**
 * Reversing used to swap the two angles, which drew the rest of the circle instead. Drawings saved
 * like that get their arc back, reversed. Arcs of a cycle always have a0 < a1 otherwise.
 */
export function repairArc(a: Arc): void {
  if (!a.slot || a.a1 >= a.a0) return;
  a.slot.back -= a.a0 - a.a1;
  [a.a0, a.a1] = [a.a1, a.a0];
  reverseArc(a);
}

/** Distance from p to an arc (angles go from a0 to a1 in the positive, clockwise-on-screen sense). */
export function arcDistance(a: Arc, p: Pt): number {
  const ang = Math.atan2(p.y - a.y, p.x - a.x);
  const span = norm(a.a1 - a.a0);
  const rel = norm(ang - a.a0);
  if (rel <= span) return Math.abs(Math.hypot(p.x - a.x, p.y - a.y) - a.r);
  const e0 = arcPoint(a, a.a0), e1 = arcPoint(a, a.a1);
  return Math.min(Math.hypot(p.x - e0.x, p.y - e0.y), Math.hypot(p.x - e1.x, p.y - e1.y));
}

export function norm(a: number): number {
  return ((a % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
}

/** Lay out an n-step catalytic cycle: arcs between n stations on a circle, leaving a gap at each station. */
export function cycleArcs(cx: number, cy: number, r: number, n: number, gapDeg: number, start = -90): Omit<Arc, "id">[] {
  const out: Omit<Arc, "id">[] = [];
  const step = (2 * Math.PI) / n, gap = (gapDeg * Math.PI) / 180;
  for (let i = 0; i < n; i++) {
    const s = (start * Math.PI) / 180 + i * step;
    out.push({ x: cx, y: cy, r, a0: s + gap / 2, a1: s + step - gap / 2, head: true });
  }
  return out;
}

/**
 * Remember each curved arrow relative to the atoms it joins, so it can be put back after the atoms
 * move (clean up): the bend in the arrow's own frame (along / across from→to), which side of its
 * molecule it bulges to, and for a free end the nearest atom it hangs off.
 */
export function rememberCurves(idx: Index, centreOf: (atomId: number) => Pt | null) {
  const out = idx.doc.curves.map((k) => {
    const P = anchorPoint(idx, k.from), Q = anchorPoint(idx, k.to);
    if (!P || !Q) return null;
    const dx = Q.x - P.x, dy = Q.y - P.y, L2 = dx * dx + dy * dy || 1;
    const along = (k.cx * dx + k.cy * dy) / L2, across = (k.cx * -dy + k.cy * dx) / L2;
    const atom = k.from.kind === "atom" ? k.from.id : k.from.kind === "bond" ? idx.bond.get(k.from.id)?.a : k.to.kind === "atom" ? k.to.id : k.to.kind === "bond" ? idx.bond.get(k.to.id)?.a : undefined;
    const cen = atom != null ? centreOf(atom) : null;
    const mid = { x: (P.x + Q.x) / 2, y: (P.y + Q.y) / 2 };
    const outward = cen ? (k.cx * (mid.x - cen.x) + k.cy * (mid.y - cen.y)) >= 0 : null;
    const free = [k.from, k.to].map((e) => {
      if (e.kind !== "point") return null;
      let best: { id: number; ox: number; oy: number } | null = null, bd = 2;
      for (const a of idx.doc.atoms) { const d = Math.hypot(a.x - e.x, a.y - e.y); if (d < bd) { bd = d; best = { id: a.id, ox: e.x - a.x, oy: e.y - a.y }; } }
      return best;
    });
    return { id: k.id, along, across, atom, outward, free };
  });
  return out;
}

export function restoreCurves(idx: Index, saved: ReturnType<typeof rememberCurves>, centreOf: (atomId: number) => Pt | null): void {
  for (const s of saved) {
    if (!s) continue;
    const k = idx.doc.curves.find((c) => c.id === s.id);
    if (!k) continue;
    [k.from, k.to].forEach((e, i) => {
      const f = s.free[i];
      const a = f && idx.atom.get(f.id);
      if (e.kind === "point" && f && a) { e.x = a.x + f.ox; e.y = a.y + f.oy; }
    });
    const P = anchorPoint(idx, k.from), Q = anchorPoint(idx, k.to);
    if (!P || !Q) continue;
    const dx = Q.x - P.x, dy = Q.y - P.y;
    // an arrow squashed nearly flat reads as a line: keep at least a gentle arc
    let across = Math.abs(s.across) < 0.3 ? (s.across < 0 ? -0.45 : 0.45) : s.across;
    k.cx = s.along * dx - across * dy;
    k.cy = s.along * dy + across * dx;
    // the molecule may have been mirrored: keep the arrow bulging away from it if it did before
    const cen = s.atom != null ? centreOf(s.atom) : null;
    if (cen && s.outward !== null) {
      const mid = { x: (P.x + Q.x) / 2, y: (P.y + Q.y) / 2 };
      const outward = k.cx * (mid.x - cen.x) + k.cy * (mid.y - cen.y) >= 0;
      if (outward !== s.outward) {
        across = -across;
        k.cx = s.along * dx - across * dy;
        k.cy = s.along * dy + across * dx;
      }
    }
  }
}

/**
 * Re-bend curved arrows so they don't run over bonds, atom labels or each other: each arrow tries
 * both sides and a few bulge sizes, and keeps the clearest. With `only`, just those arrows move.
 */
export function routeCurves(doc: Doc, idx: Index, only?: Set<number>): void {
  const labelled = (id: number) => {
    const a = idx.atom.get(id);
    return !!a && (!!a.label || a.el !== "C" || !!a.charge);
  };
  const segs = doc.bonds.map((b) => ({ b, p: idx.atom.get(b.a)!, q: idx.atom.get(b.b)! })).filter((s) => s.p && s.q);
  const segDist = (p: Pt, a: Pt, b: Pt) => {
    const dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy || 1e-9;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2));
    return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
  };
  const ends = (a: Anchor): number[] => {
    if (a.kind === "atom") return [a.id];
    if (a.kind === "bond") { const b = idx.bond.get(a.id); return b ? [b.a, b.b] : []; }
    return [];
  };
  const done: Pt[][] = [];
  const sample = (g: CurveGeom) => Array.from({ length: 41 }, (_, i) => ({ t: i / 40, p: bezierAt(g, i / 40) }));
  for (const c of doc.curves) {
    if (only && !only.has(c.id)) {
      const g = curveGeom(idx, c, labelled);
      if (g) done.push(sample(g).map((s) => s.p));
      continue;
    }
    const endAtoms = new Set([...ends(c.from), ...ends(c.to)]);
    const anchorBonds = new Set([c.from, c.to].filter((a) => a.kind === "bond").map((a) => a.id));
    const P = anchorPoint(idx, c.from), Q = anchorPoint(idx, c.to);
    if (!P || !Q) continue;
    const score = (cx: number, cy: number) => {
      const g = curveGeom(idx, { ...c, cx, cy }, labelled);
      if (!g) return Infinity;
      let s = 0;
      for (const { t, p } of sample(g)) {
        if (t < 0.04) continue;
        for (const { b, p: a, q } of segs) {
          if (anchorBonds.has(b.id)) continue;
          const d = segDist(p, a, q);
          // bonds of the end atoms are allowed near the ends, but not under the arc or its head
          if (endAtoms.has(b.a) || endAtoms.has(b.b)) { if (t > 0.1 && d < 0.12) s += 1; }
          else if (d < 0.2) s += b.style === "hbond" ? 0.4 : 1;
        }
        for (const a of doc.atoms) {
          if (endAtoms.has(a.id)) continue;
          if (Math.hypot(p.x - a.x, p.y - a.y) < (labelled(a.id) ? 0.42 : 0.18)) s += 2;
        }
        for (const other of done) for (const q of other) if (Math.hypot(p.x - q.x, p.y - q.y) < 0.2) { s += 0.5; break; }
      }
      // an arc that folds back on itself (a hook) reads badly
      if (Math.hypot(g.p3.x - g.p0.x, g.p3.y - g.p0.y) < 0.25) s += 3;
      return s;
    };
    const base = Math.hypot(c.cx, c.cy) || 0.5;
    const L = Math.hypot(Q.x - P.x, Q.y - P.y) || 1;
    const n = { x: -(Q.y - P.y) / L, y: (Q.x - P.x) / L };
    const same = (c.cx * n.x + c.cy * n.y) >= 0 ? 1 : -1;
    let best = { cx: c.cx, cy: c.cy, s: score(c.cx, c.cy) };
    if (best.s > 0) {
      const mags = [base, base * 1.35, base * 1.8, base * 0.7, 0.5, 0.7, 0.95, 1.25];
      for (const side of [same, -same]) for (const m of mags) {
        if (m > Math.max(base * 2.4, 1.6)) continue;
        const cx = n.x * side * m, cy = n.y * side * m;
        // small preference for the original side and size
        const sc = score(cx, cy) + (side !== same ? 0.3 : 0) + Math.abs(m - base) * 0.2;
        if (sc < best.s) best = { cx, cy, s: sc };
      }
    }
    c.cx = best.cx; c.cy = best.cy;
    const g = curveGeom(idx, c, labelled);
    if (g) done.push(sample(g).map((s) => s.p));
  }
}
