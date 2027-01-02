// From a picture to black strokes: threshold, connected pieces, thinned centre lines.

export interface Grey {
  w: number;
  h: number;
  /** 0 = ink, 255 = paper. */
  px: Uint8Array;
}

export interface Piece {
  x0: number;
  y0: number;
  /** Exclusive. */
  x1: number;
  y1: number;
  /** Pixel indices. */
  at: number[];
}

/** RGBA to ink on paper. Coloured letters (yellow S, red O) count as ink; white on dark is turned round. */
export function toGrey(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number): Grey {
  const n = w * h, rgb = new Uint8Array(n * 3);
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) { const a = rgba[i * 4 + 3] / 255; rgb[i * 3 + c] = rgba[i * 4 + c] * a + 255 * (1 - a); }
  const edge: number[] = [];
  const lum = (i: number) => (rgb[i * 3] + rgb[i * 3 + 1] + rgb[i * 3 + 2]) / 3;
  for (let x = 0; x < w; x++) edge.push(lum(x), lum((h - 1) * w + x));
  for (let y = 0; y < h; y++) edge.push(lum(y * w), lum(y * w + w - 1));
  const dark = edge.sort((a, b) => a - b)[edge.length >> 1] < 110;
  const px = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const [r, g, b] = [rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]];
    px[i] = dark ? 255 - Math.max(r, g, b) : Math.min(r, g, b);
  }
  return { w, h, px };
}

/** Otsu's threshold, kept between the extremes that thin grey lines need. */
function threshold(g: Grey): number {
  const hist = new Float64Array(256);
  for (const v of g.px) hist[v]++;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let wB = 0, sB = 0, best = 0, t = 128;
  const n = g.px.length;
  for (let i = 0; i < 256; i++) {
    wB += hist[i];
    if (!wB || wB === n) continue;
    sB += i * hist[i];
    const d = sB / wB - (sum - sB) / (n - wB), v = wB * (n - wB) * d * d;
    if (v > best) { best = v; t = i; }
  }
  return Math.min(190, Math.max(90, t + 10));
}

/** Typical line width in pixels: the commonest short run of ink, across and down. */
function strokeWidth(g: Grey, t: number): number {
  const runs = new Map<number, number>();
  const scan = (n: number, m: number, at: (i: number, j: number) => number) => {
    for (let i = 0; i < n; i++) for (let j = 0, r = 0; j <= m; j++) {
      // part-inked pixels count for their share, so a thin grey line still has a width
      const v = j < m ? g.px[at(i, j)] : 255;
      if (v < t) r++;
      else if (r) { runs.set(r, (runs.get(r) ?? 0) + 1); r = 0; }
    }
  };
  scan(g.h, g.w, (i, j) => i * g.w + j);
  scan(g.w, g.h, (i, j) => j * g.w + i);
  const sorted = [...runs].sort((a, b) => b[1] - a[1]);
  if (!sorted.length) return 1;
  // centre of mass around the commonest run
  const m = sorted[0][0], near = sorted.filter(([r]) => Math.abs(r - m) <= 1);
  return near.reduce((s, [r, n]) => s + r * n, 0) / near.reduce((s, [, n]) => s + n, 0);
}

function resize(g: Grey, k: number): Grey {
  const w = Math.max(1, Math.round(g.w * k)), h = Math.max(1, Math.round(g.h * k)), px = new Uint8Array(w * h);
  const cx = (i: number) => Math.min(g.w - 1, Math.max(0, i)), cy = (i: number) => Math.min(g.h - 1, Math.max(0, i));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (k >= 1) {
      const sx = (x + 0.5) / k - 0.5, sy = (y + 0.5) / k - 0.5, fx = Math.floor(sx), fy = Math.floor(sy), ax = sx - fx, ay = sy - fy;
      const p = (i: number, j: number) => g.px[cy(j) * g.w + cx(i)];
      px[y * w + x] = (p(fx, fy) * (1 - ax) + p(fx + 1, fy) * ax) * (1 - ay) + (p(fx, fy + 1) * (1 - ax) + p(fx + 1, fy + 1) * ax) * ay;
    } else {
      let s = 0, n = 0;
      for (let j = Math.floor(y / k); j < Math.min(g.h, (y + 1) / k); j++) for (let i = Math.floor(x / k); i < Math.min(g.w, (x + 1) / k); i++) { s += g.px[j * g.w + i]; n++; }
      px[y * w + x] = n ? s / n : 255;
    }
  }
  return { w, h, px };
}

