import type { Arc, Arrow, Atom, Bond, CurvedArrow, Doc, Highlight, RingFill, RingMark, StyleSpec, TextBox } from "../model/types";
import { arcBranches, arrowBranches, branchStroke, forkPaths, type Branch } from "./branches";
import { curveGeom, inBonds, norm, type LabelBox } from "./curves";
import { Index } from "../model/doc";
import { atomInfo } from "../model/valence";
import { elementColour } from "../model/elements";
import { ABBREVIATIONS, reversedLabel } from "../chem/abbreviations";
import { layoutMarkup, layoutSpans, runsSVG, esc, measure, fontFamily, type Run } from "./text";
import { shapeSVG } from "./shapes";
import { conditionBoxes, type ConditionBox } from "./conditions";
import { pictureData, pictureLive } from "../model/pictures";
import { arcCaption, reversible } from "./arctext";
import { drawProfile } from "./profile";
import { outlineOf, smoothLoop } from "./pocket";
import { modelSVG } from "./model3d";
import { parseMarkup, type Span } from "../chem/labels";

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
export interface Rendered {
  /** SVG body (no <svg> wrapper), in points. */
  body: string;
  /** Drawing bounds in points. */
  bbox: Box;
  /** Label boxes in points, per atom id. */
  labels: Map<number, LabelBox>;
}

interface Ctx {
  doc: Doc;
  idx: Index;
  st: StyleSpec;
  L: number; // points per bond-length unit
  labels: Map<number, LabelBox>;
  parts: string[];
  bbox: Box;
  /** Hybrid bonds whose delocalisation a ring circle or arc already shows: drawn as single lines. */
  marked?: Set<number>;
  /** Stereo labels to show, per atom. */
  cip?: Map<number, string>;
  /** Drawn on screen, not for a file: pictures may use addresses only this page knows. */
  live?: boolean;
}

const STEREO = "#1F5FBF", UNDEFINED = "#C77700";

const fmt = (n: number) => (Math.abs(n) < 1e-9 ? "0" : n.toFixed(2));

function grow(b: Box, x: number, y: number, pad = 0) {
  b.x0 = Math.min(b.x0, x - pad); b.y0 = Math.min(b.y0, y - pad);
  b.x1 = Math.max(b.x1, x + pad); b.y1 = Math.max(b.y1, y + pad);
}

/** Deterministic pseudo-random in [-1, 1] for the sketch look. */
function rnd(seed: number) {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return (x - Math.floor(x)) * 2 - 1;
}

export function atomColour(a: Atom, st: StyleSpec): string {
  if (a.color) return a.color;
  if (st.colorHetero && a.el !== "C" && a.el !== "*") return elementColour(a.el);
  return "#000000";
}

/** Does this atom draw a text label? */
export function hasLabel(idx: Index, a: Atom): boolean {
  if (a.stub) return false;
  if (a.label) return true;
  if (a.el !== "C") return true;
  if (a.isotope) return true;
  if ((idx.adj.get(a.id) ?? []).length === 0) return true; // lone carbon reads "CH4"
  if (a.hCount !== undefined) return true;
  return false;
}

/** Which way a label's hydrogens/tail should run: -1 left, +1 right. */
export function labelDir(idx: Index, a: Atom): number {
  const nb = idx.neighbors(a.id);
  if (!nb.length) return 1;
  const dx = nb.reduce((s, n) => s + (n.x - a.x), 0) / nb.length;
  if (nb.length > 1 && !a.label) {
    // bonds on both sides (proline's NH): the H goes where the nearest bond is steeper
    const flattest = (side: number) => Math.min(90, ...nb.filter((n) => (n.x - a.x) * side > 0.05).map((n) => (Math.atan2(Math.abs(n.y - a.y), Math.abs(n.x - a.x)) * 180) / Math.PI));
    const l = flattest(-1), r = flattest(1);
    if (Math.abs(l - r) > 8) return l > r ? -1 : 1;
  }
  // bonds coming from the right push the tail to the left
  return dx > 0.15 ? -1 : 1;
}

function chargeText(c: number) {
  if (!c) return "";
  const n = Math.abs(c);
  return `${n > 1 ? n : ""}${c > 0 ? "+" : "−"}`;
}

/** Spans for an atom label and the index of the span holding the "anchor" (the atom itself). */
export function atomSpans(idx: Index, a: Atom): { spans: Span[]; anchor: number; anchorChars: [number, number] } {
  const dir = labelDir(idx, a);
  if (a.label) {
    const ab = ABBREVIATIONS[a.label];
    const text = dir < 0 && ab ? reversedLabel(a.label) : a.label;
    // reuse markup parsing; the anchor is the first character (or the last when reversed)
    const spans = parseLabelSpans(text);
    const anchorLast = dir < 0 && !!ab;
    return { spans, anchor: anchorLast ? spans.length - 1 : 0, anchorChars: anchorLast ? [-1, 0] : [0, 1] };
  }
  const info = atomInfo(idx, a);
  const spans: Span[] = [];
  const iso: Span[] = a.isotope ? [{ text: String(a.isotope), kind: "sup" }] : [];
  const sym: Span = { text: a.el, kind: "n" };
  const h: Span[] = info.h > 0 ? [{ text: "H", kind: "n" }, ...(info.h > 1 ? [{ text: String(info.h), kind: "sub" as const }] : [])] : [];
  const ch: Span[] = a.charge && !a.hideCharge ? [{ text: chargeText(a.charge), kind: "sup" }] : [];
  if (dir < 0 && h.length) {
    spans.push(...h, ...iso, sym, ...ch);
    return { spans, anchor: spans.indexOf(sym), anchorChars: [0, sym.text.length] };
  }
  spans.push(...iso, sym, ...h, ...ch);
  return { spans, anchor: spans.indexOf(sym), anchorChars: [0, sym.text.length] };
}

function parseLabelSpans(text: string): Span[] {
  return parseMarkup(text, true);
}

interface LabelLayout {
  runs: Run[];
  ox: number;
  oy: number;
  box: LabelBox;
}

/** A label's own bold / italic / underline, on top of any markup inside it. */
export function faced(spans: Span[], a: { bold?: boolean; italic?: boolean; underline?: boolean }): Span[] {
  if (!a.bold && !a.italic && !a.underline) return spans;
  return spans.map((x) => ({ ...x, bold: x.bold || a.bold, italic: x.italic || a.italic, underline: x.underline || a.underline }));
}

/** A bond to the upper right (nitro N–O⁻) needs the place of the charge: the sign then sits above the letter. */
function signOnTop(idx: Index, a: Atom): boolean {
  if (!a.charge || a.hideCharge || a.label || atomInfo(idx, a).h) return false;
  const up = idx.neighbors(a.id).map((n) => (Math.atan2(a.y - n.y, n.x - a.x) * 180) / Math.PI);
  return up.some((t) => t > 8 && t < 62) && !up.some((t) => t > 62 && t < 118);
}

function layoutAtomLabel(c: Ctx, a: Atom): LabelLayout {
  const { st, L } = c;
  const size = (a.fs ?? st.fontSize) * (a.s ?? 1);
  const { spans: raw, anchor, anchorChars } = atomSpans(c.idx, a);
  const spans = faced(raw, a);
  const laid = layoutSpans(spans, size, st.font), { runs } = laid;
  let { width } = laid;
  const ar = runs[anchor] ?? runs[0];
  const sign = signOnTop(c.idx, a) ? runs[runs.length - 1] : undefined;
  if (sign && sign !== ar) {
    width -= sign.w;
    sign.x = ar.x + (ar.w - sign.w) / 2;
    sign.dy = -size * 0.72;
  }
  // centre of the anchor character(s)
  let ax0 = ar.x, ax1 = ar.x + ar.w;
  if (anchorChars[0] === -1) {
    const lastChar = ar.text.slice(-1);
    ax0 = ar.x + ar.w - measure(lastChar, ar.size, st.font);
  } else {
    ax1 = ar.x + measure(ar.text.slice(anchorChars[0], anchorChars[1]), ar.size, st.font);
  }
  const cx = (ax0 + ax1) / 2;
  const px = a.x * L, py = a.y * L;
  const ox = px - cx;
  const oy = py + size * 0.36; // baseline so capitals sit centred on the atom
  const m = st.labelMargin;
  const box: LabelBox = { x0: ox - m * 0.6, y0: py - size * 0.42 - m, x1: ox + width + m * 0.6, y1: py + size * 0.42 + m };
  // subscripts hang lower
  if (runs.some((r) => r.dy > 0)) box.y1 += size * 0.12;
  // keep the anchor character's own box tight for bond clipping on the near side
  box.x0 = Math.min(box.x0, ox + ax0 - m);
  box.x1 = Math.max(box.x1, ox + ax1 + m);
  // the letters curved arrows start from: the atom's own, and its H
  const letter = (x0: number, x1: number): Box => ({ x0: ox + x0, y0: py - size * 0.36, x1: ox + x1, y1: py + size * 0.36 });
  box.atom = letter(ax0, ax1);
  const h = a.label || a.el === "H" ? undefined : runs.find((r) => r.text === "H");
  if (h) { box.h = letter(h.x, h.x + h.w); box.hCount = atomInfo(c.idx, a).h; }
  box.round = /^[OSCGQ]/.test(a.el) && !a.label;
  box.signOnly = !a.label && runs.every((r) => r === ar || r.dy < 0);
  if (sign) grow(c.bbox, px, oy + sign.dy - size * 0.5, 0);
  return { runs, ox, oy, box };
}

