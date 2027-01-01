import { emptyDoc, addAtom, addBond, newId } from "../model/doc";
import type { Atom, BondStyle, Doc } from "../model/types";
import { interpretLabel } from "../chem/labels";
import { kekulise } from "../chem/rdkit";
import { depth, pieces, thin, toGrey, toInk, toLine, trace, type Ink, type Piece, type Pt, type Seg } from "./raster";
import { readLetter, splitLetters, type Guess } from "./letters";

// Reads a printed 2D structure (lines and letters, dark on light or the reverse) back into atoms and
// bonds. Everything runs on this computer. It is made for clean figures; what it is unsure of is
// listed in `doubts`, and the result always has to be compared with the picture.

export interface Reading {
  doc: Doc;
  /** What should be looked at first; `at` is the spot in the picture, in its own pixels. */
  doubts: { text: string; at?: Pt; atom?: number }[];
  /** Picture pixels per bond length. */
  bond: number;
}

interface Letter { p: Piece; guesses: Guess[]; cx: number; cy: number }
interface Word { letters: Letter[]; text: string; score: number; x0: number; y0: number; x1: number; y1: number; bonds: number; atom?: Atom; main?: number }
interface Line { a: Pt; b: Pt; order: number; style: BondStyle; loose: number; narrowUnknown?: boolean }

const gap = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
const mid = (a: Pt, b: Pt): Pt => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const len = (s: { a: Pt; b: Pt }) => gap(s.a, s.b);
const median = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1];
/** Angle between two lines, 0–90°. */
function slant(s: { a: Pt; b: Pt }, t: { a: Pt; b: Pt }): number {
  const c = Math.abs((s.b.x - s.a.x) * (t.b.x - t.a.x) + (s.b.y - s.a.y) * (t.b.y - t.a.y)) / (len(s) * len(t) || 1);
  return (Math.acos(Math.min(1, c)) * 180) / Math.PI;
}

/** Whether a closed line is an ellipse standing upright. */
function rounded(loop: Pt[], tol: number): boolean {
  const xs = loop.map((p) => p.x), ys = loop.map((p) => p.y), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const off = loop.map((p) => Math.hypot((p.x - (x0 + x1) / 2) / ((x1 - x0) / 2 || 1), (p.y - (y0 + y1) / 2) / ((y1 - y0) / 2 || 1)) - 1);
  const m = off.reduce((a, b) => a + b, 0) / off.length;
  return Math.sqrt(off.reduce((a, b) => a + (b - m) ** 2, 0) / off.length) < tol;
}

/** The straight line that best runs through a piece, and how thick the piece is across it. */
function axis(ink: Ink, p: Piece): { a: Pt; b: Pt; c: Pt; length: number; across: number; thick: number } {
  const n = p.at.length;
  let mx = 0, my = 0;
  for (const i of p.at) { mx += i % ink.w; my += (i / ink.w) | 0; }
  mx /= n; my /= n;
  let xx = 0, yy = 0, xy = 0;
  for (const i of p.at) { const x = (i % ink.w) - mx, y = ((i / ink.w) | 0) - my; xx += x * x; yy += y * y; xy += x * y; }
  const t = Math.atan2(2 * xy, xx - yy) / 2, ux = Math.cos(t), uy = Math.sin(t);
  let l0 = 0, l1 = 0, q0 = 0, q1 = 0;
  for (const i of p.at) {
    const x = (i % ink.w) - mx, y = ((i / ink.w) | 0) - my, l = x * ux + y * uy, q = y * ux - x * uy;
    if (l < l0) l0 = l; if (l > l1) l1 = l; if (q < q0) q0 = q; if (q > q1) q1 = q;
  }
  const c = { x: mx + 0.5, y: my + 0.5 };
  return { a: { x: c.x + l0 * ux, y: c.y + l0 * uy }, b: { x: c.x + l1 * ux, y: c.y + l1 * uy }, c, length: l1 - l0 + 1, across: q1 - q0 + 1, thick: n / (l1 - l0 + 1) };
}

export function recognise(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number): Reading {
  return read(toInk(toGrey(rgba, width, height)), []);
}

const STICKY = new Set("NOSHFPBC");

interface Box { x0: number; y0: number; x1: number; y1: number }

/**
 * Letters that a bond runs into: slide a frame of the letters' size along the short strokes of a piece
 * and see whether what is in it reads as a letter, with little ink crossing the frame.
 */
