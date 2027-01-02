import type { Anchor, Doc } from "./types";
import type { Pt } from "./geometry";
import { clone, newId } from "./doc";

/** Ids of the things a merge added, by kind. */
export interface Added { atoms: Set<number>; bonds: Set<number>; texts: Set<number>; arrows: Set<number>; curves: Set<number>; arcs: Set<number> }

export const noneAdded = (): Added => ({ atoms: new Set(), bonds: new Set(), texts: new Set(), arrows: new Set(), curves: new Set(), arcs: new Set() });

/** Copy everything in `src` into `d` with new ids, moved by (dx, dy). */
export function mergeInto(d: Doc, src: Doc, dx = 0, dy = 0, s: Added = noneAdded()): Added {
  const c = clone(src);
  const atom = new Map<number, number>(), bond = new Map<number, number>();
  const fresh = (set?: Set<number>) => { const id = newId(d); set?.add(id); return id; };
  const move = (p: Pt) => ({ x: p.x + dx, y: p.y + dy });
  for (const a of c.atoms) { const id = fresh(s.atoms); atom.set(a.id, id); d.atoms.push({ ...a, ...move(a), id }); }
  for (const b of c.bonds) { const id = fresh(s.bonds); bond.set(b.id, id); d.bonds.push({ ...b, id, a: atom.get(b.a)!, b: atom.get(b.b)! }); }
  for (const t of c.texts) d.texts.push({ ...t, ...move(t), id: fresh(s.texts), ...(t.cpd ? { cpd: { ...t.cpd, atom: t.cpd.atom === undefined ? undefined : atom.get(t.cpd.atom) } } : {}) });
  for (const a of c.arrows) d.arrows.push({ ...a, id: fresh(s.arrows), x1: a.x1 + dx, y1: a.y1 + dy, x2: a.x2 + dx, y2: a.y2 + dy });
  const remap = (a: Anchor): Anchor => (a.kind === "point" ? { kind: "point", ...move(a) } : a.kind === "gap" ? { kind: "gap", a: atom.get(a.a)!, b: atom.get(a.b)! } : { ...a, id: (a.kind === "atom" ? atom : bond).get(a.id)! });
  for (const k of c.curves) d.curves.push({ ...k, id: fresh(s.curves), from: remap(k.from), to: remap(k.to) });
  for (const a of c.arcs) d.arcs.push({ ...a, ...move(a), id: fresh(s.arcs) });
  const ids = (xs: number[]) => xs.map((x) => atom.get(x)!);
  for (const f of c.fills ?? []) (d.fills ??= []).push({ ...f, id: fresh(), atoms: ids(f.atoms) });
  for (const r of c.rings ?? []) (d.rings ??= []).push({ ...r, id: fresh(), atoms: ids(r.atoms), span: r.span && ids(r.span), chargeAtom: r.chargeAtom === undefined ? undefined : atom.get(r.chargeAtom) });
  for (const h of c.highlights ?? []) (d.highlights ??= []).push({ ...h, id: fresh(), atoms: ids(h.atoms), bonds: h.bonds.flatMap((x) => bond.get(x) ?? []) });
  for (const m of c.models ?? []) (d.models ??= []).push({ ...m, id: fresh(), atoms: ids(m.atoms), pts: m.pts.map((p) => ({ ...p, src: p.src === undefined ? undefined : atom.get(p.src) })) });
  return s;
}