export interface Ink {
  w: number;
  h: number;
  on: Uint8Array;
  /** Line width in these pixels. */
  stroke: number;
  /** Pixels here per pixel of the picture. */
  scale: number;
}

/** Black and white at a size where lines are about four pixels wide. */
export function toInk(g: Grey): Ink {
  let t = threshold(g);
  const s0 = strokeWidth(g, t);
  // thick lines are left alone: shrinking would close the gap inside double bonds
  let k = s0 > 9 ? 8 / s0 : s0 >= 4 ? 1 : Math.min(4, 4 / s0);
  // very large pictures are not enlarged past what can be handled quickly
  k = Math.min(k, Math.sqrt(9e6 / (g.w * g.h)));
  const r = Math.abs(k - 1) < 0.15 ? g : resize(g, k);
  if (r === g) k = 1;
  t = threshold(r);
  const on = new Uint8Array(r.w * r.h);
  for (let i = 0; i < on.length; i++) on[i] = r.px[i] < t ? 1 : 0;
  // a white frame, so that neighbours can be looked up without checks
  for (let x = 0; x < r.w; x++) on[x] = on[(r.h - 1) * r.w + x] = 0;
  for (let y = 0; y < r.h; y++) on[y * r.w] = on[y * r.w + r.w - 1] = 0;
  return { w: r.w, h: r.h, on, stroke: Math.max(1.5, strokeWidth(r, t)), scale: k };
}

export function pieces(ink: Ink): Piece[] {
  const { w, on } = ink, seen = new Uint8Array(on.length), out: Piece[] = [];
  const nb = [-w - 1, -w, -w + 1, -1, 1, w - 1, w, w + 1];
  for (let i = 0; i < on.length; i++) {
    if (!on[i] || seen[i]) continue;
    const at = [i];
    seen[i] = 1;
    for (let k = 0; k < at.length; k++) for (const d of nb) { const j = at[k] + d; if (on[j] && !seen[j]) { seen[j] = 1; at.push(j); } }
    let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
    for (const p of at) { const x = p % w, y = (p / w) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (at.length >= 4) out.push({ x0, y0, x1: x1 + 1, y1: y1 + 1, at });
  }
  return out;
}

/** Distance from each ink pixel to the paper, in pixels (chamfer 3–4). */
export function depth(ink: Ink): Float32Array {
  const { w, h, on } = ink, d = new Float32Array(on.length);
  for (let i = 0; i < d.length; i++) d[i] = on[i] ? 1e6 : 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; if (on[i]) d[i] = Math.min(d[i], d[i - 1] + 1, d[i - w] + 1, d[i - w - 1] + 1.33, d[i - w + 1] + 1.33); }
  for (let y = h - 2; y > 0; y--) for (let x = w - 2; x > 0; x--) { const i = y * w + x; if (on[i]) d[i] = Math.min(d[i], d[i + 1] + 1, d[i + w] + 1, d[i + w + 1] + 1.33, d[i + w - 1] + 1.33); }
  return d;
}

/** Centre lines, one pixel wide (Guo and Hall, which keeps slanting lines two pixels wide whole). */
export function thin(ink: Ink): Uint8Array {
  const { w } = ink, on = ink.on.slice();
  let live: number[] = [];
  for (let i = 0; i < on.length; i++) if (on[i]) live.push(i);
  for (let still = 0, step = 0; still < 2; step = 1 - step) {
    const gone: number[] = [];
    for (const i of live) {
      const n = on[i - w], ne = on[i - w + 1], e = on[i + 1], se = on[i + w + 1], s = on[i + w], sw = on[i + w - 1], o = on[i - 1], no = on[i - w - 1];
      const c = (n ^ 1) * (ne | e) + (e ^ 1) * (se | s) + (s ^ 1) * (sw | o) + (o ^ 1) * (no | n);
      if (c !== 1) continue;
      const k = Math.min((no | n) + (ne | e) + (se | s) + (sw | o), (n | ne) + (e | se) + (s | sw) + (o | no));
      if (k < 2 || k > 3 || (step ? (n | ne | (se ^ 1)) & e : (s | sw | (no ^ 1)) & o)) continue;
      gone.push(i);
    }
    if (!gone.length) { still++; continue; }
    still = 0;
    for (const i of gone) on[i] = 0;
    live = live.filter((i) => on[i]);
  }
  return on;
}

