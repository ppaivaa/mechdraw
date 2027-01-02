// The spaces of a catalytic cycle: one before every arc, where a species is drawn. A space belongs to
// its arc (Arc.slot), so it moves, copies and disappears with the cycle. What is drawn in it is
// ordinary drawing: a space holds whatever has its middle inside it.

import type { Anchor, Arc, Doc } from "../model/types";
import { Index, clone, emptyDoc, medianBondLength, newId, removeAtoms } from "../model/doc";
import type { Pt } from "../model/geometry";
import { mergeInto, noneAdded, type Added } from "../model/merge";
import { cycleArcs, norm } from "../render/curves";
import { renderDoc, textBoxBounds } from "../render/svg";
import { hits, layoutCycle, type Box } from "./cycle";

/** Room for one species when the cycle is new, in bond lengths. */
export const SLOT = { w: 10, h: 7 };

export interface SlotBox extends Box { arc: number; x: number; y: number }

export function slotBox(a: Arc): SlotBox | null {
  if (!a.slot) return null;
  const t = a.a0 - a.slot.back, x = a.x + a.r * Math.cos(t), y = a.y + a.r * Math.sin(t);
  const w = (a.slot.w * a.r) / 2, h = (a.slot.h * a.r) / 2;
  return { arc: a.id, x, y, x0: x - w, x1: x + w, y0: y - h, y1: y + h };
}
export const slotBoxes = (doc: Doc): SlotBox[] => doc.arcs.flatMap((a) => slotBox(a) ?? []);

/** An empty cycle around the origin with a space before every arc. Radius or gap can be fixed; the spaces adapt. */
export function emptyCycle(n: number, opts: { r?: number; gapDeg?: number } = {}): Omit<Arc, "id">[] {
  const sizes = (k: number) => Array.from({ length: n }, () => ({ w: SLOT.w * k, h: SLOT.h * k }));
  const withSlots = (r: number, arcs: { a0: number; a1: number }[], angles: number[], k: number) =>
    arcs.map((a, i) => ({ x: 0, y: 0, r, a0: a.a0, a1: a.a1, head: true, slot: { w: (SLOT.w * k) / r, h: (SLOT.h * k) / r, back: a.a0 - angles[i] } }));
  if (!opts.r && !opts.gapDeg) {
    const l = layoutCycle(sizes(1), { minArc: 6 });
    return withSlots(l.r, l.arcs, l.angles, 1);
  }
  const r = opts.r || layoutCycle(sizes(1), { minArc: 6 }).r;
  const angles = Array.from({ length: n }, (_, i) => -Math.PI / 2 + (i * 2 * Math.PI) / n);
  let last: Omit<Arc, "id">[] = [];
  for (let k = 1; k > 0.1; k -= 0.05) {
    // the largest spaces that leave the arcs free and don't touch each other
    const l = opts.gapDeg ? null : layoutCycle(sizes(k), { r });
    last = withSlots(r, l?.arcs ?? cycleArcs(0, 0, r, n, opts.gapDeg!), l?.angles ?? angles, k);
    const boxes = last.map((a, i) => slotBox({ ...a, id: i })!);
    const apart = boxes.every((b, i) => boxes.every((c, j) => j <= i || !hits(b, c, 0.5)));
    const clear = last.every((a) => a.a1 - a.a0 > (l ? Math.min(0.35, 3 / r) : 0.02) && [a.a0, a.a1].every((t) => {
      const x = r * Math.cos(t), y = r * Math.sin(t);
      return !boxes.some((b) => hits(b, { x0: x, y0: y, x1: x, y1: y }, 0.1));
    }));
    if (apart && clear) break;
  }
  return last;
}

/** What is drawn in a box: whole molecules, captions, arrows and curved arrows with their middle inside. */
export function contentsOf(doc: Doc, idx: Index, box: Box): Added {
  const s = noneAdded(), L = doc.style.bondLength;
  const inside = (p: Pt) => p.x >= box.x0 && p.x <= box.x1 && p.y >= box.y0 && p.y <= box.y1;
  for (const f of idx.fragments()) {
    const at = f.map((id) => idx.atom.get(id)!), xs = at.map((a) => a.x), ys = at.map((a) => a.y);
    if (inside({ x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 })) f.forEach((id) => s.atoms.add(id));
  }
  for (const b of doc.bonds) if (s.atoms.has(b.a) && s.atoms.has(b.b)) s.bonds.add(b.id);
  for (const t of doc.texts) { const b = textBoxBounds(doc, t); if (inside({ x: (b.x0 + b.x1) / 2 / L, y: (b.y0 + b.y1) / 2 / L })) s.texts.add(t.id); }
  for (const a of doc.arrows) if (inside({ x: a.x1, y: a.y1 }) && inside({ x: a.x2, y: a.y2 })) s.arrows.add(a.id);
  const on = (e: Anchor) => (e.kind === "point" ? inside(e) : e.kind === "atom" ? s.atoms.has(e.id) : e.kind === "gap" ? s.atoms.has(e.a) && s.atoms.has(e.b) : s.bonds.has(e.id));
  for (const k of doc.curves) if (on(k.from) && on(k.to)) s.curves.add(k.id);
  return s;
}
export const isEmpty = (s: Added) => !(s.atoms.size + s.texts.size + s.arrows.size + s.curves.size);