/** The label boxes of a drawing in bond units, per atom id. */
export function labelBoxes(doc: Doc, idx = new Index(doc)): Map<number, LabelBox> {
  const L = doc.style.bondLength;
  const c: Ctx = { doc, idx, st: doc.style, L, labels: new Map(), parts: [], bbox: { x0: 0, y0: 0, x1: 0, y1: 0 } };
  return new Map(doc.atoms.filter((a) => hasLabel(idx, a)).map((a) => [a.id, inBonds(layoutAtomLabel(c, a).box, L)!]));
}

/** Portion [t0, t1] of segment p->q that lies outside box `b` from each end (Liang–Barsky). */
function clipOut(px: number, py: number, qx: number, qy: number, b: Box | undefined, atStart: boolean): number {
  if (!b) return atStart ? 0 : 1;
  const dx = qx - px, dy = qy - py;
  let t0 = 0, t1 = 1;
  const p = [-dx, dx, -dy, dy];
  const q = [px - b.x0, b.x1 - px, py - b.y0, b.y1 - py];
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) {
      if (q[i] < 0) return atStart ? 0 : 1; // parallel and outside
    } else {
      const r = q[i] / p[i];
      if (p[i] < 0) t0 = Math.max(t0, r);
      else t1 = Math.min(t1, r);
    }
  }
  if (t0 > t1) return atStart ? 0 : 1; // no overlap
  if (atStart) return t0 <= 1e-6 ? Math.min(t1, 1) : 0;
  return t1 >= 1 - 1e-6 ? Math.max(t0, 0) : 1;
}

/**
 * Like clipOut, but round the letter itself instead of the label's box: what a bond between two labels
 * (S=O, P–OH) gets when the boxes would leave nothing of it. Runs past the box where more text is in the way.
 */
function clipLetter(px: number, py: number, qx: number, qy: number, b: LabelBox | undefined, atStart: boolean, m: number): number {
  const loose = clipOut(px, py, qx, qy, b, atStart), l = b?.atom;
  if (!b || !l) return loose;
  const cx = (l.x0 + l.x1) / 2, cy = (l.y0 + l.y1) / 2, rx = (l.x1 - l.x0) / 2 + m, ry = (l.y1 - l.y0) / 2 + m;
  // from the far end towards the letter
  const dx = atStart ? qx - px : px - qx, side = dx > 0 ? b.x1 - l.x1 : l.x0 - b.x0;
  // (a charge up there is only in the way of bonds that go up)
  if (Math.abs(dx) > 0.6 * Math.hypot(qx - px, qy - py) && side > 2.5 * m && !(b.signOnly && (atStart ? qy - py : py - qy) > 0)) return loose;
  // an ellipse for round letters, nearly a rectangle for the others; the line is followed from inside to outside
  const p = b.round ? 2 : 5, inside = (t: number) => Math.abs((px + (qx - px) * t - cx) / rx) ** p + Math.abs((py + (qy - py) * t - cy) / ry) ** p < 1;
  let near = atStart ? 0 : 1, far = 0.5;
  if (!inside(near) || inside(far)) return loose;
  for (let i = 0; i < 20; i++) { const t = (near + far) / 2; if (inside(t)) near = t; else far = t; }
  return atStart ? Math.min(loose, far) : Math.max(loose, far);
}

function line(c: Ctx, x1: number, y1: number, x2: number, y2: number, w: number, col: string, seed: number, extra = ""): string {
  grow(c.bbox, x1, y1, w);
  grow(c.bbox, x2, y2, w);
  if (c.st.sketch > 0 && !extra) {
    const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
    const len = Math.hypot(x2 - x1, y2 - y1);
    const j = c.st.sketch * len * 0.035;
    const nx = -(y2 - y1) / (len || 1), ny = (x2 - x1) / (len || 1);
    const k = rnd(seed) * j;
    const e = c.st.sketch * 0.4;
    return `<path d="M${fmt(x1 + rnd(seed + 1) * e)} ${fmt(y1 + rnd(seed + 2) * e)} Q${fmt(mx + nx * k)} ${fmt(my + ny * k)} ${fmt(x2 + rnd(seed + 3) * e)} ${fmt(y2 + rnd(seed + 4) * e)}" stroke="${col}" stroke-width="${fmt(w)}" fill="none" stroke-linecap="round"/>`;
  }
  return `<line x1="${fmt(x1)}" y1="${fmt(y1)}" x2="${fmt(x2)}" y2="${fmt(y2)}" stroke="${col}" stroke-width="${fmt(w)}" stroke-linecap="round"${extra}/>`;
}

/** Which side (+1/-1 relative to the a->b normal) the second line of a double bond goes. */
function doubleSide(c: Ctx, b: Bond, A: Atom, B: Atom): number {
  if (b.dbl === "left") return 1;
  if (b.dbl === "right") return -1;
  const nx = -(B.y - A.y), ny = B.x - A.x;
  const ring = c.idx.smallestRing(b, 8);
  if (ring) {
    let cx = 0, cy = 0;
    for (const id of ring) {
      const t = c.idx.atom.get(id)!;
      cx += t.x; cy += t.y;
    }
    cx /= ring.length; cy /= ring.length;
    return (cx - A.x) * nx + (cy - A.y) * ny >= 0 ? 1 : -1;
  }
  let score = 0;
  for (const [end, other] of [[A, B], [B, A]] as const) {
    for (const n of c.idx.neighbors(end.id)) {
      if (n.id === other.id) continue;
      score += Math.sign((n.x - A.x) * nx + (n.y - A.y) * ny);
    }
  }
  return score >= 0 ? 1 : -1;
}

function isCentred(c: Ctx, b: Bond, A: Atom, B: Atom): boolean {
  if (b.dbl === "center") return true;
  if (b.dbl && b.dbl !== "auto") return false;
  if (c.idx.smallestRing(b, 8)) return false;
  const da = c.idx.neighbors(A.id).length, db = c.idx.neighbors(B.id).length;
  // terminal double bonds (C=O, C=CH2) are centred unless the other end has a single neighbour
  if (da === 1 && db === 1) return true;
  if (da === 1) return db !== 2;
  if (db === 1) return da !== 2;
  return false;
}

