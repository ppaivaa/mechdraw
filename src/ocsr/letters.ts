import { GLYPHS, GRID } from "./glyphs";
import type { Ink, Piece } from "./raster";

// Reading single characters: a piece of ink is laid over a 12 × 12 grid and compared with the letters
// that appear in chemical labels.

const LIB = GLYPHS.map(([ch, aspect, height, hex]) => ({ ch, aspect, height, v: unit(Float32Array.from(hex, (c) => parseInt(c, 16))) }));

function unit(v: Float32Array): Float32Array {
  const m = v.reduce((s, x) => s + x, 0) / v.length;
  let n = 0;
  for (let i = 0; i < v.length; i++) { v[i] -= m; n += v[i] * v[i]; }
  n = Math.sqrt(n) || 1;
  for (let i = 0; i < v.length; i++) v[i] /= n;
  return v;
}

/** How much ink each cell of the grid holds; letters are only compared by shape, not by size. */
function grid(ink: Ink, p: { x0: number; y0: number; x1: number; y1: number; at: number[] }): Float32Array {
  const w = p.x1 - p.x0, h = p.y1 - p.y0, v = new Float32Array(GRID * GRID);
  const kx = GRID / w, ky = GRID / h;
  for (const i of p.at) {
    const x = (i % ink.w) - p.x0, y = ((i / ink.w) | 0) - p.y0;
    // spread the pixel over the cells it covers
    for (let b = Math.floor(y * ky); b < (y + 1) * ky && b < GRID; b++) for (let a = Math.floor(x * kx); a < (x + 1) * kx && a < GRID; a++) {
      const ox = Math.min(a + 1, (x + 1) * kx) - Math.max(a, x * kx), oy = Math.min(b + 1, (y + 1) * ky) - Math.max(b, y * ky);
      if (ox > 0 && oy > 0) v[b * GRID + a] += ox * oy;
    }
  }
  return unit(v);
}

export interface Guess { ch: string; score: number }

/**
 * The likeliest characters, best first. `cap` is the height of a capital in pixels, when known: it
 * tells c from C and o from O.
 */
export function readLetter(ink: Ink, p: Piece, allowed?: (ch: string) => boolean, cap?: number): Guess[] {
  const v = grid(ink, p), aspect = (p.x1 - p.x0) / (p.y1 - p.y0), best = new Map<string, number>();
  for (const g of LIB) {
    if (allowed && !allowed(g.ch)) continue;
    // size and proportions first: most letters are out before their shape is compared
    let s = -0.35 * Math.abs(Math.log(aspect / g.aspect));
    if (cap) s -= 0.9 * Math.abs(Math.log((p.y1 - p.y0) / cap / g.height));
    if (s < -0.7) continue;
    for (let i = 0; i < v.length; i++) s += v[i] * g.v[i];
    if (s > (best.get(g.ch) ?? -1)) best.set(g.ch, s);
  }
  return [...best].map(([ch, score]) => ({ ch, score })).sort((a, b) => b.score - a.score).slice(0, 4);
}

/** Letters that touch: cut a wide piece where the ink is thinnest, if both sides then read well. */
export function splitLetters(ink: Ink, p: Piece, cap: number, depth = 0): Piece[] {
  const w = p.x1 - p.x0, h = p.y1 - p.y0;
  if (depth > 2 || w < cap * 0.95 || w > cap * 4 || h > cap * 1.6) return [p];
  const whole = readLetter(ink, p, undefined, cap)[0]?.score ?? 0;
  if (whole > 0.8) return [p];
  const col = new Array<number>(w).fill(0);
  for (const i of p.at) col[(i % ink.w) - p.x0]++;
  const part = (a: number, b: number): Piece | null => {
    const at = p.at.filter((i) => { const x = (i % ink.w) - p.x0; return x >= a && x < b; });
    if (at.length < 6) return null;
    const ys = at.map((i) => (i / ink.w) | 0);
    let y0 = Infinity, y1 = 0;
    for (const y of ys) { if (y < y0) y0 = y; if (y > y1) y1 = y; }
    return { x0: p.x0 + a, x1: p.x0 + b, y0, y1: y1 + 1, at };
  };
  let best: { score: number; parts: Piece[] } = { score: Math.max(whole, 0.55), parts: [p] };
  const min = Math.round(cap * 0.3);
  for (let c = min; c < w - min; c++) {
    if (col[c] > ink.stroke * 1.8 || col[c] > col[c - 1] || col[c] > (col[c + 1] ?? 0)) continue;
    const a = part(0, c), b = part(c, w);
    if (!a || !b) continue;
    const rest = splitLetters(ink, b, cap, depth + 1);
    const scores = [a, ...rest].map((q) => readLetter(ink, q)[0]?.score ?? 0), s = Math.min(...scores);
    if (s > best.score + 0.05) best = { score: s, parts: [a, ...rest] };
  }
  return best.parts;
}