function stuck(ink: Ink, all: Piece[], skip: (k: number) => boolean, segsOf: (k: number) => Seg[], caps: number[], B: number): Box[] {
  const { w, h, on, stroke: s } = ink, found: (Box & { score: number })[] = [];
  // enough for a page of structures, and never a long wait on a photograph
  let tries = 20000;
  const sum = new Uint32Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) for (let x = 0, r = 0; x < w; x++) { r += on[y * w + x]; sum[(y + 1) * (w + 1) + x + 1] = sum[y * (w + 1) + x + 1] + r; }
  const count = (x0: number, y0: number, x1: number, y1: number) => {
    x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(w, x1); y1 = Math.min(h, y1);
    return x1 <= x0 || y1 <= y0 ? 0 : sum[y1 * (w + 1) + x1] - sum[y0 * (w + 1) + x1] - sum[y1 * (w + 1) + x0] + sum[y0 * (w + 1) + x0];
  };
  all.forEach((p, k) => {
    if (skip(k) || Math.max(p.x1 - p.x0, p.y1 - p.y0) < caps[0]) return;
    const short = segsOf(k).filter((g) => len(g) < 0.66 * B), seen = new Set<number>();
    if (short.length < 2) return;
    for (const cap of caps) for (const g of short) {
      const c = mid(g.a, g.b), reach = 0.55 * cap, H = Math.round(cap);
      for (let y = Math.round(c.y - reach - H / 2); y <= c.y + reach - H / 2; y++) for (let x = Math.round(c.x - reach - cap * 0.4); x <= c.x + reach - cap * 0.4; x++) {
        const key = (y * w + x) * 64 + caps.indexOf(cap);
        if (x < 0 || y < 0 || seen.has(key)) continue;
        seen.add(key);
        // the frame starts where ink starts
        if (!count(x, y, x + 1, y + H) || !count(x, y, x + Math.round(cap * 1.1), y + 1) || count(x - 2, y, x - 1, y + H) > 2.4 * s) continue;
        for (let W = Math.round(cap * 0.55); W <= cap * 1.1; W++) {
          const X = x + W, Y = y + H;
          if (!count(X - 1, y, X, Y) || !count(x, Y - 1, X, Y) || !count(x, y, X, y + 1)) continue;
          const over = count(X + 1, y, X + 2, Y) + count(x - 2, y, x - 1, Y) + count(x, y - 2, X, y - 1) + count(x, Y + 1, X, Y + 2);
          if (over > 5.5 * s || count(X + 1, y, X + 2, Y) > 2.4 * s) continue;
          if (--tries < 0) return;
          const at: number[] = [];
          for (let j = y; j < Y; j++) for (let i = x; i < X; i++) if (on[j * w + i]) at.push(j * w + i);
          const r = readLetter(ink, { x0: x, y0: y, x1: X, y1: Y, at }, (ch) => STICKY.has(ch), cap)[0];
          if (r && r.score > 0.84) found.push({ x0: x, y0: y, x1: X, y1: Y, score: r.score - (0.02 * over) / s });
        }
      }
    }
  });
  const out: Box[] = [];
  for (const f of found.sort((a, b) => b.score - a.score)) if (!out.some((o) => f.x0 < o.x1 && o.x0 < f.x1 && f.y0 < o.y1 && o.y0 < f.y1)) out.push(f);
  return out;
}