function drawBond(c: Ctx, b: Bond) {
  const A = c.idx.atom.get(b.a), B = c.idx.atom.get(b.b);
  if (!A || !B) return;
  const { st, L } = c;
  const col = b.color ?? "#000000";
  const w = st.lineWidth * (b.s ?? 1);
  const ax = A.x * L, ay = A.y * L, bx = B.x * L, by = B.y * L;
  const len = Math.hypot(bx - ax, by - ay) || 1;
  const ux = (bx - ax) / len, uy = (by - ay) / len;
  const nx = -uy, ny = ux;
  const la = c.labels.get(A.id), lb = c.labels.get(B.id);
  // between two labels their boxes can use up the whole bond: then go round the letters
  const tight = !!la && !!lb && clipOut(ax, ay, bx, by, lb, false) - clipOut(ax, ay, bx, by, la, true) < (0.34 * L) / len;
  const clip = (x1: number, y1: number, x2: number, y2: number, atStart: boolean) =>
    tight ? clipLetter(x1, y1, x2, y2, atStart ? la : lb, atStart, st.labelMargin * 0.6) : clipOut(x1, y1, x2, y2, atStart ? la : lb, atStart);
  const seg = (x1: number, y1: number, x2: number, y2: number, extra = "", ww = w, seed = b.id * 7) => {
    const t0 = clip(x1, y1, x2, y2, true);
    const t1 = clip(x1, y1, x2, y2, false);
    const dx = x2 - x1, dy = y2 - y1;
    // a stub left between two crowded labels reads as a stray dot: drop it
    if ((t1 - t0) * Math.hypot(dx, dy) < Math.max(2.2 * ww, st.lineWidth * 3)) return;
    c.parts.push(line(c, x1 + dx * t0, y1 + dy * t0, x1 + dx * t1, y1 + dy * t1, ww, col, seed, extra));
  };
  const d = st.bondSpacing * L * (b.s ?? 1);
  const t0 = clip(ax, ay, bx, by, true), t1 = clip(ax, ay, bx, by, false);
  const sx = ax + (bx - ax) * t0, sy = ay + (by - ay) * t0, ex = ax + (bx - ax) * t1, ey = ay + (by - ay) * t1;

  switch (b.style) {
    case "wedge": {
      const hw = (st.wedgeWidth / 2) * (b.s ?? 1);
      grow(c.bbox, sx, sy, hw); grow(c.bbox, ex, ey, hw);
      c.parts.push(`<path d="M${fmt(sx)} ${fmt(sy)} L${fmt(ex + nx * hw)} ${fmt(ey + ny * hw)} L${fmt(ex - nx * hw)} ${fmt(ey - ny * hw)} Z" fill="${col}" stroke="${col}" stroke-width="${fmt(w * 0.5)}" stroke-linejoin="round"/>`);
      return;
    }
    case "hash": {
      const hw = (st.wedgeWidth / 2) * (b.s ?? 1);
      const L2 = Math.hypot(ex - sx, ey - sy);
      const n = Math.max(3, Math.round(L2 / st.hashSpacing));
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        const px = sx + (ex - sx) * t, py = sy + (ey - sy) * t;
        const h = Math.max(w * 0.6, hw * t);
        c.parts.push(line(c, px - nx * h, py - ny * h, px + nx * h, py + ny * h, w, col, b.id * 7 + i, " "));
      }
      return;
    }
    case "wavy": {
      const L2 = Math.hypot(ex - sx, ey - sy);
      const n = Math.max(3, Math.round(L2 / (st.hashSpacing * 1.6)));
      const step = L2 / n;
      const amp = st.wedgeWidth * 0.4;
      let dpath = `M${fmt(sx)} ${fmt(sy)}`;
      for (let i = 0; i < n; i++) {
        const s = (i % 2 ? -1 : 1) * amp;
        const mx = sx + ux * (step * (i + 0.5)) + nx * s, my = sy + uy * (step * (i + 0.5)) + ny * s;
        const qx = sx + ux * step * (i + 1), qy = sy + uy * step * (i + 1);
        dpath += ` Q${fmt(mx)} ${fmt(my)} ${fmt(qx)} ${fmt(qy)}`;
      }
      grow(c.bbox, sx, sy, amp); grow(c.bbox, ex, ey, amp);
      c.parts.push(`<path d="${dpath}" stroke="${col}" stroke-width="${fmt(w)}" fill="none" stroke-linecap="round"/>`);
      return;
    }
    case "bold":
      seg(ax, ay, bx, by, "", st.boldWidth * (b.s ?? 1));
      if (b.order === 2) {
        const side = doubleSide(c, b, A, B);
        seg(ax + nx * d * side, ay + ny * d * side, bx + nx * d * side, by + ny * d * side);
      }
      return;
    case "hbond":
      seg(ax, ay, bx, by, ` stroke-dasharray="${fmt(w * 1.2)} ${fmt(w * 2.6)}"`);
      return;
    case "dashed":
      seg(ax, ay, bx, by, ` stroke-dasharray="${fmt(w * 4)} ${fmt(w * 3)}"`);
      return;
    case "dative": {
      seg(ax, ay, bx, by);
      const hl = st.arrowHead * 0.9, hw = hl * 0.35;
      c.parts.push(`<path d="M${fmt(ex)} ${fmt(ey)} L${fmt(ex - ux * hl + nx * hw)} ${fmt(ey - uy * hl + ny * hw)} L${fmt(ex - ux * hl - nx * hw)} ${fmt(ey - uy * hl - ny * hw)} Z" fill="${col}"/>`);
      return;
    }
  }
  // plain bonds by order
  if (b.order === 1.5 && c.marked?.has(b.id)) {
    seg(ax, ay, bx, by);
    return;
  }
  if (b.order === 0) {
    seg(ax, ay, bx, by, ` stroke-dasharray="${fmt(w * 4)} ${fmt(w * 3)}"`);
    return;
  }
  if (b.order === 1) {
    seg(ax, ay, bx, by);
    return;
  }
  if (b.order === 3) {
    seg(ax, ay, bx, by);
    seg(ax + nx * d, ay + ny * d, bx + nx * d, by + ny * d, "", w, b.id * 7 + 1);
    seg(ax - nx * d, ay - ny * d, bx - nx * d, by - ny * d, "", w, b.id * 7 + 2);
    return;
  }
  const centred = b.order === 2 && isCentred(c, b, A, B);
  if (centred) {
    seg(ax + (nx * d) / 2, ay + (ny * d) / 2, bx + (nx * d) / 2, by + (ny * d) / 2);
    seg(ax - (nx * d) / 2, ay - (ny * d) / 2, bx - (nx * d) / 2, by - (ny * d) / 2, "", w, b.id * 7 + 1);
    return;
  }
  const side = doubleSide(c, b, A, B);
  seg(ax, ay, bx, by);
  // inner line, shortened at carbon ends so it sits inside the ring/angle
  const sh = L * 0.12;
  const shA = la ? 0 : sh, shB = lb ? 0 : sh;
  const ix1 = ax + nx * d * side + ux * shA, iy1 = ay + ny * d * side + uy * shA;
  const ix2 = bx + nx * d * side - ux * shB, iy2 = by + ny * d * side - uy * shB;
  seg(ix1, iy1, ix2, iy2, b.order === 1.5 ? ` stroke-dasharray="${fmt(w * 3)} ${fmt(w * 2.5)}"` : "", w, b.id * 7 + 1);
}

/** Free directions around an atom (radians), best first. */
function freeAngles(c: Ctx, a: Atom, n: number): number[] {
  const nb = c.idx.neighbors(a.id).map((o) => Math.atan2(o.y - a.y, o.x - a.x));
  const cands: number[] = [];
  for (let i = 0; i < 24; i++) cands.push(-Math.PI / 2 + (i * Math.PI) / 12);
  const out: number[] = [];
  const taken = [...nb];
  // labels extend sideways: avoid placing dots on the text
  for (let k = 0; k < n; k++) {
    let best = cands[0], bs = -Infinity;
    for (const t of cands) {
      const s = taken.length ? Math.min(...taken.map((x) => Math.abs(Math.atan2(Math.sin(t - x), Math.cos(t - x))))) : Math.PI - Math.abs(t + Math.PI / 2);
      const sideways = hasLabel(c.idx, a) ? 0.35 * Math.abs(Math.cos(t)) : 0;
      if (s - sideways > bs) { bs = s - sideways; best = t; }
    }
    out.push(best);
    taken.push(best);
  }
  return out;
}

/** Wavy "rest of the protein" line across the end of a bond. */
function drawStub(c: Ctx, a: Atom) {
  const { st, L } = c;
  const nb = c.idx.neighbors(a.id)[0];
  const dir = nb ? Math.atan2(a.y - nb.y, a.x - nb.x) : 0;
  const px = a.x * L, py = a.y * L;
  const tx = -Math.sin(dir), ty = Math.cos(dir); // across the bond
  const ux = Math.cos(dir), uy = Math.sin(dir);
  const half = L * 0.55, amp = L * 0.12, waves = 3;
  let d = `M${fmt(px - tx * half)} ${fmt(py - ty * half)}`;
  for (let i = 0; i < waves * 2; i++) {
    const t0 = -half + (i * 2 * half) / (waves * 2), t1 = t0 + (2 * half) / (waves * 2);
    const tm = (t0 + t1) / 2, s = i % 2 ? -1 : 1;
    d += ` Q${fmt(px + tx * tm + ux * amp * s * 2)} ${fmt(py + ty * tm + uy * amp * s * 2)} ${fmt(px + tx * t1)} ${fmt(py + ty * t1)}`;
  }
  grow(c.bbox, px, py, half);
  c.parts.push(`<path d="${d}" stroke="${a.color ?? "#000000"}" stroke-width="${fmt(st.lineWidth * 1.4 * (a.s ?? 1))}" fill="none" stroke-linecap="round"/>`);
  const lab = stubLabelLayout(c.doc, c.idx, a);
  if (lab) {
    c.parts.push(runsSVG(lab.runs, lab.x, lab.y, st.font, atomColour(a, st)));
    grow(c.bbox, lab.box.x0, lab.box.y0, 0);
    grow(c.bbox, lab.box.x1, lab.box.y1, 0);
  }
}

