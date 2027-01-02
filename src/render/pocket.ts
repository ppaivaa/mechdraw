import type { Arrow, Doc } from "../model/types";
import type { Index } from "../model/doc";
import { segDist, type Pt } from "../model/geometry";
import type { LabelBox } from "./curves";

// Active-site pocket: an outline moulded around atoms, kept as points in the unit square of its box so
// it moves, resizes and flips like any other shape.

/** A closed outline (bond units) about `margin` from the given atoms, bridging the gaps between molecules. */
export function pocketOutline(idx: Index, ids: Iterable<number>, margin = 0.9, labels?: Map<number, LabelBox>): Pt[] {
  const keep = new Set(ids), segs: [Pt, Pt][] = [];
  for (const id of keep) {
    const a = idx.atom.get(id);
    if (!a) continue;
    const b = labels?.get(id);
    if (b) segs.push([{ x: b.x0 + 0.2, y: (b.y0 + b.y1) / 2 }, { x: b.x1 - 0.2, y: (b.y0 + b.y1) / 2 }]);
    else segs.push([a, a]);
  }
  for (const b of idx.doc.bonds) if (keep.has(b.a) && keep.has(b.b)) segs.push([idx.atom.get(b.a)!, idx.atom.get(b.b)!]);
  if (!segs.length) return [];
  const far = (p: Pt) => { let d = Infinity; for (const [a, b] of segs) d = Math.min(d, a === b ? Math.hypot(p.x - a.x, p.y - a.y) : segDist(p, a, b)); return d; };
  const xs = segs.flat().map((p) => p.x), ys = segs.flat().map((p) => p.y);
  // swell by margin + c and shrink back by c: fills the hollows and joins what is close. Larger until it is one piece
  for (let c = 3.2; ; c *= 1.5) {
    const R = margin + c, pad = R + 0.8, x0 = Math.min(...xs) - pad, y0 = Math.min(...ys) - pad;
    const W = Math.max(...xs) + pad - x0, H = Math.max(...ys) + pad - y0, h = Math.max(0.2, Math.max(W, H) / 150);
    const outer = contours(x0, y0, W, H, h, (p) => far(p) - R);
    if (outer.length > 1 && c < 60) continue;
    const rim = outer[0];
    const gap = (p: Pt) => { let d = Infinity; for (let i = 0; i < rim.length; i++) d = Math.min(d, segDist(p, rim[i], rim[(i + 1) % rim.length])); return d; };
    const inner = contours(x0, y0, W, H, h, (p) => { const f = far(p); return f > R ? 1 : f < margin ? -1 : c - gap(p); });
    // joined while swollen, but the neck closed again when shrunk back
    if (inner.length > 1 && c < 60) continue;
    return resample(inner[0] ?? rim, 0.7);
  }
}

/** Closed level lines f = 0 on a grid, longest first. */
function contours(x0: number, y0: number, W: number, H: number, h: number, f: (p: Pt) => number): Pt[][] {
  const nx = Math.ceil(W / h) + 1, ny = Math.ceil(H / h) + 1, v = new Float64Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) v[j * nx + i] = f({ x: x0 + i * h, y: y0 + j * h }) || 1e-9;
  // points on grid edges, keyed by edge; each cell joins two (or four) of them
  const at = new Map<number, Pt>(), link = new Map<number, number[]>();
  const edge = (i: number, j: number, down: boolean) => {
    const k = (j * nx + i) * 2 + (down ? 1 : 0);
    if (!at.has(k)) {
      const a = v[j * nx + i], b = down ? v[(j + 1) * nx + i] : v[j * nx + i + 1], t = a / (a - b);
      at.set(k, { x: x0 + (i + (down ? 0 : t)) * h, y: y0 + (j + (down ? t : 0)) * h });
    }
    return k;
  };
  const join = (a: number, b: number) => { (link.get(a) ?? link.set(a, []).get(a)!).push(b); (link.get(b) ?? link.set(b, []).get(b)!).push(a); };
  for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const s = [v[j * nx + i], v[j * nx + i + 1], v[(j + 1) * nx + i + 1], v[(j + 1) * nx + i]].map((q) => q < 0);
    const e: number[] = [];
    if (s[0] !== s[1]) e.push(edge(i, j, false));
    if (s[1] !== s[2]) e.push(edge(i + 1, j, true));
    if (s[2] !== s[3]) e.push(edge(i, j + 1, false));
    if (s[3] !== s[0]) e.push(edge(i, j, true));
    for (let q = 0; q + 1 < e.length; q += 2) join(e[q], e[q + 1]);
  }
  const seen = new Set<number>(), out: Pt[][] = [];
  for (const k of at.keys()) {
    if (seen.has(k)) continue;
    const loop: Pt[] = [];
    for (let c: number | undefined = k; c !== undefined; c = link.get(c)?.find((q) => !seen.has(q))) { seen.add(c); loop.push(at.get(c)!); }
    if (loop.length > 3) out.push(loop);
  }
  const box = (l: Pt[]) => { const X = l.map((p) => p.x), Y = l.map((p) => p.y); return { x0: Math.min(...X), x1: Math.max(...X), y0: Math.min(...Y), y1: Math.max(...Y) }; };
  const area = (l: Pt[]) => { const b = box(l); return (b.x1 - b.x0) * (b.y1 - b.y0); };
  out.sort((a, b) => area(b) - area(a));
  // a hole inside a piece is not a piece
  return out.filter((l, i) => { const b = box(l); return !out.slice(0, i).some((o) => { const q = box(o); return q.x0 < b.x0 && q.x1 > b.x1 && q.y0 < b.y0 && q.y1 > b.y1; }); });
}