function read(ink: Ink, loose: Box[]): Reading {
  const s = ink.stroke;
  // letters already told apart from the bonds that touch them
  const lifted: Piece[] = loose.map((b) => {
    const at: number[] = [];
    for (let y = b.y0 - 1; y <= b.y1; y++) for (let x = b.x0 - 1; x <= b.x1; x++) { const i = y * ink.w + x; if (ink.on[i]) { if (x >= b.x0 && x < b.x1 && y >= b.y0 && y < b.y1) at.push(i); ink.on[i] = 0; } }
    return { ...b, at };
  });
  const all = pieces(ink);
  const doubts: Reading["doubts"] = [], doc = emptyDoc();
  const out = (p: Pt): Pt => ({ x: p.x / ink.scale, y: p.y / ink.scale });
  const doubt = (text: string, p?: Pt, atom?: number) => doubts.push({ text, at: p && out(p), atom });
  const none = (text = "No structure found in this picture."): Reading => ({ doc, doubts: [{ text }], bond: 1 });
  if (!all.length) return none();
  // a photograph or a page of text, not a line drawing: looking for letters in it would take minutes
  if (all.reduce((t, p) => t + p.at.length, 0) > 0.3 * ink.on.length) return none("This does not look like a line drawing.");
  if (all.length > 2500) return none("There is too much in this picture. Draw a frame around one structure.");

  const skeleton = thin(ink), deep = depth(ink);
  const ax = all.map((p) => axis(ink, p));
  const traced = new Map<number, ReturnType<typeof trace>>();
  const traceOf = (k: number) => { let t = traced.get(k); if (!t) traced.set(k, (t = trace(ink, skeleton, deep, all[k], k))); return t; };
  const size = (p: Piece) => Math.max(p.x1 - p.x0, p.y1 - p.y0);
  const isLine = (k: number) => ax[k].across < 2.3 * s && ax[k].length > 1.6 * ax[k].across;

  // --- the bond length: strokes of large pieces that meet other strokes at both ends ---
  const joined: number[] = [], free: number[] = [];
  // letters are out of it: round ones without a long straight stroke, others when they read well
  const letterish = (k: number) => {
    const p = all[k], h = p.y1 - p.y0;
    if (h > 26 * s || isLine(k)) return false;
    const g = readLetter(ink, p)[0], loop = traceOf(k).loops[0];
    // a small ring of bonds looks like an O, but its outline has corners
    if (g && /[OQD0]/.test(g.ch) && loop) return g.score > 0.7 && rounded(loop, 0.08);
    return !!g && g.score > 0.78;
  };
  all.forEach((p, k) => {
    if (size(p) < 7 * s || letterish(k)) return;
    const { segs } = traceOf(k), met = (q: Pt, me: Seg) => segs.some((t) => t !== me && (gap(t.a, q) < s || gap(t.b, q) < s));
    for (const g of segs) if (len(g) > 6 * s) (met(g.a, g) && met(g.b, g) ? joined : free).push(len(g));
  });
  // in a small alkyne the longest line is two bonds: its neighbours show how long one is
  const strokes = all.flatMap((_, k) => (isLine(k) ? [ax[k]] : []));
  for (const g of strokes) for (const t of strokes) {
    const r = t.length / g.length;
    if (r > 0.2 && r < 0.72 && slant(g, t) < 6 && toLine(t.c, g.a, g.b) < 6 * s && gap(t.c, g.c) < 0.5 * g.length) { const i = free.findIndex((f) => Math.abs(f - g.length) < 2 * s); if (i >= 0) free[i] = t.length * 1.1; }
  }
  free.sort((a, b) => a - b);
  const lines = all.flatMap((_, k) => (isLine(k) ? [ax[k].length] : [])).sort((a, b) => a - b);
  let B = joined.length >= 3 ? median(joined) : free.length ? Math.max(free.length < 7 ? Math.min(free[free.length - 1], 2.2 * median(free)) : free[Math.floor(free.length * 0.8)], joined.length ? median(joined) : 0) : lines.length ? lines[Math.floor(lines.length * 0.7)] * 1.4 : 0;

  // --- hashed wedges and dashed bonds: rows of short strokes ---
  const used = new Set<number>(), bonds: Line[] = [];
  const small = B ? all.flatMap((_, k) => (size(all[k]) < 0.6 * B && ax[k].thick < 2 * s && (isLine(k) || size(all[k]) < 3 * s) ? [k] : [])) : [];
  const rows: number[][] = [];
  {
    const seen = new Set<number>();
    for (const k0 of small) {
      if (seen.has(k0)) continue;
      const g = [k0];
      seen.add(k0);
      for (let i = 0; i < g.length; i++) for (const k of small) {
        if (seen.has(k) || gap(ax[g[i]].c, ax[k].c) > 0.32 * B) continue;
        const firm = ax[g[i]].length > 2.5 * s && ax[k].length > 2.5 * s;
        if (firm && slant(ax[g[i]], ax[k]) > 18) continue;
        seen.add(k); g.push(k);
      }
      if (g.length >= 3) rows.push(g);
    }
  }
  for (const g of rows) {
    const cs = g.map((k) => ax[k].c);
    let [a, b] = [cs[0], cs[0]];
    for (const p of cs) for (const q of cs) if (gap(p, q) > gap(a, b)) { a = p; b = q; }
    const L = gap(a, b);
    if (L < 0.3 * B || L > 1.6 * B || cs.some((c) => toLine(c, a, b) > 0.09 * B)) continue;
    const long = g.reduce((m, k) => (ax[k].length > ax[m].length ? k : m)), tilt = slant(ax[long], { a, b });
    const u = { x: (b.x - a.x) / L, y: (b.y - a.y) / L }, step = L / (g.length - 1) / 2;
    if (tilt > 60 && ax[long].length > 2 * s) {
      const along = (k: number) => (ax[k].c.x - a.x) * u.x + (ax[k].c.y - a.y) * u.y, sorted = [...g].sort((p, q) => along(p) - along(q));
      const half = sorted.length >> 1, mean = (v: number[]) => v.reduce((t, k) => t + ax[k].length, 0) / v.length;
      const m0 = mean(sorted.slice(0, half)), m1 = mean(sorted.slice(-half));
      const p = { x: a.x - u.x * step, y: a.y - u.y * step }, q = { x: b.x + u.x * step, y: b.y + u.y * step };
      bonds.push({ a: m0 <= m1 ? p : q, b: m0 <= m1 ? q : p, order: 1, style: "hash", loose: 0.34, narrowUnknown: Math.abs(m0 - m1) < 0.12 * Math.max(m0, m1) });
    } else if (tilt < 30 || ax[long].length <= 3 * s) {
      bonds.push({ a, b, order: 0, style: "hbond", loose: 0.45 });
    } else continue;
    for (const k of g) used.add(k);
  }

  // --- letters ---
  const maxLetter = B ? Math.min((joined.length < 3 ? 1.2 : 0.95) * B, 26 * s) : 30 * s;
  const sure: { k: number; cap: number }[] = [];
  const loopy = (k: number) => size(all[k]) > 0.75 * B && traceOf(k).loops.length > 0 && !letterish(k) && all[k].at.length < 3.6 * size(all[k]) * s;
  const mayRead = (k: number) => {
    const p = all[k], w = p.x1 - p.x0, h = p.y1 - p.y0;
    if (used.has(k) || isLine(k) || h > maxLetter || w > 2.6 * maxLetter || size(p) < 2.5 * s || loopy(k)) return false;
    // a solid wedge on its own: thick and long
    let d = 0;
    for (const i of p.at) if (deep[i] > d) d = deep[i];
    if (d > 1.35 * s && ax[k].length > 2.2 * ax[k].across) return false;
    // strokes as long as bonds
    return (readLetter(ink, p)[0]?.score ?? 0) > 0.86 || !(B && traceOf(k).segs.length <= 5 && traceOf(k).segs.some((g) => len(g) > 0.72 * B));
  };
  all.forEach((_, k) => {
    if (!mayRead(k)) return;
    const g = readLetter(ink, all[k])[0], h = all[k].y1 - all[k].y0;
    if (!g || g.score < 0.72 || h < 4 * s && h < 9) return;
    if (/[CNOHSFPBIcosp]/.test(g.ch)) sure.push({ k, cap: h });
  });
  for (const p of lifted) sure.push({ k: -1, cap: p.y1 - p.y0 });
  // subscripts read as letters are smaller: take the commonest size from the larger half
  const caps = sure.map((x) => x.cap).sort((a, b) => a - b);
  const cap = caps.length ? caps.reduce((m, c) => { const n = (q: number) => caps.filter((v) => Math.abs(v - q) < 0.1 * q).length * (q > 0.8 * caps[caps.length - 1] ? 1.5 : 1); return n(c) >= n(m) ? c : m; }, caps[0]) : B ? 0.45 * B : 12 * s;
  if (!B) B = cap * 2.2;
  // every bond ends at a letter: the strokes are shorter than the bonds
  if (caps.length && joined.length < 3) B = Math.max(B, 1.9 * cap);

  // letters that only touch each other
  const whole = (p: Piece) => { const q = splitLetters(ink, p, cap); return q.length > 1 && q.every((x) => (readLetter(ink, x)[0]?.score ?? 0) > 0.75); };
  if (!loose.length) {
    const boxes = stuck(ink, all, (k) => used.has(k) || isLine(k) || (mayRead(k) && ((readLetter(ink, all[k])[0]?.score ?? 0) > 0.6 || whole(all[k]))), (k) => traceOf(k).segs, caps.length ? [cap * 0.86, cap * 0.93, cap] : [0.38, 0.44, 0.5, 0.56].map((q) => q * B), B);
    if (boxes.length) return read(ink, boxes);
  }

  const letters: Letter[] = [];
  const add = (p: Piece, allowed?: (c: string) => boolean) => { letters.push({ p, guesses: readLetter(ink, p, allowed, cap), cx: (p.x0 + p.x1) / 2, cy: (p.y0 + p.y1) / 2 }); };
  const tall = (p: Piece) => p.y1 - p.y0;
  for (const p of lifted) add(p);
  all.forEach((p, k) => {
    if (!mayRead(k) || tall(p) > 1.45 * cap || tall(p) < 0.3 * cap) return;
    const parts = splitLetters(ink, p, cap);
    if (parts.length === 1 && (readLetter(ink, p, undefined, tall(p) > 0.86 * cap ? cap : undefined)[0]?.score ?? 0) < 0.45) return;
    for (const q of parts) add(q);
    used.add(k);
  });
  // thin strokes beside letters: l, I, 1 and the minus sign
  const beside = (p: Piece, l: Letter) => {
    const dx = Math.max(l.p.x0 - p.x1, p.x0 - l.p.x1);
    return dx < 0.4 * cap && dx > -0.15 * cap;
  };
  for (let round = 0; round < 2; round++) all.forEach((p, k) => {
    if (used.has(k) || !isLine(k)) return;
    const h = tall(p), w = p.x1 - p.x0;
    if (h > 2.5 * w && h < 1.3 * cap && h > 0.45 * cap) {
      const near = letters.find((l) => beside(p, l) && Math.abs(l.p.y1 - p.y1) < 0.55 * cap && Math.min(l.p.y1, p.y1) - Math.max(l.p.y0, p.y0) > 0.15 * cap && (h > 0.85 * cap ? Math.abs(l.p.y1 - p.y1) < 0.2 * cap || tall(l.p) < 0.85 * cap : p.y1 > l.p.y1));
      if (!near) return;
      // the dot of an i
      const dot = all.findIndex((q, j) => j !== k && !used.has(j) && size(q) < 0.35 * cap && Math.abs(q.x0 + q.x1 - p.x0 - p.x1) < 0.2 * cap && p.y0 - q.y1 > 0 && p.y0 - q.y1 < 0.35 * cap);
      if (dot >= 0) used.add(dot);
      letters.push({ p, cx: (p.x0 + p.x1) / 2, cy: (p.y0 + p.y1) / 2, guesses: dot >= 0 ? [{ ch: "i", score: 0.95 }] : h < 0.85 * cap ? [{ ch: "1", score: 0.8 }] : [{ ch: "l", score: 0.9 }, { ch: "I", score: 0.7 }] });
      used.add(k);
    } else if (w > 1.8 * h && h < 1.6 * s && w < 0.85 * cap && w > 0.18 * cap) {
      if (!letters.some((l) => p.x0 - l.p.x1 < 0.4 * cap && p.x0 - l.p.x1 > -0.25 * cap && (p.y0 + p.y1) / 2 < l.p.y0 + 0.45 * tall(l.p) && p.y1 > l.p.y0 - 0.55 * cap)) return;
      letters.push({ p, cx: (p.x0 + p.x1) / 2, cy: (p.y0 + p.y1) / 2, guesses: [{ ch: "-", score: 0.9 }] });
      used.add(k);
    }
  });

  // an upright stroke that a bond points at from the side is iodine
  all.forEach((p, k) => {
    if (used.has(k) || !isLine(k) || Math.abs(tall(p) - cap) > 0.18 * cap || p.x1 - p.x0 > 1.6 * s || tall(p) > 0.62 * B) return;
    if (all.some((_, j) => j !== k && !used.has(j) && (isLine(j) ? [ax[j]] : traceOf(j).segs).some((g) => len(g) > 0.5 * cap && slant(g, ax[k]) < 12 && toLine(ax[k].c, g.a, g.b) < 0.3 * B && gap(mid(g.a, g.b), ax[k].c) < 0.5 * B))) return;
    const c = ax[k].c, hit = all.some((_, j) => j !== k && !used.has(j) && size(all[j]) > 0.4 * B && (isLine(j) ? [ax[j]] : traceOf(j).segs).some((g) => [[g.a, g.b], [g.b, g.a]].some(([e, o]) => {
      const L = gap(e, o), d = gap(e, c), ahead = ((e.x - o.x) * (c.x - e.x) + (e.y - o.y) * (c.y - e.y)) / L;
      return L > 0.35 * B && d < 0.4 * B && d > 0.7 * s && ahead > 0.8 * d && Math.abs(e.x - o.x) > 0.3 * L;
    })));
    if (hit) { letters.push({ p, cx: c.x, cy: c.y, guesses: [{ ch: "I", score: 0.8 }] }); used.add(k); }
  });

  // --- words ---
  const words: Word[] = [], left = new Set(letters);
  for (const l0 of [...letters].sort((a, b) => a.p.x0 - b.p.x0)) {
    if (!left.delete(l0)) continue;
    const ls = [l0];
    for (;;) {
      const e = ls[ls.length - 1];
      const next = [...left].filter((l) => {
        const dx = l.p.x0 - e.p.x1, over = Math.min(l.p.y1, e.p.y1) - Math.max(l.p.y0, e.p.y0), sign = /[-+]/.test(l.guesses[0]?.ch ?? "");
        const big = [...ls].reverse().find((x) => tall(x.p) > 0.85 * cap) ?? e;
        const inLine = Math.min(l.p.y1, big.p.y1) - Math.max(l.p.y0, big.p.y0);
        // a capital starts a new word unless it stands on the same line
        if (tall(l.p) > 0.85 * cap && tall(big.p) > 0.85 * cap && Math.abs(l.p.y1 - big.p.y1) > 0.22 * cap) return false;
        return dx < 0.42 * cap && dx > -0.3 * cap && l.cx > e.cx && (over > 0.25 * Math.min(tall(l.p), tall(e.p)) || (tall(l.p) < 0.85 * cap && l.p.y1 > big.p.y1 && l.p.y0 < big.p.y1 + 0.05 * cap) || inLine > 0.25 * tall(l.p) || (sign && l.cy < e.cy && e.p.y0 - l.p.y1 < 0.3 * cap));
      }).sort((a, b) => a.p.x0 - b.p.x0)[0];
      if (!next) break;
      left.delete(next); ls.push(next);
    }
    words.push(readWord(ink, ls, cap));
  }
  // N above or below its H
  for (const h of [...words]) {
    if (!/^H\d?$/.test(h.text)) continue;
    const n = words.find((w) => w !== h && /^([NOSPB]|Si|Se)[+]?$/.test(w.text) && Math.abs(w.letters[0].cx - h.letters[0].cx) < 0.45 * cap && Math.max(w.y0 - h.y1, h.y0 - w.y1) < 0.6 * cap && Math.max(w.y0 - h.y1, h.y0 - w.y1) > -0.2 * cap);
    if (!n) continue;
    n.text = n.text.replace(/^([A-Z][a-z]?)/, `$1${h.text}`);
    n.x0 = Math.min(n.x0, h.x0); n.x1 = Math.max(n.x1, h.x1); n.y0 = Math.min(n.y0, h.y0); n.y1 = Math.max(n.y1, h.y1);
    n.letters.push(...h.letters); n.main = 0;
    words.splice(words.indexOf(h), 1);
  }

  // a charge above or beside its letter
  for (const q of [...words]) {
    if (!/^\d?[-+]$/.test(q.text)) continue;
    const c = { x: (q.x0 + q.x1) / 2, y: (q.y0 + q.y1) / 2 };
    const near = words.filter((w) => w !== q && /[A-Za-z0-9]$/.test(w.text)).map((w) => ({ w, d: Math.min(...w.letters.filter((l) => tall(l.p) > 0.85 * cap).map((l) => gap(c, { x: l.cx, y: l.p.y0 }))) })).sort((a, b) => a.d - b.d)[0];
    if (!near || near.d > 0.75 * cap) continue;
    near.w.text += q.text;
    words.splice(words.indexOf(q), 1);
  }

  // --- bonds: everything that is left ---
  let segs: Seg[] = [];
  const circles: { c: Pt; r: number }[] = [];
  all.forEach((p, k) => {
    if (used.has(k)) return;
    if (isLine(k)) {
      if (ax[k].length > 0.1 * B) segs.push({ a: ax[k].a, b: ax[k].b, r0: s / 2, r1: s / 2, piece: k });
      return;
    }
    if (size(p) < 0.3 * B) return;
    const t = traceOf(k);
    const loop = t.loops.find((l) => l.length > 2 * B);
    if (loop) {
      const c = { x: (p.x0 + p.x1) / 2, y: (p.y0 + p.y1) / 2 }, rs = loop.map((q) => gap(q, c)), m = rs.reduce((x, y) => x + y, 0) / rs.length;
      if (rs.every((r) => Math.abs(r - m) < 0.07 * m)) { circles.push({ c, r: m }); return; }
    }
    segs.push(...t.segs);
  });
  // arrows and rules: long strokes of their own
  const shared = (q: Pt, me: Seg, r: number) => segs.filter((t) => t !== me && (gap(t.a, q) < r || gap(t.b, q) < r)).length;
  const partners = (g: Seg, pool: Seg[]) => pool.filter((t) => {
    if (t === g || slant(g, t) > (len(t) < 0.3 * B ? 20 : 10)) return false;
    const d = toLine(mid(t.a, t.b), g.a, g.b), L = len(g), on = (p: Pt) => ((p.x - g.a.x) * (g.b.x - g.a.x) + (p.y - g.a.y) * (g.b.y - g.a.y)) / L / L;
    const [u, v] = [on(t.a), on(t.b)].sort((a, b) => a - b), over = Math.min(1, v) - Math.max(0, u);
    return d > 1.02 * s && d < 0.34 * B && over * L > 0.6 * len(t) && (len(t) > 0.33 * B || (len(t) > 0.1 * B && len(t) > 0.7 * L && d < 0.25 * B)) && len(t) < L * 1.05;
  });
  segs = segs.flatMap((g) => {
    if (len(g) < 1.35 * B) return [g];
    if (!partners(g, segs).length) {
      if (len(g) > 1.9 * B && !shared(g.a, g, 0.1 * B) && !shared(g.b, g, 0.1 * B)) { doubt("A long line or an arrow was left out.", mid(g.a, g.b)); return []; }
      return [g];
    }
    // a straight run of bonds (alkyne, allene, nitrile): the lines beside it show where the multiple one is
    const L = len(g), on = (p: Pt) => ((p.x - g.a.x) * (g.b.x - g.a.x) + (p.y - g.a.y) * (g.b.y - g.a.y)) / L;
    const at = (t: number): Pt => ({ x: g.a.x + ((g.b.x - g.a.x) * t) / L, y: g.a.y + ((g.b.y - g.a.y) * t) / L });
    const cuts = [0, L];
    for (const t of partners(g, segs)) {
      const c = on(mid(t.a, t.b)), half = Math.min(0.5 * B, 0.62 * len(t));
      for (const q of [c - half, c + half]) if (cuts.every((x) => Math.abs(x - q) > 0.3 * B)) cuts.push(q);
    }
    cuts.sort((x, y) => x - y);
    return cuts.slice(1).map((c, i) => ({ ...g, a: at(cuts[i]), b: at(c) }));
  });
  {
    const gone = new Set<Seg>();
    const side = (g: Seg, t: Seg) => Math.sign((g.b.x - g.a.x) * (mid(t.a, t.b).y - g.a.y) - (g.b.y - g.a.y) * (mid(t.a, t.b).x - g.a.x));
    const doubles: { g: Seg; order: number }[] = [];
    const pool = () => segs.filter((t) => !gone.has(t));
    // triple first: a stroke with one on each side
    for (const g of [...segs].sort((a, b) => len(b) - len(a))) {
      if (gone.has(g) || len(g) < 0.4 * B) continue;
      // three equal strokes: the others may be a touch longer than the middle one
      const ps = pool().filter((t) => partners(g, [t]).length || (len(t) < len(g) * 1.2 && partners(t, [g]).length)), l = ps.filter((t) => side(g, t) < 0), r = ps.filter((t) => side(g, t) > 0);
      if (!l.length || !r.length || [...l, ...r].some((t) => len(t) > 1.12 * len(g))) continue;
      const d = (t: Seg) => toLine(mid(t.a, t.b), g.a, g.b);
      if (Math.abs(d(l[0]) - d(r[0])) > 0.6 * Math.max(d(l[0]), d(r[0]))) continue;
      for (const t of [...l, ...r]) gone.add(t);
      gone.add(g); doubles.push({ g, order: 3 });
    }
    for (const g of [...segs].sort((a, b) => len(b) - len(a))) {
      if (gone.has(g) || len(g) < 0.1 * B) continue;
      const t = partners(g, pool()).sort((a, b) => toLine(mid(a.a, a.b), g.a, g.b) - toLine(mid(b.a, b.b), g.a, g.b))[0];
      if (!t) continue;
      gone.add(g); gone.add(t);
      let line: Seg = g;
      const ends = (q: Seg) => shared(q.a, q, 0.09 * B) + shared(q.b, q, 0.09 * B);
      const eg = ends(g), et = ends(t);
      if (len(t) > 0.86 * len(g) && et >= eg) {
        const flip = gap(g.a, t.a) > gap(g.a, t.b);
        line = et > eg ? t : { ...g, a: mid(g.a, flip ? t.b : t.a), b: mid(g.b, flip ? t.a : t.b) };
      }
      doubles.push({ g: line, order: 2 });
    }
    for (const g of pool()) {
      const [lo, hi] = [Math.min(g.r0, g.r1), Math.max(g.r0, g.r1)];
      const wedge = len(g) > 0.35 * B && hi > 0.85 * s && hi > 1.45 * lo;
      if (wedge) bonds.push({ a: g.r0 < g.r1 ? g.a : g.b, b: g.r0 < g.r1 ? g.b : g.a, order: 1, style: "wedge", loose: 0.3 });
      else bonds.push({ a: g.a, b: g.b, order: 1, style: len(g) > 0.4 * B && lo > 0.95 * s ? "bold" : "plain", loose: 0.2 });
    }
    for (const { g, order } of doubles) bonds.push({ a: g.a, b: g.b, order, style: "plain", loose: 0.22 });
  }

  // --- join ends to letters, then to each other ---
  interface End { p: Pt; other: Pt; loose: number; word?: Word; letter?: Letter; group?: number; length: number }
  const ends: End[] = bonds.flatMap((b) => [{ p: b.a, other: b.b, loose: b.loose, length: len(b) }, { p: b.b, other: b.a, loose: b.loose, length: len(b) }]);
  for (const e of ends) {
    const meets = ends.filter((f) => f !== e && f.p !== e.other && gap(f.p, e.p) < 0.07 * B && f.length > 0.25 * B).length;
    if (meets) continue;
    const u = { x: (e.p.x - e.other.x) / e.length, y: (e.p.y - e.other.y) / e.length };
    // run on along the bond until it meets a word; short bonds are drawn at a less certain angle
    const wide = (e.length < 0.3 * B ? 0.38 : 0.28) * cap;
    let best = Infinity;
    for (const w of words) for (let t = -0.15 * cap; t < 0.56 * B && t < best; t += 1) {
      const q = { x: e.p.x + u.x * t, y: e.p.y + u.y * t };
      if (q.x < w.x0 - wide || q.x > w.x1 + wide || q.y < w.y0 - wide || q.y > w.y1 + wide) continue;
      const l = w.letters.filter((l) => !/^[-+]$/.test(l.guesses[0]?.ch ?? "")).sort((l, m) => gap({ x: l.cx, y: l.cy }, q) - gap({ x: m.cx, y: m.cy }, q))[0] ?? w.letters[0];
      if ((l.cx - e.p.x) * u.x + (l.cy - e.p.y) * u.y < 0) break;
      best = t;
      e.word = w;
      e.letter = l;
      break;
    }
  }
  // specks between nothing and nothing
  for (let i = 0; i < ends.length; i += 2) if (ends[i].length < 0.25 * B && ends[i].word && !ends[i + 1].word && !ends.some((f) => f !== ends[i] && f !== ends[i + 1] && f.length > 0.35 * B && gap(f.p, ends[i + 1].p) < 0.1 * B)) ends[i].word = undefined;
  const groups: End[][] = [];
  for (const e of [...ends].sort((a, b) => b.length - a.length)) {
    if (e.word) continue;
    let best: End[] | undefined, d0 = Infinity;
    for (const g of groups) {
      // both ends of a stub fall on the same atom; both ends of a real bond never do
      if (e.length > 0.35 * B && g.some((f) => f.p === e.other)) continue;
      const d = Math.min(...g.map((f) => gap(f.p, e.p) - Math.max(f.loose, e.loose) * B));
      if (d < 0 && d < d0) { d0 = d; best = g; }
    }
    if (best) best.push(e); else groups.push([e]);
  }
  groups.forEach((g, i) => g.forEach((e) => (e.group = i)));

  // --- the drawing ---
  const at = (p: Pt) => [p.x / B, p.y / B] as const;
  const nodes = groups.map((g) => {
    const firm = g.filter((e) => e.length > 0.35 * B && e.loose <= 0.22), use = firm.length ? firm : g;
    return addAtom(doc, ...at({ x: use.reduce((t, e) => t + e.p.x, 0) / use.length, y: use.reduce((t, e) => t + e.p.y, 0) / use.length }));
  });
  for (const e of ends) if (e.word) e.word.bonds++;
  const skipped: { text: string; c: Pt }[] = [];
  for (const w of words) {
    const c = { x: (w.x0 + w.x1) / 2, y: (w.y0 + w.y1) / 2 }, what = interpretLabel(w.text);
    const known = what.el !== "*";
    if (!w.bonds && (!known || what.label || w.score < 0.7 || (what.el === "C" && what.hCount === undefined))) { skipped.push({ text: w.text, c }); continue; }
    const counts = new Map<Letter, number>();
    for (const e of ends) if (e.word === w) counts.set(e.letter!, (counts.get(e.letter!) ?? 0) + 1);
    const el = known && !what.label ? w.letters.findIndex((l, i) => what.el!.startsWith(w.text[i] ?? "") && !(what.el !== "H" && w.text[i] === "H")) : -1;
    const main = w.main !== undefined ? w.letters[w.main] : el >= 0 ? w.letters[el] : [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? w.letters[0];
    w.atom = addAtom(doc, ...at({ x: main.cx, y: main.cy }));
    const { el: e0, ...rest } = what;
    Object.assign(w.atom, { el: e0 }, Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined)));
    // "NH" as written says how many hydrogens; a bare letter leaves it to the valence rules
    if (!known) doubt(`“${w.text}” is not a label mechdraw knows.`, c, w.atom.id);
    else if (w.score < 0.68) doubt(`“${w.text}” was hard to read.`, c, w.atom.id);
  }
  if (skipped.length > 1) doubt("Text beside the structures was left out.");
  else for (const q of skipped) doubt(`The text “${q.text}” was left out.`, q.c);
  bonds.forEach((b, i) => {
    const [x, y] = [ends[2 * i], ends[2 * i + 1]], A = x.word?.atom ?? nodes[x.group ?? -1], C = y.word?.atom ?? nodes[y.group ?? -1];
    if (!A || !C || A === C) return;
    const old = doc.bonds.find((q) => (q.a === A.id && q.b === C.id) || (q.a === C.id && q.b === A.id));
    if (old) { if (b.order && old.order && len(b) > 0.4 * B) old.order = Math.min(3, old.order + b.order) as 1 | 2 | 3; return; }
    addBond(doc, A.id, C.id, b.order as 0 | 1 | 2 | 3, b.style);
    if (b.narrowUnknown) doubt("Which end of this hashed bond is the narrow one is not clear.", mid(b.a, b.b));
  });
  tidy(doc);
  for (const c of circles) {
    const inRing = new Set(doc.atoms.filter((a) => { const d = gap({ x: a.x * B, y: a.y * B }, c.c); return d > c.r && d < Math.max(1.35 * B, 1.9 * c.r); }).map((a) => a.id));
    const ring = doc.bonds.filter((b) => inRing.has(b.a) && inRing.has(b.b) && b.order === 1);
    if (ring.length < 5) { doubt("A circle was left out.", c.c); continue; }
    for (const b of ring) b.order = 1.5;
  }
  if (doc.bonds.some((b) => b.order === 1.5)) {
    const { doubles } = kekulise(doc);
    for (const b of doc.bonds) if (b.order === 1.5) b.order = doubles.has(b.id) ? 2 : 1;
  }
  flag(doc, B, doubt);
  if (!doc.atoms.length) return none();
  return { doc, doubts, bond: B / ink.scale };
}