/** Where a backbone stub's residue name is drawn: beyond the stub, away from the side chain. */
function stubLabelLayout(doc: Doc, idx: Index, a: Atom) {
  if (!a.stub || !a.label) return null;
  const st = doc.style, L = st.bondLength;
  const nb = idx.neighbors(a.id)[0];
  const dir = nb ? Math.atan2(a.y - nb.y, a.x - nb.x) : 0;
  const px = a.x * L, py = a.y * L, ux = Math.cos(dir), uy = Math.sin(dir);
  const size = (a.fs ?? st.fontSize) * (a.s ?? 1);
  const { runs, width } = layoutSpans(faced(parseMarkup(a.label, false), a), size, st.font);
  const gap = L * 0.35 + Math.abs(ux) * width * 0.5 + Math.abs(uy) * size * 0.5;
  const x = px + ux * gap - width / 2, y = py + uy * gap + size * 0.36;
  const box: Box = { x0: x, y0: y - size, x1: x + width, y1: y + size * 0.4 };
  return { runs, x, y, box };
}

/** The box (in drawing points) of a stub's residue name, for clicking on it. */
export function stubLabelBounds(doc: Doc, idx: Index, a: Atom): Box | null {
  return stubLabelLayout(doc, idx, a)?.box ?? null;
}

function drawAtomDecor(c: Ctx, a: Atom) {
  const { st, L } = c;
  if (a.stub) return drawStub(c, a);
  const col = atomColour(a, st);
  const size = (a.fs ?? st.fontSize) * (a.s ?? 1);
  const px = a.x * L, py = a.y * L;
  const labelled = c.labels.has(a.id);
  const r = labelled ? size * 0.78 : size * 0.45;
  const dotR = Math.max(0.55, st.lineWidth * 0.95);
  const decor: { kind: "lp" | "rad" | "charge" | "tag" | "cip" }[] = [];
  for (let i = 0; i < (a.lonePairs ?? 0); i++) decor.push({ kind: "lp" });
  for (let i = 0; i < (a.radical ?? 0); i++) decor.push({ kind: "rad" });
  if (a.charge && !a.hideCharge && !labelled) decor.push({ kind: "charge" });
  if (a.tag) decor.push({ kind: "tag" });
  const cip = c.cip?.get(a.id);
  if (cip) decor.push({ kind: "cip" });
  if (!decor.length) return;
  const angs = freeAngles(c, a, decor.length);
  decor.forEach((d, i) => {
    const t = angs[i];
    const cx = px + Math.cos(t) * r, cy = py + Math.sin(t) * r;
    if (d.kind === "lp") {
      const g = dotR * 1.6;
      const tx = -Math.sin(t) * g, ty = Math.cos(t) * g;
      c.parts.push(`<circle cx="${fmt(cx + tx)}" cy="${fmt(cy + ty)}" r="${fmt(dotR)}" fill="${col}"/><circle cx="${fmt(cx - tx)}" cy="${fmt(cy - ty)}" r="${fmt(dotR)}" fill="${col}"/>`);
      grow(c.bbox, cx, cy, dotR * 3);
    } else if (d.kind === "rad") {
      c.parts.push(`<circle cx="${fmt(cx)}" cy="${fmt(cy)}" r="${fmt(dotR * 1.1)}" fill="${col}"/>`);
      grow(c.bbox, cx, cy, dotR * 2);
    } else if (d.kind === "charge") {
      const s = size * 0.75;
      const txt = chargeText(a.charge!);
      const w = measure(txt, s, st.font);
      c.parts.push(`<text x="${fmt(cx - w / 2)}" y="${fmt(cy + s * 0.35)}" font-family="${esc(st.font)}" font-size="${fmt(s)}" fill="${col}">${esc(txt)}</text>`);
      grow(c.bbox, cx, cy, s);
    } else if (d.kind === "cip") {
      const s = size * 0.72, { runs, width } = layoutMarkup(cip === "?" ? "?" : `(*${cip}*)`, s, st.font, false);
      // far enough along its direction for the whole label to clear the bonds
      const k = r * 0.8 + Math.abs(Math.cos(t)) * width * 0.5 + Math.abs(Math.sin(t)) * s * 0.5;
      const mx = px + Math.cos(t) * k, my = py + Math.sin(t) * k;
      c.parts.push(runsSVG(runs, mx - width / 2, my + s * 0.35, st.font, cip === "?" ? UNDEFINED : STEREO));
      grow(c.bbox, mx - width / 2, my - s * 0.5); grow(c.bbox, mx + width / 2, my + s * 0.5);
    } else {
      const s = size * 0.7;
      const { runs, width } = layoutMarkup(a.tag!, s, st.font, false);
      const tx = cx + Math.cos(t) * width * 0.5 - width / 2, ty = cy + s * 0.35 + Math.sin(t) * s * 0.3;
      c.parts.push(runsSVG(runs, tx, ty, st.font, a.color ?? "#3A8A3A"));
      grow(c.bbox, tx, ty - s, 0); grow(c.bbox, tx + width, ty + s * 0.3, 0);
    }
  });
}

/** (E) or (Z) beside the middle of its double bond, on the side with more room. */
function drawBondStereo(c: Ctx, b: Bond, label: string) {
  const A = c.idx.atom.get(b.a), B = c.idx.atom.get(b.b);
  if (!A || !B) return;
  const { st, L } = c, s = st.fontSize * 0.72;
  const { runs, width } = layoutMarkup(`(*${label}*)`, s, st.font, false);
  const len = Math.hypot(B.x - A.x, B.y - A.y) || 1, nx = -(B.y - A.y) / len, ny = (B.x - A.x) / len;
  const mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2;
  const room = (f: number) => {
    const q = { x: mx + nx * f * 0.6, y: my + ny * f * 0.6 };
    return Math.min(3, ...c.doc.atoms.filter((a) => a !== A && a !== B).map((a) => Math.hypot(a.x - q.x, a.y - q.y)));
  };
  const f = (room(1) >= room(-1) ? 1 : -1) * (st.bondSpacing * L + s * 0.25 + Math.abs(nx) * width * 0.5 + Math.abs(ny) * s * 0.5);
  const x = mx * L + nx * f, y = my * L + ny * f;
  c.parts.push(runsSVG(runs, x - width / 2, y + s * 0.35, st.font, STEREO));
  grow(c.bbox, x - width / 2, y - s * 0.5); grow(c.bbox, x + width / 2, y + s * 0.5);
}

/** A picture placed on the page. */
function drawPicture(c: Ctx, a: Arrow) {
  const { L } = c, x = Math.min(a.x1, a.x2) * L, y = Math.min(a.y1, a.y2) * L, w = Math.abs(a.x2 - a.x1) * L, h = Math.abs(a.y2 - a.y1) * L;
  grow(c.bbox, x, y); grow(c.bbox, x + w, y + h);
  const href = c.live ? pictureLive(a.pic) : pictureData(a.pic);
  const box = `x="${fmt(x)}" y="${fmt(y)}" width="${fmt(w)}" height="${fmt(h)}"`;
  if (!href) c.parts.push(`<rect ${box} fill="#EEEEEE" stroke="#999999" stroke-width="0.5"/>`);
  else c.parts.push(`<image ${box} href="${href}" preserveAspectRatio="none"${a.opacity !== undefined && a.opacity < 1 ? ` opacity="${fmt(a.opacity)}"` : ""}/>`);
}

export const POCKET = { line: "#8A97A6", fill: "#F1F5FA" };

