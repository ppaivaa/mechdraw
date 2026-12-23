import type { Atom, Bond, Doc, StyleSpec } from "./types";
import { DEFAULT_STYLE } from "../styles/presets";

export function emptyDoc(style: StyleSpec = DEFAULT_STYLE): Doc {
  return { version: 1, atoms: [], bonds: [], texts: [], arrows: [], curves: [], arcs: [], fills: [], highlights: [], style: { ...style }, column: 0, nextId: 1 };
}

export function clone<T>(x: T): T {
  return JSON.parse(JSON.stringify(x));
}

/** Fast lookups over a document; rebuild after edits (cheap for drawing-sized documents). */
export class Index {
  atom = new Map<number, Atom>();
  bond = new Map<number, Bond>();
  /** atom id -> bonds touching it */
  adj = new Map<number, Bond[]>();

  constructor(public doc: Doc) {
    for (const a of doc.atoms) {
      this.atom.set(a.id, a);
      this.adj.set(a.id, []);
    }
    for (const b of doc.bonds) {
      this.bond.set(b.id, b);
      this.adj.get(b.a)?.push(b);
      this.adj.get(b.b)?.push(b);
    }
  }
  neighbors(id: number): Atom[] {
    return (this.adj.get(id) ?? []).map((b) => this.atom.get(b.a === id ? b.b : b.a)!).filter(Boolean);
  }
  other(b: Bond, id: number): Atom {
    return this.atom.get(b.a === id ? b.b : b.a)!;
  }
  bondBetween(a: number, b: number): Bond | undefined {
    return (this.adj.get(a) ?? []).find((x) => (x.a === a && x.b === b) || (x.a === b && x.b === a));
  }
  /** Connected components as sets of atom ids (H-bonds do not join molecules). */
  fragments(): number[][] {
    const seen = new Set<number>();
    const out: number[][] = [];
    for (const a of this.doc.atoms) {
      if (seen.has(a.id)) continue;
      const comp: number[] = [];
      const stack = [a.id];
      seen.add(a.id);
      while (stack.length) {
        const id = stack.pop()!;
        comp.push(id);
        for (const b of this.adj.get(id) ?? []) {
          if (b.style === "hbond") continue;
          const o = b.a === id ? b.b : b.a;
          if (!seen.has(o)) {
            seen.add(o);
            stack.push(o);
          }
        }
      }
      out.push(comp);
    }
    return out;
  }
  fragmentOf(id: number): number[] {
    return this.fragments().find((f) => f.includes(id)) ?? [id];
  }
  /** Smallest ring through each bond (atom ids in order), or none. */
  smallestRing(bond: Bond, maxSize = 12): number[] | null {
    if (bond.style === "hbond") return null;
    // BFS from b.b to b.a without using this bond
    const prev = new Map<number, number>([[bond.b, -1]]);
    let frontier = [bond.b];
    for (let depth = 0; depth < maxSize && frontier.length; depth++) {
      const next: number[] = [];
      for (const id of frontier) {
        for (const x of this.adj.get(id) ?? []) {
          if (x === bond || x.style === "hbond") continue;
          const o = x.a === id ? x.b : x.a;
          if (prev.has(o)) continue;
          prev.set(o, id);
          if (o === bond.a) {
            const path = [o];
            let c = id;
            while (c !== -1) {
              path.push(c);
              c = prev.get(c)!;
            }
            return path;
          }
          next.push(o);
        }
      }
      frontier = next;
    }
    return null;
  }
}

export function newId(doc: Doc): number {
  return doc.nextId++;
}

export function addAtom(doc: Doc, x: number, y: number, el = "C", extra: Partial<Atom> = {}): Atom {
  const a: Atom = { id: newId(doc), x, y, el, ...extra };
  doc.atoms.push(a);
  return a;
}

export function addBond(doc: Doc, a: number, b: number, order: Bond["order"] = 1, style: Bond["style"] = "plain"): Bond {
  const bond: Bond = { id: newId(doc), a, b, order, style };
  doc.bonds.push(bond);
  return bond;
}

export function removeAtoms(doc: Doc, ids: Set<number>): void {
  doc.atoms = doc.atoms.filter((a) => !ids.has(a.id));
  doc.bonds = doc.bonds.filter((b) => !ids.has(b.a) && !ids.has(b.b));
}

export function removeBonds(doc: Doc, ids: Set<number>, dropOrphans = true): void {
  const touched = new Set<number>();
  doc.bonds = doc.bonds.filter((b) => {
    if (ids.has(b.id)) {
      touched.add(b.a);
      touched.add(b.b);
      return false;
    }
    return true;
  });
  if (!dropOrphans) return;
  const used = new Set<number>();
  for (const b of doc.bonds) {
    used.add(b.a);
    used.add(b.b);
  }
  // A lone carbon left behind by deleting its last bond is removed; labelled atoms stay.
  doc.atoms = doc.atoms.filter((a) => !(touched.has(a.id) && !used.has(a.id) && a.el === "C" && !a.label && !a.charge));
}

/** Merge atom `from` into atom `into`, moving its bonds. */
export function mergeAtoms(doc: Doc, from: number, into: number): void {
  if (from === into) return;
  const idx = new Index(doc);
  for (const b of idx.adj.get(from) ?? []) {
    const o = b.a === from ? b.b : b.a;
    if (o === into || idx.bondBetween(o, into)) {
      doc.bonds = doc.bonds.filter((x) => x !== b);
      continue;
    }
    if (b.a === from) b.a = into;
    else b.b = into;
  }
  doc.atoms = doc.atoms.filter((a) => a.id !== from);
}

export function bounds(points: { x: number; y: number }[]): { x0: number; y0: number; x1: number; y1: number } {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of points) {
    x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y);
  }
  return { x0, y0, x1, y1 };
}

export function medianBondLength(doc: Doc, atomIds?: Set<number>): number {
  const idx = new Index(doc);
  const ls = doc.bonds
    .filter((b) => b.style !== "hbond" && (!atomIds || atomIds.has(b.a)))
    .map((b) => {
      const p = idx.atom.get(b.a)!, q = idx.atom.get(b.b)!;
      return Math.hypot(p.x - q.x, p.y - q.y);
    })
    .sort((a, b) => a - b);
  return ls.length ? ls[ls.length >> 1] : 1;
}