export interface Pt { x: number; y: number }

/** A straight stretch of a centre line; r0 and r1 are the half-widths of the ink near its ends. */
export interface Seg { a: Pt; b: Pt; r0: number; r1: number; piece: number }

const gap = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
export const toLine = (p: Pt, a: Pt, b: Pt) => { const l = gap(a, b); return l < 1e-6 ? gap(p, a) : Math.abs((b.x - a.x) * (a.y - p.y) - (a.x - p.x) * (b.y - a.y)) / l; };

function simplify(pts: Pt[], eps: number): Pt[] {
  if (pts.length < 3) return pts;
  let k = 0, best = eps;
  for (let i = 1; i < pts.length - 1; i++) { const d = toLine(pts[i], pts[0], pts[pts.length - 1]); if (d > best) { best = d; k = i; } }
  return k ? [...simplify(pts.slice(0, k + 1), eps).slice(0, -1), ...simplify(pts.slice(k), eps)] : [pts[0], pts[pts.length - 1]];
}

/** A thinned corner comes out cut off: put it back where the two long strokes beside it would meet. */
function sharpen(pts: Pt[], stroke: number, closed: boolean): Pt[] {
  let p = closed ? pts.slice(0, -1) : pts.slice();
  const min = 3.2 * stroke;
  // points that turned out to lie on the line between their neighbours
  for (let i = closed ? 0 : 1; i < (closed ? p.length : p.length - 1) && p.length > 3;) {
    const n = p.length, a = p[(i + n - 1) % n], c = p[(i + 1) % n];
    if (gap(a, c) > gap(p[i], a) && gap(a, c) > gap(p[i], c) && toLine(p[i], a, c) < 0.85 * stroke) p.splice(i, 1); else i++;
  }
  for (let again = true; again && p.length > 3;) {
    again = false;
    const n = p.length, at = (i: number) => p[((i % n) + n) % n];
    for (let i = closed ? 0 : 1; i < (closed ? n : n - 2); i++) {
      const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
      if (gap(b, c) > min || gap(a, b) < min || gap(c, d) < min) continue;
      const [ux, uy, vx, vy] = [b.x - a.x, b.y - a.y, d.x - c.x, d.y - c.y], det = ux * vy - uy * vx;
      if (Math.abs(det) < 0.3 * gap(a, b) * gap(c, d)) continue;
      const t = ((c.x - b.x) * vy - (c.y - b.y) * vx) / det, x = { x: b.x + ux * t, y: b.y + uy * t };
      if (gap(x, b) > min || gap(x, c) > min) continue;
      const j = (i + 1) % n;
      p[i] = x;
      p = p.filter((_, k) => k !== j);
      again = true;
      break;
    }
  }
  return closed ? [...p, p[0]] : p;
}