/** The outline of an active site, behind the structures in it. */
function drawPocket(c: Ctx, a: Arrow) {
  const pts = outlineOf(a), { L } = c, P = (p: { x: number; y: number }) => `${fmt(p.x * L)} ${fmt(p.y * L)}`;
  if (pts.length < 3) return;
  const w = c.st.lineWidth * 2 * (a.s ?? 1) * (a.w ?? 1), loop = smoothLoop(pts);
  grow(c.bbox, a.x1 * L, a.y1 * L, w); grow(c.bbox, a.x2 * L, a.y2 * L, w);
  c.parts.push(`<path d="M${P(loop.start)} ${loop.segs.map((s) => `C${s.map(P).join(" ")}`).join(" ")} Z" fill="${a.fill ?? POCKET.fill}" stroke="${a.color ?? POCKET.line}" stroke-width="${fmt(w)}" stroke-linejoin="round"${a.dash ? ` stroke-dasharray="${fmt(w * 4)} ${fmt(w * 2.6)}"` : ""}/>`);
}

/** An energy diagram: bars, connectors, axis and the names of the states. */
function drawEnergies(c: Ctx, a: Arrow) {
  const d = drawProfile(c.doc, a), P = (p: { x: number; y: number }) => `${fmt(p.x)} ${fmt(p.y)}`;
  for (const ln of d.lines) {
    const q = ln.pts;
    c.parts.push(`<path d="M${P(q[0])} ${ln.curve ? `C${q.slice(1).map(P).join(" ")}` : `L${q.slice(1).map(P).join(" ")}`}" stroke="${ln.color}" stroke-width="${fmt(ln.w)}" fill="none"${ln.dash ? ` stroke-dasharray="${fmt(ln.w * 3.5)} ${fmt(ln.w * 2.5)}"` : ""}/>`);
    const e = q[q.length - 1], f = q[q.length - 2];
    if (ln.head) c.parts.push(curveHead(e.x, e.y - c.st.arrowHead * 0.3, e.x - f.x, e.y - f.y, c.st.arrowHead * (a.s ?? 1), ln.color, false));
    for (const p of q) grow(c.bbox, p.x, p.y, ln.w);
  }
  for (const t of d.texts) drawText(c, t);
}

/** The conditions beside an arrow, in points: for drawing, clicking and other file formats. */
export const arrowConditions = (doc: Doc, a: Arrow): ConditionBox[] => conditionBoxes(doc.style, a);

const doc0 = (c: Ctx) => c.doc;

function drawText(c: Ctx, t: TextBox) {
  const { st, L } = c;
  const size = (t.size ?? st.captionSize);
  const lines = t.text.split("\n");
  const lh = size * 1.2;
  if (t.box) {
    const b = textBoxBounds(doc0(c), t);
    const padX = size * 0.5, padY = size * 0.25;
    const r = t.box === "pill" ? (b.y1 - b.y0 + 2 * padY) / 2 : size * 0.15;
    c.parts.push(`<rect x="${fmt(b.x0 - padX)}" y="${fmt(b.y0 - padY)}" width="${fmt(b.x1 - b.x0 + 2 * padX)}" height="${fmt(b.y1 - b.y0 + 2 * padY)}" rx="${fmt(r)}" fill="${t.fill ?? "#D9D9D9"}"/>`);
    grow(c.bbox, b.x0 - padX, b.y0 - padY);
    grow(c.bbox, b.x1 + padX, b.y1 + padY);
  }
  const font = fontFamily(st.font, t.font);
  lines.forEach((ln, i) => {
    const { runs, width } = textLine(ln, size, font, t);
    const ox = t.x * L - (t.align === "left" ? 0 : t.align === "right" ? width : width / 2);
    const oy = t.y * L + size * 0.35 + i * lh;
    c.parts.push(runsSVG(runs, ox, oy, font, t.color ?? "#000000"));
    grow(c.bbox, ox, oy - size * 0.8, 0);
    grow(c.bbox, ox + width, oy + size * 0.3, 0);
  });
}

/** One line of a text box, with the box's own bold/italic/underline applied to every span. */
function textLine(ln: string, size: number, font: string, t: TextBox) {
  const spans = parseMarkup(ln, false).map((s) => ({ ...s, bold: s.bold || t.bold, italic: s.italic || t.italic, underline: s.underline || t.underline }));
  return layoutSpans(spans, size, font);
}

export function textBoxBounds(doc: Doc, t: TextBox): Box {
  const st = doc.style, L = st.bondLength;
  const size = t.size ?? st.captionSize;
  const lines = t.text.split("\n");
  const font = fontFamily(st.font, t.font);
  const w = Math.max(...lines.map((ln) => textLine(ln, size, font, t).width), size * 0.5);
  const x0 = t.x * L - (t.align === "left" ? 0 : t.align === "right" ? w : w / 2);
  const y0 = t.y * L - size * 0.6;
  return { x0, y0, x1: x0 + w, y1: y0 + size * 1.2 * lines.length };
}