/** The chosen things as a drawing of their own, with the same ids. */
function take(doc: Doc, s: Added): Doc {
  const all = (xs: number[]) => xs.length > 0 && xs.every((x) => s.atoms.has(x));
  return clone({
    ...emptyDoc(doc.style), nextId: doc.nextId,
    atoms: doc.atoms.filter((a) => s.atoms.has(a.id)), bonds: doc.bonds.filter((b) => s.bonds.has(b.id)), texts: doc.texts.filter((t) => s.texts.has(t.id)),
    arrows: doc.arrows.filter((a) => s.arrows.has(a.id)), curves: doc.curves.filter((k) => s.curves.has(k.id)),
    fills: (doc.fills ?? []).filter((f) => all(f.atoms)), rings: (doc.rings ?? []).filter((r) => all(r.atoms)),
    highlights: (doc.highlights ?? []).filter((h) => all(h.atoms)), models: (doc.models ?? []).filter((m) => all(m.atoms)),
  });
}

function drop(doc: Doc, s: Added): void {
  doc.fills = doc.fills?.filter((f) => !f.atoms.some((id) => s.atoms.has(id)));
  doc.rings = doc.rings?.filter((r) => !r.atoms.some((id) => s.atoms.has(id)));
  doc.highlights = doc.highlights?.filter((h) => !h.atoms.some((id) => s.atoms.has(id)));
  doc.models = doc.models?.filter((m) => !m.atoms.some((id) => s.atoms.has(id)));
  doc.curves = doc.curves.filter((k) => !s.curves.has(k.id));
  doc.texts = doc.texts.filter((t) => !s.texts.has(t.id));
  doc.arrows = doc.arrows.filter((a) => !s.arrows.has(a.id));
  removeAtoms(doc, s.atoms);
}

/** Resize a drawing about the origin like a picture: positions, line widths and text alike. */
function resize(d: Doc, k: number, look = k): void {
  if (Math.abs(k - 1) < 1e-6 && Math.abs(look - 1) < 1e-6) return;
  const by = (v: number | undefined) => { const x = (v ?? 1) * look; return Math.abs(x - 1) < 1e-3 ? undefined : x; };
  for (const a of d.atoms) { a.x *= k; a.y *= k; a.s = by(a.s); }
  for (const b of d.bonds) b.s = by(b.s);
  for (const t of d.texts) { t.x *= k; t.y *= k; t.size = (t.size ?? d.style.captionSize) * look; }
  for (const a of d.arrows) { a.x1 *= k; a.y1 *= k; a.x2 *= k; a.y2 *= k; a.s = by(a.s); }
  for (const c of d.curves) { for (const e of [c.from, c.to]) if (e.kind === "point") { e.x *= k; e.y *= k; } c.cx *= k; c.cy *= k; c.s = by(c.s); }
  for (const a of d.arcs) { a.x *= k; a.y *= k; a.r *= k; a.w = (a.w ?? d.style.arrowWidth * 5) * look; if (a.text) a.ts = (a.ts ?? d.style.captionSize) * look; }
}

function shift(d: Doc, dx: number, dy: number, s?: Added): void {
  for (const a of d.atoms) if (!s || s.atoms.has(a.id)) { a.x += dx; a.y += dy; }
  for (const t of d.texts) if (!s || s.texts.has(t.id)) { t.x += dx; t.y += dy; }
  for (const a of d.arrows) if (!s || s.arrows.has(a.id)) { a.x1 += dx; a.y1 += dy; a.x2 += dx; a.y2 += dy; }
  for (const c of d.curves) if (!s || s.curves.has(c.id)) for (const e of [c.from, c.to]) if (e.kind === "point") { e.x += dx; e.y += dy; }
  if (!s) for (const a of d.arcs) { a.x += dx; a.y += dy; }
}

/** The drawing in an arc's space at full size around the origin, ready to be edited on its own. */
export function openSlot(doc: Doc, arcId: number): Doc {
  const box = slotBox(doc.arcs.find((a) => a.id === arcId)!)!;
  const d = take(doc, contentsOf(doc, new Index(doc), box));
  shift(d, -box.x, -box.y);
  if (d.bonds.length) {
    const k = medianBondLength(d);
    // line widths and text only grow back if they were shrunk with the drawing
    const look = [...d.bonds].map((b) => b.s ?? 1).sort((a, b) => a - b)[d.bonds.length >> 1];
    if (Math.abs(k - 1) > 0.02) resize(d, 1 / k, Math.abs(look - k) < 0.03 ? 1 / k : 1);
  }
  return d;
}

