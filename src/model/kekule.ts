// Hybrid (order 1.5) bonds as alternating single and double bonds.
import { Index } from "./doc";
import type { Atom, Doc } from "./types";

export interface Kekule {
  /** Bonds to make double. */
  doubles: Set<number>;
  /** Atoms whose π system can't be written with alternating bonds. */
  unmatched: number[];
  /** Ring nitrogens (or P) that would solve it by carrying an H, as in pyrrole. */
  needH: number[];
}

/** Must the atom take a double bond from the hybrid system ("must"), may it ("may"), or not at all? */
function role(idx: Index, a: Atom): "must" | "may" | "no" {
  if (a.label || a.radical || a.el === "*") return "no";
  const q = a.charge ?? 0, bonds = (idx.adj.get(a.id) ?? []).filter((b) => b.style !== "hbond" && b.order !== 0);
  const sigma = bonds.length + (a.hCount ?? 0);
  // what the other bonds use beyond one each: a C=O in the ring has no room for another double bond
  const extra = bonds.reduce((s, b) => s + (b.order === 1.5 ? 0 : b.order - 1), 0);
  if (extra > 0 && a.el !== "S" && a.el !== "P") return "no";
  if (a.el === "C" || a.el === "Si") return q === 0 && sigma <= 3 ? "must" : "no";
  if (a.el === "B") return q === -1 && sigma <= 3 ? "must" : "no";
  if (a.el === "N" || a.el === "P" || a.el === "As") {
    if (q === 1) return sigma <= 3 ? "must" : "no";
    if (q !== 0) return "no";
    // at the end of a chain (a delocalised amidine) the double bond can be here or on the other N
    return bonds.length === 1 ? (sigma <= 2 ? "may" : "no") : sigma === 2 ? "must" : "no";
  }
  if (a.el === "O" || a.el === "S" || a.el === "Se" || a.el === "Te") {
    if (q === 1) return sigma <= 2 ? "must" : "no";
    // the =O of a delocalised carboxylate
    return q === 0 && sigma === 1 ? "may" : "no";
  }
  return "no";
}

type Edge = { atom: number; bond: number };

/** Pair up the atoms of one π system, leaving out atoms up to a total cost; null when that can't be done. */
function pair(comp: number[], nb: Map<number, Edge[]>, cost: (id: number) => number, allow: number): { doubles: number[]; left: number[] } | null | "gave up" {
  const order = [...comp].sort((x, y) => nb.get(x)!.length - nb.get(y)!.length);
  const mate = new Set<number>(), doubles: number[] = [], left: number[] = [];
  let tries = 60000;
  const solve = (i: number, budget: number): boolean => {
    if (--tries < 0) return false;
    while (i < order.length && mate.has(order[i])) i++;
    if (i >= order.length) return true;
    const a = order[i];
    mate.add(a);
    for (const { atom, bond } of nb.get(a)!) {
      if (mate.has(atom)) continue;
      mate.add(atom); doubles.push(bond);
      if (solve(i + 1, budget)) return true;
      mate.delete(atom); doubles.pop();
    }
    const c = cost(a);
    if (c <= budget) {
      left.push(a);
      if (solve(i + 1, budget - c)) return true;
      left.pop();
    }
    mate.delete(a);
    return false;
  };
  if (solve(0, allow)) return { doubles, left };
  return tries < 0 ? "gave up" : null;
}

/**
 * Turn hybrid bonds into alternating single and double bonds. With `best`, a system that has no exact answer
 * gets as many double bonds as fit, leaving out ring nitrogens first (they become N–H) and then carbons.
 */
export function kekulise(doc: Doc, idx = new Index(doc), best = false, prefer?: Set<number>): Kekule {
  const hyb = doc.bonds.filter((b) => b.order === 1.5);
  const roles = new Map<number, "must" | "may">();
  for (const id of new Set(hyb.flatMap((b) => [b.a, b.b]))) {
    const a = idx.atom.get(id), r = a ? role(idx, a) : "no";
    if (r !== "no") roles.set(id, r);
  }
  const nb = new Map<number, Edge[]>([...roles.keys()].map((id) => [id, []]));
  const ordered = prefer ? [...hyb].sort((x, y) => Number(prefer.has(y.id)) - Number(prefer.has(x.id))) : hyb;
  for (const b of ordered) {
    if (!roles.has(b.a) || !roles.has(b.b)) continue;
    nb.get(b.a)!.push({ atom: b.b, bond: b.id });
    nb.get(b.b)!.push({ atom: b.a, bond: b.id });
  }
  const out: Kekule = { doubles: new Set(), unmatched: [], needH: [] };
  const canH = (id: number) => { const a = idx.atom.get(id)!; return a.el !== "C" && !a.charge && roles.get(id) === "must"; };
  const cost = (id: number) => (roles.get(id) === "may" ? 0 : canH(id) ? 1 : 10);
  // each connected π system on its own, so one impossible ring doesn't flag the others
  const seen = new Set<number>();
  for (const root of roles.keys()) {
    if (seen.has(root)) continue;
    const comp: number[] = [], stack = [root];
    seen.add(root);
    while (stack.length) {
      const x = stack.pop()!;
      comp.push(x);
      for (const { atom } of nb.get(x)!) if (!seen.has(atom)) { seen.add(atom); stack.push(atom); }
    }
    const exact = pair(comp, nb, cost, 0);
    if (exact === "gave up") continue;
    if (exact) { exact.doubles.forEach((b) => out.doubles.add(b)); continue; }
    let near: ReturnType<typeof pair> = null;
    for (const allow of [1, 2, 3, 4, 10, 11, 20, 21, 30, 40]) if ((near = pair(comp, nb, cost, allow))) break;
    if (near && near !== "gave up") {
      if (near.left.every((id) => cost(id) <= 1)) out.needH.push(...near.left.filter((id) => cost(id) === 1));
      if (best) near.doubles.forEach((b) => out.doubles.add(b));
    }
    // the whole π system is wrong, not one atom of it
    out.unmatched.push(...comp);
  }
  return out;
}

/** Draw the hybrid bonds of these rings as alternating single and double bonds, whatever the ring; the rest stays hybrid. */
export function localiseRings(doc: Doc, rings: number[][]): void {
  const idx = new Index(doc), own = new Set<number>();
  for (const r of rings) r.forEach((a, i) => { const b = idx.bondBetween(a, r[(i + 1) % r.length]); if (b?.order === 1.5) own.add(b.id); });
  // worked out for the whole π system, so that a ring fused to these can still get its own double bonds
  const { doubles } = kekulise(doc, idx, true, own);
  for (const b of doc.bonds) if (own.has(b.id)) b.order = doubles.has(b.id) ? 2 : 1;
}