function drawArrow(c: Ctx, a: Arrow) {
  const { st, L } = c;
  const col = a.color ?? "#000000";
  for (const b of conditionBoxes(st, a)) {
    c.parts.push(b.lines.map((ln) => runsSVG(ln.runs, ln.x, ln.y, st.font, "#000000")).join(""));
    grow(c.bbox, b.x0, b.y0); grow(c.bbox, b.x1, b.y1);
  }
  if (a.kind === "shape") {
    const sw = st.lineWidth * (a.s ?? 1) * (a.w ?? 1);
    const x1 = a.x1 * L, y1 = a.y1 * L, x2 = a.x2 * L, y2 = a.y2 * L;
    grow(c.bbox, Math.min(x1, x2), Math.min(y1, y2), sw);
    grow(c.bbox, Math.max(x1, x2), Math.max(y1, y2), sw);
    if (a.shape === "pocket") return; // drawn behind everything
    if (a.shape === "profile") { c.parts.push(`<g data-arrow="${a.id}">`); drawEnergies(c, a); c.parts.push(`</g>`); return; }
    if (a.shape === "ts") grow(c.bbox, Math.max(x1, x2) + Math.abs(y2 - y1) * 0.3, Math.min(y1, y2), 0);
    c.parts.push(`<g data-arrow="${a.id}">${shapeSVG(a.shape ?? "rect", x1, y1, x2, y2, col, sw, fontFamily(st.font), undefined, a.text)}</g>`);
    return;
  }
  const w = st.arrowWidth * (a.s ?? 1) * (a.w ?? 1);
  const x1 = a.x1 * L, y1 = a.y1 * L, x2 = a.x2 * L, y2 = a.y2 * L;
  const len = Math.hypot(x2 - x1, y2 - y1) || 1;
  const ux = (x2 - x1) / len, uy = (y2 - y1) / len, nx = -uy, ny = ux;
  const hl = st.arrowHead * (a.s ?? 1), hw = hl * 0.36;
  const hs = a.hs ?? (a.kind === "half" ? "half" : "full");
  const head = (hx: number, hy: number, dx: number, dy: number, half: 0 | 1 | -1 = 0, look: "full" | "open" | "half" = "full") => {
    const px = -dy, py = dx;
    const p1 = `${fmt(hx - dx * hl + px * hw)} ${fmt(hy - dy * hl + py * hw)}`;
    const p2 = `${fmt(hx - dx * hl - px * hw)} ${fmt(hy - dy * hl - py * hw)}`;
    const notch = `${fmt(hx - dx * hl * 0.75)} ${fmt(hy - dy * hl * 0.75)}`;
    if (look === "open") return `<path d="M${p1} L${fmt(hx)} ${fmt(hy)} L${p2}" stroke="${col}" stroke-width="${fmt(w)}" fill="none" stroke-linejoin="miter" stroke-linecap="round"/>`;
    if (look === "half" && !half) half = 1;
    if (half === 1) return `<path d="M${fmt(hx)} ${fmt(hy)} L${p1} L${notch} Z" fill="${col}"/>`;
    if (half === -1) return `<path d="M${fmt(hx)} ${fmt(hy)} L${p2} L${notch} Z" fill="${col}"/>`;
    return `<path d="M${fmt(hx)} ${fmt(hy)} L${p1} L${notch} L${p2} Z" fill="${col}"/>`;
  };
  grow(c.bbox, x1, y1, hl); grow(c.bbox, x2, y2, hl);
  const dash = a.dash ? ` stroke-dasharray="${fmt(w * 6)} ${fmt(w * 4)}"` : "";
  if (a.kind === "equilibrium" || a.kind === "unequal") {
    const g = hw * 0.9;
    const short = a.kind === "unequal" ? len * 0.22 : 0;
    c.parts.push(line(c, x1 + nx * g, y1 + ny * g, x2 + nx * g - ux * hl * 0.6, y2 + ny * g - uy * hl * 0.6, w, col, a.id, dash));
    c.parts.push(head(x2 + nx * g, y2 + ny * g, ux, uy, -1));
    const bx2 = x2 - ux * short, by2 = y2 - uy * short, bx1 = x1 + ux * short, by1 = y1 + uy * short;
    c.parts.push(line(c, bx2 - nx * g, by2 - ny * g, bx1 - nx * g + ux * hl * 0.6, by1 - ny * g + uy * hl * 0.6, w, col, a.id + 1, dash));
    c.parts.push(head(bx1 - nx * g, by1 - ny * g, -ux, -uy, -1));
    return;
  }
  if (a.kind === "retro") {
    const g = hw * 0.6;
    c.parts.push(line(c, x1 + nx * g, y1 + ny * g, x2 + nx * g - ux * g, y2 + ny * g - uy * g, w, col, a.id));
    c.parts.push(line(c, x1 - nx * g, y1 - ny * g, x2 - nx * g - ux * g, y2 - ny * g - uy * g, w, col, a.id + 1));
    c.parts.push(`<path d="M${fmt(x2 - ux * hl + nx * hw * 1.6)} ${fmt(y2 - uy * hl + ny * hw * 1.6)} L${fmt(x2)} ${fmt(y2)} L${fmt(x2 - ux * hl - nx * hw * 1.6)} ${fmt(y2 - uy * hl - ny * hw * 1.6)}" stroke="${col}" stroke-width="${fmt(w)}" fill="none"/>`);
    return;
  }
  if (a.kind === "line") {
    c.parts.push(line(c, x1, y1, x2, y2, w, col, a.id, a.dash ? ` stroke-dasharray="${fmt(w * 6)} ${fmt(w * 4)}"` : ""));
    return;
  }
  if (a.kind === "fork") {
    const P = (p: { x: number; y: number }, back = 0) => `${fmt(p.x * L - ux * back)} ${fmt(p.y * L - uy * back)}`, back = hs === "open" ? 0 : hl * 0.7;
    for (const g of forkPaths(a)) {
      grow(c.bbox, g.p3.x * L, g.p3.y * L, hl);
      c.parts.push(`<path d="M${P(g.p0)} L${P(g.split)} C${P(g.c1)} ${P(g.c2)} ${P(g.p3, back)}" stroke="${col}" stroke-width="${fmt(w)}" fill="none" stroke-linecap="round" stroke-linejoin="round"${dash}/>`);
      c.parts.push(head(g.p3.x * L, g.p3.y * L, ux, uy, 0, hs));
    }
    return;
  }
  if (a.kind === "bent") {
    const b = (a.bend ?? 0.45) * len;
    const vx = (x1 + x2) / 2 + nx * b, vy = (y1 + y2) / 2 + ny * b;
    const ex = x2 - vx, ey = y2 - vy, el = Math.hypot(ex, ey) || 1;
    const dx = ex / el, dy = ey / el;
    const sx = x2 - dx * hl * 0.7, sy = y2 - dy * hl * 0.7;
    grow(c.bbox, vx, vy, w);
    c.parts.push(`<path d="M${fmt(x1)} ${fmt(y1)} L${fmt(vx)} ${fmt(vy)} L${fmt(sx)} ${fmt(sy)}" stroke="${col}" stroke-width="${fmt(w)}" fill="none" stroke-linejoin="round" stroke-linecap="round"${dash}/>`);
    c.parts.push(head(x2, y2, dx, dy, 0, hs));
    return;
  }
  // straight arrows: reaction, resonance, no reaction, dipole, half
  const heads = a.kind === "resonance" ? "both" : a.heads ?? "end";
  const atEnd = heads === "end" || heads === "both", atStart = heads === "start" || heads === "both";
  const back = hs === "open" ? 0 : hl * 0.7;
  const s0 = atStart ? back : 0, s1 = atEnd ? back : 0;
  c.parts.push(line(c, x1 + ux * s0, y1 + uy * s0, x2 - ux * s1, y2 - uy * s1, w, col, a.id, dash));
  if (atEnd) c.parts.push(head(x2, y2, ux, uy, 0, hs));
  if (atStart) c.parts.push(head(x1, y1, -ux, -uy, 0, hs));
  if (a.kind === "noreaction") {
    const mx = (x1 + x2) / 2, my = (y1 + y2) / 2, k = hl * 0.75;
    const d1x = (ux + nx) * k * 0.7, d1y = (uy + ny) * k * 0.7, d2x = (ux - nx) * k * 0.7, d2y = (uy - ny) * k * 0.7;
    c.parts.push(`<path d="M${fmt(mx - d1x)} ${fmt(my - d1y)} L${fmt(mx + d1x)} ${fmt(my + d1y)} M${fmt(mx - d2x)} ${fmt(my - d2y)} L${fmt(mx + d2x)} ${fmt(my + d2y)}" stroke="${col}" stroke-width="${fmt(w)}" stroke-linecap="round"/>`);
  }
  for (const b of arrowBranches(a)) c.parts.push(sideBranch(c, b, branchStroke(st, a), col));
  if (a.kind === "dipole") {
    const k = hw * 1.1, o = hl * 0.35;
    c.parts.push(`<path d="M${fmt(x1 + ux * o + nx * k)} ${fmt(y1 + uy * o + ny * k)} L${fmt(x1 + ux * o - nx * k)} ${fmt(y1 + uy * o - ny * k)}" stroke="${col}" stroke-width="${fmt(w)}" stroke-linecap="round"/>`);
  }
}

/** A branch off a main arrow: "in" sweeps in and merges into the shaft, "out" peels off and ends in a head. */
function sideBranch(c: Ctx, b: Branch, { w, hl }: { w: number; hl: number }, col: string): string {
  const { L } = c, P = (x: number, y: number) => `${fmt(x)} ${fmt(y)}`;
  const px = b.on.x * L, py = b.on.y * L, kx = b.ctrl.x * L, ky = b.ctrl.y * L, ex = b.far.x * L, ey = b.far.y * L;
  const path = (d: string) => `<path d="${d}" stroke="${col}" stroke-width="${fmt(w)}" fill="none" stroke-linecap="round"/>`;
  if (b.kind === "in") {
    grow(c.bbox, ex, ey, w);
    return path(`M${P(ex, ey)} Q${P(kx, ky)} ${P(px, py)}`);
  }
  // direction at the end of the quadratic: from the control point to the end
  const dx = ex - kx, dy = ey - ky, dl = Math.hypot(dx, dy) || 1, ux = dx / dl, uy = dy / dl, hw = hl * 0.36;
  grow(c.bbox, ex, ey, hl);
  return path(`M${P(px, py)} Q${P(kx, ky)} ${P(ex - ux * hl * 0.7, ey - uy * hl * 0.7)}`) +
    `<path d="M${P(ex, ey)} L${P(ex - ux * hl - uy * hw, ey - uy * hl + ux * hw)} L${P(ex - ux * hl * 0.75, ey - uy * hl * 0.75)} L${P(ex - ux * hl + uy * hw, ey - uy * hl - ux * hw)} Z" fill="${col}"/>`;
}

/** Arrowhead at (x, y) pointing along (dx, dy); half = one barb (fishhook). */
function curveHead(x: number, y: number, dx: number, dy: number, hl: number, col: string, half: boolean): string {
  const L = Math.hypot(dx, dy) || 1;
  const ux = dx / L, uy = dy / L, nx = -uy, ny = ux;
  const hw = hl * 0.38;
  const b1 = `${fmt(x - ux * hl + nx * hw)} ${fmt(y - uy * hl + ny * hw)}`;
  const b2 = `${fmt(x - ux * hl - nx * hw)} ${fmt(y - uy * hl - ny * hw)}`;
  const notch = `${fmt(x - ux * hl * 0.72)} ${fmt(y - uy * hl * 0.72)}`;
  if (half) return `<path d="M${fmt(x)} ${fmt(y)} L${b1} L${notch} Z" fill="${col}"/>`;
  return `<path d="M${fmt(x)} ${fmt(y)} L${b1} L${notch} L${b2} Z" fill="${col}"/>`;
}