/** How large a drawing comes out in an arc's space: 1 when it fits at full size. */
export function fitScale(doc: Doc, arcId: number, content: Doc): number {
  const a = doc.arcs.find((x) => x.id === arcId)!;
  const b = size(content);
  return b ? Math.min(1, (a.slot!.w * a.r) / b.w, (a.slot!.h * a.r) / b.h) : 1;
}

function size(d: Doc) {
  const b = renderDoc(d).bbox, L = d.style.bondLength;
  if (!isFinite(b.x0) || b.x1 <= b.x0) return null;
  return { x: (b.x0 + b.x1) / 2 / L, y: (b.y0 + b.y1) / 2 / L, w: (b.x1 - b.x0) / L, h: (b.y1 - b.y0) / L };
}

/**
 * The whole drawing with `content` in the space of an arc, in place of what was there. It is shrunk to
 * fit like a picture or, with `grow`, kept at full size while the cycle is made larger around it.
 */
export function closeSlot(doc: Doc, arcId: number, content: Doc, grow = false): Doc {
  const d = clone(doc);
  d.style = { ...content.style };
  drop(d, contentsOf(doc, new Index(doc), slotBox(doc.arcs.find((a) => a.id === arcId)!)!));
  const c = clone(content), b = size(c);
  if (!b) return d;
  shift(c, -b.x, -b.y);
  const k = fitScale(doc, arcId, content);
  if (grow && k < 1) makeRoom(d, arcId, b);
  else resize(c, k);
  const to = slotBox(d.arcs.find((a) => a.id === arcId)!)!;
  mergeInto(d, c, to.x, to.y);
  d.nextId = Math.max(d.nextId, newId(d));
  return d;
}

/** The arcs of the same circle, in order from the space nearest the top. */
export function ringOf(doc: Doc, arcId: number): Arc[] {
  const a = doc.arcs.find((x) => x.id === arcId)!;
  const ring = doc.arcs.filter((b) => b.slot && Math.hypot(a.x - b.x, a.y - b.y) < 0.01 && Math.abs(a.r - b.r) < 0.01);
  const from = (b: Arc) => { const t = norm(b.a0 - b.slot!.back + Math.PI / 2); return t > 2 * Math.PI - 0.3 ? t - 2 * Math.PI : t; };
  return ring.sort((p, q) => from(p) - from(q));
}

/** Enlarge a cycle until the space of one arc holds a drawing of this size; everything moves along. */
function makeRoom(d: Doc, arcId: number, need: { w: number; h: number }): void {
  const ring = ringOf(d, arcId), idx = new Index(d);
  const old = ring.map((a) => slotBox(a)!), held = old.map((b) => contentsOf(d, idx, b));
  const mids = ring.map((a) => { const t = a.a0 + norm(a.a1 - a.a0) / 2; return { x: a.x + a.r * Math.cos(t), y: a.y + a.r * Math.sin(t) }; });
  // the names and arrows beside each arc go with it
  const beside = ring.map(() => noneAdded()), L = d.style.bondLength, r = ring[0].r;
  const nearest = (p: Pt) => { let best = 0; mids.forEach((m, i) => { if (Math.hypot(m.x - p.x, m.y - p.y) < Math.hypot(mids[best].x - p.x, mids[best].y - p.y)) best = i; }); return Math.hypot(mids[best].x - p.x, mids[best].y - p.y) < Math.min(5, r * 0.6) ? best : -1; };
  for (const t of d.texts) if (!held.some((h) => h.texts.has(t.id))) { const b = textBoxBounds(d, t), i = nearest({ x: (b.x0 + b.x1) / 2 / L, y: (b.y0 + b.y1) / 2 / L }); if (i >= 0) beside[i].texts.add(t.id); }
  for (const a of d.arrows) if (!held.some((h) => h.arrows.has(a.id))) { const i = nearest({ x: (a.x1 + a.x2) / 2, y: (a.y1 + a.y2) / 2 }); if (i >= 0) beside[i].arrows.add(a.id); }
  const sizes = ring.map((a) => (a.id === arcId ? { w: Math.max(need.w + 0.2, a.slot!.w * r), h: Math.max(need.h + 0.2, a.slot!.h * r) } : { w: a.slot!.w * r, h: a.slot!.h * r }));
  const l = layoutCycle(sizes, { minArc: Math.max(4, ...ring.map((a) => Math.min(6, norm(a.a1 - a.a0) * r))), minR: Math.max(4, r) });
  ring.forEach((a, i) => {
    Object.assign(a, { r: l.r, a0: l.arcs[i].a0, a1: l.arcs[i].a1, slot: { w: sizes[i].w / l.r, h: sizes[i].h / l.r, back: l.arcs[i].a0 - l.angles[i] } });
    const b = slotBox(a)!, t = (a.a0 + a.a1) / 2;
    shift(d, b.x - old[i].x, b.y - old[i].y, held[i]);
    shift(d, a.x + a.r * Math.cos(t) - mids[i].x, a.y + a.r * Math.sin(t) - mids[i].y, beside[i]);
  });
}
