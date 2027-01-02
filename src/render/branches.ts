// Side branches of a reaction arrow or a cycle arc: a reagent sweeping in, a by-product peeling off.

import type { Arc, Arrow, StyleSpec } from "../model/types";
import type { Pt } from "../model/geometry";
import { arcPoint, norm } from "./curves";

/** One branch, in bond units: it runs between `on` (on the main arrow) and `far`, bent toward `ctrl`. */
export interface Branch {
  kind: "in" | "out";
  on: Pt;
  ctrl: Pt;
  far: Pt;
  /** Unit vector from the main arrow to the face the branch is on. */
  n: Pt;
}

function branch(kind: "in" | "out", on: Pt, t: Pt, n: Pt, size: number): Branch {
  // in comes from behind, out leaves ahead; both hug the main arrow before turning away
  const s = kind === "in" ? -1 : 1;
  return {
    kind, on, n,
    ctrl: { x: on.x + s * t.x * size * 0.75, y: on.y + s * t.y * size * 0.75 },
    far: { x: on.x + s * t.x * size + n.x * size * 0.8, y: on.y + s * t.y * size + n.y * size * 0.8 },
  };
}

/** Branches of a straight arrow: in from above and out below, unless flipped. */
export function arrowBranches(a: Arrow): Branch[] {
  if (!a.side || a.kind === "shape") return [];
  const len = Math.hypot(a.x2 - a.x1, a.y2 - a.y1) || 1;
  const t = { x: (a.x2 - a.x1) / len, y: (a.y2 - a.y1) / len }, f = a.sideFlip ? -1 : 1;
  const m = { x: (a.x1 + a.x2) / 2, y: (a.y1 + a.y2) / 2 }, off = a.side === "both" ? len * 0.14 : 0;
  const size = Math.min(len * 0.35, 1.1);
  const out: Branch[] = [];
  if (a.side !== "out") out.push(branch("in", { x: m.x - t.x * off, y: m.y - t.y * off }, t, { x: t.y * f, y: -t.x * f }, size));
  if (a.side !== "in") out.push(branch("out", { x: m.x + t.x * off, y: m.y + t.y * off }, t, { x: -t.y * f, y: t.x * f }, size));
  return out;
}

/**
 * Branches of a cycle arc. A single one is outside the circle; in + out sit on opposite faces of the
 * arc, in from outside and out toward the inside. `sideFlip` swaps the faces.
 */
export function arcBranches(a: Arc): Branch[] {
  if (!a.side) return [];
  const span = norm(a.a1 - a.a0), both = a.side === "both", f = a.sideFlip ? -1 : 1;
  const size = Math.min(a.r * span * 0.3, 1.6);
  const at = (kind: "in" | "out", where: number, face: number) => {
    const t = a.a0 + span * (a.rev ? 1 - where : where), c = Math.cos(t), s = Math.sin(t);
    return branch(kind, arcPoint(a, t), a.rev ? { x: s, y: -c } : { x: -s, y: c }, { x: c * face, y: s * face }, size);
  };
  const out: Branch[] = [];
  if (a.side !== "out") out.push(at("in", both ? 0.4 : 0.45, f));
  if (a.side !== "in") out.push(at("out", both ? 0.5 : 0.45, both ? -f : f));
  return out;
}

/** The two ways of a forked arrow: a shared stem, then a curve to each head. The first ends on the left of the direction of travel. */
export function forkPaths(a: Arrow): { p0: Pt; split: Pt; c1: Pt; c2: Pt; p3: Pt; t: Pt }[] {
  const len = Math.hypot(a.x2 - a.x1, a.y2 - a.y1) || 1, t = { x: (a.x2 - a.x1) / len, y: (a.y2 - a.y1) / len };
  const go = (d: number, n: number): Pt => ({ x: a.x1 + t.x * d * len + t.y * n * len, y: a.y1 + t.y * d * len - t.x * n * len });
  const off = a.bend ?? 0.25;
  return [off, -off].map((n) => ({ p0: go(0, 0), split: go(0.35, 0), c1: go(0.62, 0), c2: go(0.6, n), p3: go(1, n), t }));
}

/** Line width and head length of the branches, in points. */
export function branchStroke(st: StyleSpec, a: Arc | Arrow): { w: number; hl: number } {
  if ("r" in a) { const w = Math.max(st.arrowWidth * 1.5, (a.w ?? st.arrowWidth * 5) * 0.4); return { w, hl: w * 5 }; }
  return { w: st.arrowWidth * (a.s ?? 1) * (a.w ?? 1), hl: st.arrowHead * (a.s ?? 1) };
}