/** Put the letters of a word together: the reading that makes a known label wins over a slightly better-looking one. */
function readWord(ink: Ink, ls: Letter[], cap: number): Word {
  const tall = (p: Piece) => p.y1 - p.y0;
  const full = ls.filter((l) => tall(l.p) > 0.86 * cap && tall(l.p) < 1.2 * cap), base = full.length ? median(full.map((l) => l.p.y1)) : Math.max(...ls.map((l) => l.p.y1));
  const options = ls.map((l, i) => {
    if (l.guesses.length && /^[-il1]$/.test(l.guesses[0].ch)) return l.guesses;
    const h = tall(l.p), low = l.p.y1 > base + 0.1 * cap, high = l.p.y1 < base - 0.25 * cap;
    const kind = h < 0.9 * cap && low && i ? /[0-9]/ : high ? /[0-9+\-]/ : h > 0.86 * cap ? /[A-Zbdfhklt]/ : /[a-z+]/;
    // the size says sub or superscript already, so their shape alone counts
    const g = readLetter(ink, l.p, (c) => kind.test(c), low || high ? undefined : cap);
    return (g.length ? g : l.guesses.length ? l.guesses : [{ ch: "?", score: 0 }]).slice(0, ls.length > 5 ? 2 : 4);
  });
  let best = { text: "", score: -1, rank: -1 };
  const walk = (i: number, text: string, sum: number) => {
    if (i === options.length) {
      const score = sum / options.length, w = interpretLabel(text), rank = score + (w.el === "*" ? 0 : w.label ? 0.14 : 0.16);
      if (rank > best.rank) best = { text, score, rank };
      return;
    }
    for (const g of options[i]) walk(i + 1, text + g.ch, sum + g.score);
  };
  if (options.length <= 8) walk(0, "", 0);
  else best = { text: options.map((o) => o[0].ch).join(""), score: options.reduce((t, o) => t + o[0].score, 0) / options.length, rank: 0 };
  return {
    letters: ls, text: best.text, score: best.score, bonds: 0,
    x0: Math.min(...ls.map((l) => l.p.x0)), x1: Math.max(...ls.map((l) => l.p.x1)), y0: Math.min(...ls.map((l) => l.p.y0)), y1: Math.max(...ls.map((l) => l.p.y1)),
  };
}