/** Evenly spaced points along a closed line, slightly smoothed. */
function resample(pts: Pt[], step: number): Pt[] {
  const len = pts.map((p, i) => { const q = pts[(i + 1) % pts.length]; return Math.hypot(q.x - p.x, q.y - p.y); }), total = len.reduce((s, x) => s + x, 0);
  const n = Math.max(12, Math.min(160, Math.round(total / step))), out: Pt[] = [];
  let i = 0, done = 0;
  for (let k = 0; k < n; k++) {
    const want = (total * k) / n;
    while (i < pts.length - 1 && done + len[i] < want) done += len[i++];
    const t = len[i] ? (want - done) / len[i] : 0, a = pts[i], b = pts[(i + 1) % pts.length];
    out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  }
  return out.map((p, j) => { const a = out[(j + n - 1) % n], b = out[(j + 1) % n]; return { x: p.x * 0.5 + (a.x + b.x) * 0.25, y: p.y * 0.5 + (a.y + b.y) * 0.25 }; });
}

/** Put an outline (bond units) into a shape's box. */
export function setOutline(a: Arrow, pts: Pt[]): void {
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  a.x1 = Math.min(...xs); a.y1 = Math.min(...ys); a.x2 = Math.max(...xs); a.y2 = Math.max(...ys);
  const w = a.x2 - a.x1 || 1, h = a.y2 - a.y1 || 1, r = (n: number) => Math.round(n * 1e4) / 1e4;
  a.pts = pts.map((p) => [r((p.x - a.x1) / w), r((p.y - a.y1) / h)]);
}
export const outlineOf = (a: Arrow): Pt[] => (a.pts ?? []).map(([x, y]) => ({ x: a.x1 + (a.x2 - a.x1) * x, y: a.y1 + (a.y2 - a.y1) * y }));

/** The smooth closed line through the points, as Bézier segments (handle, handle, end). */
export function smoothLoop(p: Pt[]): { start: Pt; segs: [Pt, Pt, Pt][] } {
  const n = p.length, at = (i: number) => p[((i % n) + n) % n];
  return {
    start: p[0],
    segs: p.map((_, i) => {
      const a = at(i - 1), b = at(i), c = at(i + 1), d = at(i + 2);
      return [{ x: b.x + (c.x - a.x) / 6, y: b.y + (c.y - a.y) / 6 }, { x: c.x - (d.x - b.x) / 6, y: c.y - (d.y - b.y) / 6 }, c];
    }),
  };
}

export const outlineDistance = (a: Arrow, p: Pt): number => {
  const o = outlineOf(a);
  return o.length ? Math.min(...o.map((q, i) => segDist(p, q, o[(i + 1) % o.length]))) : Infinity;
};
export const inOutline = (a: Arrow, p: Pt): boolean => {
  const o = outlineOf(a);
  let on = false;
  o.forEach((q, i) => { const r = o[(i + 1) % o.length]; if (q.y > p.y !== r.y > p.y && p.x < ((r.x - q.x) * (p.y - q.y)) / (r.y - q.y) + q.x) on = !on; });
  return on;
};
/** Atoms inside the pocket: what it is fitted to again. */
export const atomsInside = (doc: Doc, a: Arrow): number[] => doc.atoms.filter((t) => inOutline(a, t)).map((t) => t.id);