function drawCurve(c: Ctx, k: CurvedArrow) {
  const g = curveGeom(c.idx, k, (id) => inBonds(c.labels.get(id), c.L));
  if (!g) return;
  const { st, L } = c;
  const col = k.color ?? "#000000";
  const w = st.arrowWidth * (k.s ?? 1);
  const hl = st.arrowHead * (k.s ?? 1) * 0.9;
  const P = (p: { x: number; y: number }) => `${fmt(p.x * L)} ${fmt(p.y * L)}`;
  // stop the line inside the head so its end doesn't poke through the tip
  const dx = g.p3.x - g.c2.x, dy = g.p3.y - g.c2.y;
  const len = Math.hypot(dx, dy) || 1;
  const back = (hl * 0.6) / L;
  const end = { x: g.p3.x - (dx / len) * back, y: g.p3.y - (dy / len) * back };
  const c2 = { x: g.c2.x - (dx / len) * back, y: g.c2.y - (dy / len) * back };
  c.parts.push(`<path d="M${P(g.p0)} C${P(g.c1)} ${P(c2)} ${P(end)}" stroke="${col}" stroke-width="${fmt(w)}" fill="none" stroke-linecap="round"/>`);
  c.parts.push(curveHead(g.p3.x * L, g.p3.y * L, dx, dy, hl, col, k.head === "half"));
  for (const p of [g.p0, g.cp, g.p3]) grow(c.bbox, p.x * L, p.y * L, hl);
}

function drawArc(c: Ctx, a: Arc) {
  const { st, L } = c;
  const col = a.color ?? "#808080";
  const w = a.w ?? st.arrowWidth * 5;
  const span = norm(a.a1 - a.a0);
  const r = a.r * L;
  const hl = w * 3.2, hw = w * 1.7;
  const caption = arcCaption(c.doc, a);
  if (a.eq) {
    // two opposite half-headed lines; the outer one goes the arc's way
    const q = reversible(w);
    for (const outer of [true, false]) {
      const R = r + (outer ? q.off : -q.off), cut = !outer && a.eq === "unequal" ? span * q.short : 0;
      const t0 = a.a0 + cut, t1 = a.a0 + span - cut, back = outer === !!a.rev, h = (q.w * 4.6) / R;
      const P = (t: number, d = 0) => `${fmt(a.x * L + (R + d) * Math.cos(t))} ${fmt(a.y * L + (R + d) * Math.sin(t))}`;
      const s0 = back ? t0 + h * 0.5 : t0, s1 = back ? t1 : t1 - h * 0.5;
      c.parts.push(`<path d="M${P(s0)} A${fmt(R)} ${fmt(R)} 0 ${s1 - s0 > Math.PI ? 1 : 0} 1 ${P(s1)}" stroke="${col}" stroke-width="${fmt(q.w)}" fill="none"/>`);
      const tip = back ? t0 : t1, dir = back ? 1 : -1, o = outer ? 1 : -1;
      c.parts.push(`<path d="M${P(tip, -o * q.w / 2)} L${P(tip + dir * h * 1.1, o * q.w * 2.3)} L${P(tip + dir * h * 0.8, -o * q.w / 2)} Z" fill="${col}"/>`);
    }
  }
  // shorten the arc under the head
  const headAng = a.head !== false ? hl / r : 0;
  const s = a.a0 + (a.rev ? headAng * 0.75 : 0), e = a.a0 + span - (a.rev ? 0 : headAng * 0.75);
  const pt = (t: number) => `${fmt(a.x * L + r * Math.cos(t))} ${fmt(a.y * L + r * Math.sin(t))}`;
  if (!a.eq) c.parts.push(`<path d="M${pt(s)} A${fmt(r)} ${fmt(r)} 0 ${span - headAng > Math.PI ? 1 : 0} 1 ${pt(e)}" stroke="${col}" stroke-width="${fmt(w)}" fill="none" stroke-linecap="round"/>`);
  if (a.head !== false && !a.eq) {
    const tip = a.rev ? a.a0 : a.a0 + span;
    const tx = a.x * L + r * Math.cos(tip), ty = a.y * L + r * Math.sin(tip);
    // direction of travel at the tip, bent slightly to follow the circle
    const back = a.rev ? tip + headAng : tip - headAng;
    const bx = a.x * L + r * Math.cos(back), by = a.y * L + r * Math.sin(back);
    const ux = tx - bx, uy = ty - by, ul = Math.hypot(ux, uy) || 1;
    const nx = -uy / ul, ny = ux / ul;
    c.parts.push(`<path d="M${fmt(tx)} ${fmt(ty)} L${fmt(bx + nx * hw)} ${fmt(by + ny * hw)} L${fmt(bx - nx * hw)} ${fmt(by - ny * hw)} Z" fill="${col}" stroke="${col}" stroke-width="${fmt(w * 0.3)}" stroke-linejoin="round"/>`);
  }
  for (const b of arcBranches(a)) c.parts.push(sideBranch(c, b, branchStroke(st, a), col));
  for (let i = 0; i <= 8; i++) {
    const t = a.a0 + (span * i) / 8;
    grow(c.bbox, a.x * L + r * Math.cos(t), a.y * L + r * Math.sin(t), w + hw);
  }
  if (caption) drawText(c, caption);
}

/** Halo behind highlighted atoms and bonds: one group with the opacity, so overlaps don't darken. */
function drawHighlight(c: Ctx, h: Highlight) {
  const { L } = c;
  const w = L * 0.5;
  const parts: string[] = [];
  for (const id of h.bonds) {
    const b = c.idx.bond.get(id);
    const A = b && c.idx.atom.get(b.a), B = b && c.idx.atom.get(b.b);
    if (!A || !B) continue;
    parts.push(`M${fmt(A.x * L)} ${fmt(A.y * L)}L${fmt(B.x * L)} ${fmt(B.y * L)}`);
    grow(c.bbox, A.x * L, A.y * L, w / 2);
    grow(c.bbox, B.x * L, B.y * L, w / 2);
  }
  const dots = h.atoms
    .map((id) => c.idx.atom.get(id))
    .filter((a): a is Atom => !!a)
    .map((a) => {
      grow(c.bbox, a.x * L, a.y * L, w * 0.6);
      return `<circle cx="${fmt(a.x * L)}" cy="${fmt(a.y * L)}" r="${fmt(w * 0.6)}" fill="${h.color}"/>`;
    });
  c.parts.push(
    `<g opacity="${h.opacity ?? 0.45}">${parts.length ? `<path d="${parts.join("")}" stroke="${h.color}" stroke-width="${fmt(w)}" stroke-linecap="round" stroke-linejoin="round" fill="none"/>` : ""}${dots.join("")}</g>`,
  );
}