/** Follow the centre line of one piece and cut it into straight stretches. Also gives closed loops as point lists. */
export function trace(ink: Ink, skeleton: Uint8Array, deep: Float32Array, piece: Piece, index: number): { segs: Seg[]; loops: Pt[][] } {
  const { w, stroke } = ink;
  const ring = [-w, -w + 1, 1, w + 1, w, w - 1, -1, -w - 1], order = [-w, 1, w, -1, -w + 1, w + 1, w - 1, -w - 1];
  const px = piece.at.filter((i) => skeleton[i]), pt = (i: number): Pt => ({ x: (i % w) + 0.5, y: ((i / w) | 0) + 0.5 });
  const turns = (i: number) => { let n = 0; for (let k = 0; k < 8; k++) if (!skeleton[i + ring[k]] && skeleton[i + ring[(k + 1) % 8]]) n++; return n; };
  // ends and junctions; neighbouring junction pixels are one junction
  const node = new Map<number, number>(), centres: Pt[] = [], deg: number[] = [];
  for (const i of px) {
    if (turns(i) === 2 || node.has(i)) continue;
    const at = [i];
    node.set(i, centres.length);
    for (let k = 0; k < at.length; k++) for (const d of ring) { const j = at[k] + d; if (skeleton[j] && !node.has(j) && turns(j) > 2 && turns(i) > 2) { node.set(j, centres.length); at.push(j); } }
    const ps = at.map(pt);
    centres.push({ x: ps.reduce((s, p) => s + p.x, 0) / ps.length, y: ps.reduce((s, p) => s + p.y, 0) / ps.length });
    deg.push(0);
  }
  const used = new Set<number>(), paths: { from: number; to: number; pts: number[] }[] = [];
  for (const [start, n] of node) for (const d of order) {
    let i = start + d;
    if (!skeleton[i] || used.has(i) || (node.has(i) && (node.get(i) === n))) continue;
    if (node.has(i)) { if (start < i) paths.push({ from: n, to: node.get(i)!, pts: [] }); continue; }
    const pts = [i];
    used.add(i);
    for (;;) {
      const ends = order.map((e) => i + e).filter((j) => skeleton[j] && node.has(j) && (pts.length > 2 || node.get(j) !== n));
      if (ends.length) { paths.push({ from: n, to: node.get(ends[0])!, pts }); break; }
      const next = order.map((e) => i + e).find((j) => skeleton[j] && !used.has(j) && !node.has(j));
      if (next === undefined) { paths.push({ from: n, to: -1, pts }); break; }
      i = next; used.add(i); pts.push(i);
    }
  }
  const loops: Pt[][] = [];
  for (const s of px) {
    if (used.has(s) || node.has(s)) continue;
    const pts = [s];
    used.add(s);
    for (let i = s;;) {
      const next = order.map((e) => i + e).find((j) => skeleton[j] && !used.has(j) && !node.has(j));
      if (next === undefined) break;
      i = next; used.add(i); pts.push(i);
    }
    if (pts.length > 3 * stroke) loops.push(pts.map(pt));
  }
  for (const p of paths) { deg[p.from]++; if (p.to >= 0) deg[p.to]++; }
  const at = (p: Pt) => deep[Math.floor(p.y) * w + Math.floor(p.x)] || stroke / 2;
  const segs: Seg[] = [];
  const cut = (pts: Pt[], closed = false) => {
    const s = sharpen(simplify(pts, stroke * 0.85), stroke, closed);
    // the centre line of a wide end bends into one of its corners
    for (const end of closed ? [] : [0, 1]) {
      if (s.length < 3) break;
      const q = end ? s[s.length - 1] : s[0], v = end ? s[s.length - 2] : s[1];
      if (at(v) > 1.05 * stroke && gap(q, v) < 2.2 * at(v)) { if (end) s.pop(); else s.shift(); }
    }
    for (let i = 1; i < s.length; i++) {
      const a = s[i - 1], b = s[i], on = (t: number) => { const q = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }; return Math.max(...[-1, 0, 1].flatMap((u) => [-1, 0, 1].map((v) => at({ x: q.x + u, y: q.y + v })))); };
      segs.push({ a, b, r0: on(0.22), r1: on(0.78), piece: index });
    }
  };
  for (const p of paths) {
    const pts = [centres[p.from], ...p.pts.map(pt), ...(p.to >= 0 ? [centres[p.to]] : [])];
    const len = p.pts.length, free = p.to < 0 || deg[p.from] === 1 || deg[p.to] === 1, joined = p.to >= 0 && (deg[p.from] > 1 || deg[p.to] > 1);
    // the centre line of a wide end forks into its corners: those twigs are not strokes
    const wide = Math.max(at(centres[p.from]), p.to >= 0 ? at(centres[p.to]) : 0);
    if (free && joined && len < Math.max(wide * (wide > 0.9 * stroke ? 2.8 : 1.9), stroke * 0.9)) continue;
    cut(pts);
  }
  for (const l of loops) {
    // start at a corner: the point farthest from the middle
    const c = { x: l.reduce((s, p) => s + p.x, 0) / l.length, y: l.reduce((s, p) => s + p.y, 0) / l.length };
    const k = l.reduce((m, p, i) => (gap(p, c) > gap(l[m], c) ? i : m), 0), r = [...l.slice(k), ...l.slice(0, k)];
    const far = r.reduce((m, p, i) => (gap(p, r[0]) > gap(r[m], r[0]) ? i : m), 0);
    const s = simplify(r.slice(0, far + 1), stroke * 0.85);
    cut([...s, ...simplify([...r.slice(far), r[0]], stroke * 0.85).slice(1)], true);
  }
  return { segs, loops };
}
