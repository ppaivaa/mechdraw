import type { Atom, Doc } from "./types";
import { Index } from "./doc";

export interface Pt {
  x: number;
  y: number;
}

export const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
export const angleOf = (from: Pt, to: Pt) => Math.atan2(to.y - from.y, to.x - from.x);
export const polar = (o: Pt, ang: number, r = 1): Pt => ({ x: o.x + Math.cos(ang) * r, y: o.y + Math.sin(ang) * r });
const norm = (a: number) => ((a % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);

export function snapAngle(a: number, stepDeg = 15): number {
  const s = (stepDeg * Math.PI) / 180;
  return Math.round(a / s) * s;
}

/** Best direction for a new bond from `atom`: the middle of the widest gap between its bonds. */
export function freeDirection(idx: Index, atom: Atom): number {
  const nb = idx.neighbors(atom.id).map((n) => angleOf(atom, n));
  if (nb.length === 0) return -Math.PI / 6; // up-right, like ChemDraw
  if (nb.length === 1) {
    // continue a zig-zag: 120° from the existing bond, on the side away from its own neighbours
    const n = idx.neighbors(atom.id)[0];
    const a0 = nb[0];
    const c1 = a0 + (2 * Math.PI) / 3, c2 = a0 - (2 * Math.PI) / 3;
    const nn = idx.neighbors(n.id).filter((x) => x.id !== atom.id);
    if (nn.length) {
      const away = angleOf(nn[0], n);
      const score = (c: number) => Math.cos(c - away);
      return score(c1) > score(c2) ? c1 : c2;
    }
    return Math.abs(Math.sin(c1)) < Math.abs(Math.sin(c2)) || Math.sin(c1) < 0 ? c1 : c2;
  }
  const sorted = nb.map(norm).sort((a, b) => a - b);
  let best = 0, bestGap = -1;
  for (let i = 0; i < sorted.length; i++) {
    const a = sorted[i], b = i + 1 < sorted.length ? sorted[i + 1] : sorted[0] + 2 * Math.PI;
    if (b - a > bestGap) {
      bestGap = b - a;
      best = (a + b) / 2;
    }
  }
  return best;
}

/** Vertices of a regular ring of n atoms sharing edge p->q, built on the side of `side` (+1 left/-1 right). */
export function ringOnEdge(p: Pt, q: Pt, n: number, side: number): Pt[] {
  const L = dist(p, q);
  const R = L / (2 * Math.sin(Math.PI / n));
  const mid = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
  const a = angleOf(p, q);
  const apothem = R * Math.cos(Math.PI / n);
  const c = polar(mid, a - (side * Math.PI) / 2, apothem);
  const start = angleOf(c, p);
  const step = (2 * Math.PI) / n;
  const dir = angleNorm(angleOf(c, q) - start) < Math.PI ? 1 : -1;
  const pts: Pt[] = [];
  for (let i = 0; i < n; i++) pts.push(polar(c, start + dir * i * step, R));
  return pts;
}
function angleNorm(a: number) {
  return norm(a);
}

/** Ring of n atoms centred at c with a flat bottom edge, bond length L. */
export function ringAt(c: Pt, n: number, L = 1, rot = 0): Pt[] {
  const R = L / (2 * Math.sin(Math.PI / n));
  const start = Math.PI / 2 + Math.PI / n + rot;
  return Array.from({ length: n }, (_, i) => polar(c, start + (i * 2 * Math.PI) / n, R));
}

/** Zig-zag chain from `start` toward `toward`: n bonds of length 1 at ±30° about the drag direction. */
export function zigzag(start: Pt, toward: Pt, firstUp?: boolean): Pt[] {
  const d = dist(start, toward);
  const n = Math.max(1, Math.round(d / Math.cos(Math.PI / 6)));
  const base = snapAngle(angleOf(start, toward), 30);
  const up = firstUp ?? true;
  const pts: Pt[] = [start];
  let cur = start;
  for (let i = 0; i < n; i++) {
    const sign = (i % 2 === 0) === up ? -1 : 1;
    cur = polar(cur, base + (sign * Math.PI) / 6, 1);
    pts.push(cur);
  }
  return pts;
}

/** Centroid of the atoms with the given ids. */
export function centroid(doc: Doc, ids: Iterable<number>): Pt {
  const set = new Set(ids);
  let x = 0, y = 0, n = 0;
  for (const a of doc.atoms) if (set.has(a.id)) { x += a.x; y += a.y; n++; }
  return n ? { x: x / n, y: y / n } : { x: 0, y: 0 };
}

export function segDist(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const L2 = dx * dx + dy * dy || 1e-9;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

export function pointInPolygon(p: Pt, poly: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}