/** A colour mixed with white, for shading that must stay opaque (PDF gradients drop stop opacity). */
export function onWhite(c: string, opacity: number): string {
  let h = c.trim();
  if (/^#[0-9a-f]{3}$/i.test(h)) h = "#" + h[1] + h[1] + h[2] + h[2] + h[3] + h[3];
  if (!/^#[0-9a-f]{6}$/i.test(h)) h = "#808080";
  const ch = (i: number) => Math.round(255 - (255 - parseInt(h.slice(i, i + 2), 16)) * Math.min(1, Math.max(0, opacity))).toString(16).padStart(2, "0");
  return ("#" + ch(1) + ch(3) + ch(5)).toUpperCase();
}

/** Delocalised electrons in a ring: a circle, dashed circle or dashed arc, and a charge sign. */
function drawRingMark(c: Ctx, r: RingMark) {
  const { L, st } = c;
  const pts = r.atoms.map((id) => c.idx.atom.get(id)).filter((a): a is Atom => !!a);
  if (pts.length < 3) return;
  const cx = pts.reduce((s, a) => s + a.x, 0) / pts.length, cy = pts.reduce((s, a) => s + a.y, 0) / pts.length;
  // inscribed distance: centre to the nearest bond middle
  let apo = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    apo = Math.min(apo, Math.hypot((p.x + q.x) / 2 - cx, (p.y + q.y) / 2 - cy));
  }
  const rad = apo * (pts.length === 5 ? 0.6 : 0.64) * L;
  const col = r.color ?? "#000000";
  const w = st.lineWidth;
  const dash = r.dashed ? ` stroke-dasharray="${fmt(w * 2.6)} ${fmt(w * 2.2)}"` : "";
  const X = cx * L, Y = cy * L;
  const span = r.span?.map((id) => c.idx.atom.get(id)).filter((a): a is Atom => !!a);
  if (span && span.length >= 2) {
    // arc from the first span atom's direction to the last, through the middle ones
    const ang = (a: Atom) => Math.atan2(a.y - cy, a.x - cx);
    const a0 = ang(span[0]), a1 = ang(span[span.length - 1]), am = ang(span[Math.floor(span.length / 2)]);
    const norm2 = (t: number) => ((t % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
    const sweep = norm2(am - a0) <= norm2(a1 - a0) ? 1 : 0; // go the way that passes the middle atom
    const large = (sweep ? norm2(a1 - a0) : norm2(a0 - a1)) > Math.PI ? 1 : 0;
    // pull the ends in a little so the arc reads as part of the ring, not a full circle
    const pull = 0.12 * (sweep ? 1 : -1);
    const s0 = a0 + pull, s1 = a1 - pull;
    c.parts.push(`<path d="M${fmt(X + rad * Math.cos(s0))} ${fmt(Y + rad * Math.sin(s0))}A${fmt(rad)} ${fmt(rad)} 0 ${large} ${sweep} ${fmt(X + rad * Math.cos(s1))} ${fmt(Y + rad * Math.sin(s1))}" fill="none" stroke="${col}" stroke-width="${fmt(w)}"${dash} stroke-linecap="round"/>`);
  } else {
    c.parts.push(`<circle cx="${fmt(X)}" cy="${fmt(Y)}" r="${fmt(rad)}" fill="none" stroke="${col}" stroke-width="${fmt(w)}"${dash}/>`);
  }
  if (r.sign) {
    const size = st.fontSize * 0.9;
    c.parts.push(`<text x="${fmt(X)}" y="${fmt(Y + size * 0.35)}" font-family="${esc(fontFamily(st.font))}" font-size="${fmt(size)}" text-anchor="middle" fill="${col}">${esc(r.sign)}</text>`);
  }
}

function drawFill(c: Ctx, f: RingFill) {
  const { L } = c;
  const pts = f.atoms.map((id) => c.idx.atom.get(id)).filter((a): a is Atom => !!a);
  if (pts.length < 3) return;
  const d = "M" + pts.map((a) => `${fmt(a.x * L)} ${fmt(a.y * L)}`).join("L") + "Z";
  if (f.gradient) {
    const cx = pts.reduce((s, a) => s + a.x, 0) / pts.length, cy = pts.reduce((s, a) => s + a.y, 0) / pts.length;
    const r = Math.max(...pts.map((a) => Math.hypot(a.x - cx, a.y - cy))) * L;
    const id = `rf${f.id}`;
    const o = f.opacity ?? 0.85;
    c.parts.push(
      `<defs><radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${fmt(cx * L)}" cy="${fmt(cy * L)}" r="${fmt(r)}"><stop offset="0" stop-color="${onWhite(f.color, o * 0.15)}"/><stop offset="1" stop-color="${onWhite(f.color, o)}"/></radialGradient></defs><path d="${d}" fill="url(#${id})"/>`,
    );
  } else c.parts.push(`<path d="${d}" fill="${f.color}" fill-opacity="${f.opacity ?? 0.3}"/>`);
  for (const a of pts) grow(c.bbox, a.x * L, a.y * L);
}

export function renderDoc(doc: Doc, idx = new Index(doc), morph?: Map<number, number>, live = false): Rendered {
  const st = doc.style;
  // atoms shown as 3D models are not drawn in 2D
  const hidden = new Set<number>();
  for (const m of doc.models ?? []) for (const id of m.atoms) hidden.add(id);
  const c: Ctx = { doc, idx, st, L: st.bondLength, labels: new Map(), parts: [], bbox: { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }, live, cip: new Map(doc.stereo?.atoms) };
  const layouts = new Map<number, LabelLayout>();
  for (const a of doc.atoms) {
    if (hidden.has(a.id) || !hasLabel(idx, a)) continue;
    const lay = layoutAtomLabel(c, a);
    layouts.set(a.id, lay);
    c.labels.set(a.id, lay.box);
  }
  for (const r of doc.rings ?? []) {
    const path = r.span && r.span.length >= 2 ? r.span : [...r.atoms, r.atoms[0]];
    for (let i = 0; i + 1 < path.length; i++) {
      const b = idx.bondBetween(path[i], path[i + 1]);
      if (b) (c.marked ??= new Set()).add(b.id);
    }
  }
  const pictures = doc.arrows.filter((a) => a.shape === "image" || a.shape === "pocket");
  if (pictures.length) {
    c.parts.push(`<g class="pictures">`);
    for (const a of pictures) (a.shape === "pocket" ? drawPocket : drawPicture)(c, a);
    c.parts.push(`</g>`);
  }
  c.parts.push(`<g class="highlights">`);
  // halos and ring shading belong to the 2D drawing: skip them for molecules shown in 3D
  for (const h of doc.highlights ?? []) if (!h.atoms.some((id) => hidden.has(id))) drawHighlight(c, h);
  c.parts.push(`</g><g class="fills">`);
  for (const f of doc.fills ?? []) if (!f.atoms.some((id) => hidden.has(id))) drawFill(c, f);
  c.parts.push(`</g><g class="arcs">`);
  for (const a of doc.arcs ?? []) if (a.textAt !== "on") drawArc(c, a);
  // tags cover the circles they sit on
  for (const a of doc.arcs ?? []) if (a.textAt === "on") drawArc(c, a);
  c.parts.push(`</g><g class="bonds">`);
  for (const b of doc.bonds) if (!hidden.has(b.a) || !hidden.has(b.b)) drawBond(c, b);
  for (const r of doc.rings ?? []) if (!r.atoms.some((id) => hidden.has(id))) drawRingMark(c, r);
  for (const [id, label] of doc.stereo?.bonds ?? []) {
    const b = idx.bond.get(id);
    if (b && !hidden.has(b.a) && !hidden.has(b.b)) drawBondStereo(c, b, label);
  }
  c.parts.push(`</g><g class="models">`);
  for (const m of doc.models ?? []) {
    const r = modelSVG(doc, m, c.L, morph?.get(m.id) ?? 1);
    c.parts.push(r.svg);
    grow(c.bbox, r.box.x0, r.box.y0); grow(c.bbox, r.box.x1, r.box.y1);
  }
  c.parts.push(`</g><g class="atoms">`);
  for (const a of doc.atoms) {
    if (hidden.has(a.id)) continue;
    const lay = layouts.get(a.id);
    if (lay) {
      c.parts.push(runsSVG(lay.runs, lay.ox, lay.oy, st.font, atomColour(a, st)));
      grow(c.bbox, lay.box.x0, lay.box.y0); grow(c.bbox, lay.box.x1, lay.box.y1);
    } else {
      grow(c.bbox, a.x * c.L, a.y * c.L, st.lineWidth);
    }
    drawAtomDecor(c, a);
  }
  c.parts.push(`</g><g class="arrows">`);
  for (const a of doc.arrows) if (a.shape !== "image") drawArrow(c, a);
  c.parts.push(`</g><g class="texts">`);
  for (const t of doc.texts) drawText(c, t);
  c.parts.push(`</g><g class="curves">`);
  for (const k of doc.curves ?? []) drawCurve(c, k);
  c.parts.push(`</g>`);
  if (!isFinite(c.bbox.x0)) c.bbox = { x0: 0, y0: 0, x1: 0, y1: 0 };
  return { body: c.parts.join(""), bbox: c.bbox, labels: c.labels };
}

/** A standalone SVG document, cropped to the drawing with a margin (points). */
export function toSVG(doc: Doc, margin = 4, background?: string): string {
  // the "?" of an undefined stereocentre is a note to the author, not part of the figure
  const r = renderDoc(doc.stereo ? { ...doc, stereo: { ...doc.stereo, atoms: doc.stereo.atoms.filter(([, l]) => l !== "?") } } : doc);
  const x0 = r.bbox.x0 - margin, y0 = r.bbox.y0 - margin;
  const w = Math.max(1, r.bbox.x1 - r.bbox.x0 + 2 * margin), h = Math.max(1, r.bbox.y1 - r.bbox.y0 + 2 * margin);
  const bg = background ? `<rect x="${fmt(x0)}" y="${fmt(y0)}" width="${fmt(w)}" height="${fmt(h)}" fill="${background}"/>` : "";
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${fmt(w)}pt" height="${fmt(h)}pt" viewBox="${fmt(x0)} ${fmt(y0)} ${fmt(w)} ${fmt(h)}">${bg}${r.body}</svg>\n`;
}