const plainC = (a: Atom) => a.el === "C" && !a.label && a.hCount === undefined && !a.charge;

/** Undo cuts in the middle of a straight bond, and drop atoms with nothing on them. */
function tidy(doc: Doc): void {
  const byId = new Map(doc.atoms.map((a) => [a.id, a]));
  for (let again = true; again;) {
    again = false;
    for (const a of doc.atoms) {
      const bs = doc.bonds.filter((b) => b.a === a.id || b.b === a.id);
      if (!plainC(a) || bs.length !== 2 || bs[0].order !== bs[1].order) continue;
      const [p, q] = bs.map((b) => byId.get(b.a === a.id ? b.b : b.a)!), d = gap(a, p), e = gap(a, q);
      if (p === q || gap(p, q) > 1.3 || gap(p, q) < 0.985 * (d + e) || Math.min(d, e) > 0.55) continue;
      const wedge = bs.find((b) => b.style !== "plain");
      const from = wedge && wedge.a === a.id ? (wedge === bs[0] ? q : p) : wedge ? byId.get(wedge.a)! : p, to = from === p ? q : p;
      doc.bonds = doc.bonds.filter((b) => !bs.includes(b));
      doc.atoms = doc.atoms.filter((x) => x !== a);
      doc.bonds.push({ id: newId(doc), a: from.id, b: to.id, order: bs[0].order, style: wedge?.style ?? "plain" });
      again = true;
      break;
    }
  }
  // a speck at the end of a stroke is not a methyl group
  for (const a of doc.atoms.filter(plainC)) {
    const bs = doc.bonds.filter((b) => b.a === a.id || b.b === a.id);
    if (bs.length === 1 && gap(byId.get(bs[0].a)!, byId.get(bs[0].b)!) < 0.34) doc.bonds = doc.bonds.filter((b) => b !== bs[0]);
  }
  // nor is a loose short stroke a molecule
  const plain = new Set(doc.atoms.filter(plainC).map((a) => a.id)), uses = (id: number) => doc.bonds.filter((b) => b.a === id || b.b === id).length;
  doc.bonds = doc.bonds.filter((b) => !(b.order === 1 && plain.has(b.a) && plain.has(b.b) && uses(b.a) === 1 && uses(b.b) === 1 && gap(byId.get(b.a)!, byId.get(b.b)!) < 0.7));
  const held = new Set(doc.bonds.flatMap((b) => [b.a, b.b]));
  doc.atoms = doc.atoms.filter((a) => held.has(a.id) || !plainC(a));
}

