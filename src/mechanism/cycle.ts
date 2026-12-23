// Geometry of a catalytic cycle: how large the circle must be, where each species sits on it and
// where the arcs start and end, worked out from the space every species really takes (labels,
// residue names and caption included).

import type { Pt } from "../model/geometry";

export interface Box { x0: number; y0: number; x1: number; y1: number }

export const hits = (a: Box, b: Box, pad = 0) => a.x0 < b.x1 + pad && b.x0 < a.x1 + pad && a.y0 < b.y1 + pad && b.y0 < a.y1 + pad;
const inside = (p: Pt, b: Box, pad: number) => p.x > b.x0 - pad && p.x < b.x1 + pad && p.y > b.y0 - pad && p.y < b.y1 + pad;

export interface CycleLayout {
  r: number;
  /** Angle of each species on the circle, clockwise from the top one. */
  angles: number[];
  /** Arc from species i to the next one, clear of both. */
  arcs: { a0: number; a1: number }[];
  /** Space taken by each species, around the circle's centre. */
  boxes: Box[];
}

/**
 * Place species of the given sizes (bond units) clockwise around a circle, the first at the top.
 * The circle is the smallest one where every arc is at least `minArc` long, no two species come
 * close, and a disc of radius `core` in the middle stays free. The arcs come out equally long, so
 * a wide species gets more of the circle than a narrow one.
 */
export function layoutCycle(sizes: { w: number; h: number }[], opts: { minArc?: number; core?: number; pad?: number; minR?: number; r?: number } = {}): CycleLayout {
  const n = sizes.length;
  const minArc = opts.minArc ?? 4, core = opts.core ?? 2, pad = opts.pad ?? 0.6;
  const at = (r: number, t: number): Pt => ({ x: r * Math.cos(t), y: r * Math.sin(t) });
  const boxAt = (i: number, r: number, t: number): Box => {
    const c = at(r, t), { w, h } = sizes[i];
    return { x0: c.x - w / 2, y0: c.y - h / 2, x1: c.x + w / 2, y1: c.y + h / 2 };
  };
  /** How far the circle has to travel from species i before it is clear of it. */
  const leave = (i: number, r: number, t: number, dir: 1 | -1) => {
    const b = boxAt(i, r, t), step = 0.15 / r;
    let d = 0;
    while (d < Math.PI && inside(at(r, t + dir * d), b, pad)) d += step;
    return d;
  };
  const solve = (r: number): CycleLayout => {
    let angles = sizes.map((_, i) => -Math.PI / 2 + (i * 2 * Math.PI) / n);
    for (let iter = 0; iter < 25; iter++) {
      const fwd = angles.map((t, i) => leave(i, r, t, 1)), back = angles.map((t, i) => leave(i, r, t, -1));
      const free = (2 * Math.PI - fwd.reduce((s, x) => s + x, 0) - back.reduce((s, x) => s + x, 0)) / n;
      const next = [angles[0]];
      for (let i = 1; i < n; i++) next.push(next[i - 1] + fwd[i - 1] + free + back[i]);
      // half steps: how much room a species needs depends on where it sits
      angles = angles.map((t, i) => t + (next[i] - t) * 0.5);
    }
    const arcs = angles.map((t, i) => {
      const j = (i + 1) % n, end = j === 0 ? angles[0] + 2 * Math.PI : angles[j];
      return { a0: t + leave(i, r, t, 1), a1: end - leave(j, r, end, -1) };
    });
    return { r, angles, arcs, boxes: angles.map((t, i) => boxAt(i, r, t)) };
  };
  if (opts.r) return solve(opts.r);
  let best = solve(opts.minR ?? 4);
  for (let r = opts.minR ?? 4; r < 200; r += 0.5) {
    best = solve(r);
    const long = best.arcs.every((a) => (a.a1 - a.a0) * r >= minArc);
    const apart = best.boxes.every((b, i) => best.boxes.every((c, j) => j <= i || !hits(b, c, 1)));
    const open = best.boxes.every((b) => Math.hypot(Math.max(b.x0, -b.x1, 0), Math.max(b.y0, -b.y1, 0)) >= core);
    if (long && apart && open) break;
  }
  return best;
}