/** Point at what looks unlikely: odd bond lengths, and lines that may only cross. */
function flag(doc: Doc, B: number, doubt: (text: string, p?: Pt, atom?: number) => void): void {
  const byId = new Map(doc.atoms.map((a) => [a.id, a]));
  for (const b of doc.bonds) {
    const p = byId.get(b.a)!, q = byId.get(b.b)!, d = gap(p, q), m = mid(p, q);
    if (b.order && (d < 0.5 || d > 1.75)) doubt(d < 1 ? "This bond is unusually short." : "This bond is unusually long.", { x: m.x * B, y: m.y * B });
  }
  for (const a of doc.atoms) {
    const dirs = doc.bonds.filter((b) => b.a === a.id || b.b === a.id).map((b) => { const o = byId.get(b.a === a.id ? b.b : b.a)!; return Math.atan2(o.y - a.y, o.x - a.x); }).sort((x, y) => x - y);
    if (!plainC(a) || dirs.length !== 4) continue;
    const straight = (x: number, y: number) => Math.abs(Math.PI - Math.abs(y - x)) < 0.12;
    if (straight(dirs[0], dirs[2]) && straight(dirs[1], dirs[3])) doubt("Two lines cross here: a carbon, or one bond passing behind another?", { x: a.x * B, y: a.y * B }, a.id);
  }
}
