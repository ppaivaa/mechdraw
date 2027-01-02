// Structure rules that counting bonds misses: each atom's valence adds up, but the drawing can't be a real species.
// They run on every redraw. Anything that can exist as an intermediate (carbenium ions, carbanions, ylides, arynes,
// carbenes, tetrahedral intermediates, metal complexes) must pass.
import type { Atom, Bond } from "./types";
import type { Index } from "./doc";
import { atomicNumber, group } from "./elements";

const NONMETAL = new Set(["H", "B", "C", "N", "O", "F", "Si", "P", "S", "Cl", "Ge", "As", "Se", "Br", "Sb", "Te", "I", "At", "He", "Ne", "Ar", "Kr", "Xe", "Rn"]);
export const isMetal = (el: string) => el !== "*" && !!atomicNumber(el) && !NONMETAL.has(el);

/** Highest charge a metal ion is found with; others aren't checked. */
const MAX_ION: Record<string, number> = { Li: 1, Na: 1, K: 1, Rb: 1, Cs: 1, Be: 2, Mg: 2, Ca: 2, Sr: 2, Ba: 2, Al: 3, Ga: 3, Zn: 2, Cd: 2, Hg: 2, Ag: 3, Cu: 4, Ni: 4, Co: 5, Fe: 6, Mn: 7, Cr: 6, V: 5, Ti: 4, Mo: 6, W: 6 };

const sign = (q: number) => `${Math.abs(q) > 1 ? Math.abs(q) : ""}${q > 0 ? "+" : "−"}`;
const real = (b: Bond) => b.style !== "hbond" && b.style !== "dative" && b.style !== "dashed" && b.order !== 0;
const skip = (a: Atom) => !!a.label || !!a.noCheck || a.el === "*" || !!a.stub;
const end = (b: Bond, id: number) => (b.a === id ? b.b : b.a);

/** A charge the element can't carry. */
function chargeProblem(idx: Index, a: Atom): string | null {
  const q = a.charge ?? 0;
  if (!q) return null;
  const name = `${a.el}${sign(q)}`;
  if (isMetal(a.el)) return q > (MAX_ION[a.el] ?? 9) ? `${name} doesn't exist: ${a.el} loses at most ${MAX_ION[a.el]} electron${MAX_ION[a.el] > 1 ? "s" : ""}.` : null;
  const g = group(atomicNumber(a.el)!), outer = a.el === "H" ? 1 : g > 12 ? g - 10 : g;
  const room = a.el === "H" ? 1 : 8 - outer;
  if (-q > room) return `${name} has more electrons than its shell holds: ${a.el} takes at most ${room}.`;
  if (q > 1 && ["H", "C", "N", "O", "F", "Cl", "Br"].includes(a.el) && (a.el === "H" || (idx.adj.get(a.id) ?? []).some(real))) return `${name} isn't a real species here: ${a.el} carries at most one + charge in a molecule.`;
  return null;
}

/** Lightest and heaviest isotopes known, with a little margin. */
const MASSES: Record<string, [number, number]> = { H: [1, 7], B: [6, 21], C: [8, 23], N: [9, 25], O: [11, 28], F: [13, 31], Na: [17, 39], Mg: [18, 41], Si: [22, 45], P: [24, 47], S: [26, 49], Cl: [28, 52] };

/** An isotope no one has made, usually a typing slip. */
function isotopeProblem(a: Atom): string | null {
  const m = a.isotope, z = atomicNumber(a.el);
  if (!m || !z) return null;
  const [lo, hi] = MASSES[a.el] ?? (z > 20 ? [1.7 * z, 3.1 * z] : [z, 4 * z]);
  return m < lo || m > hi ? `${m}${a.el} isn't a known isotope. Check the mass number.` : null;
}

/** Sulfur, phosphorus and iodine bonded an in-between number of times: a cation drawn without its charge. */
function betweenValences(a: Atom, used: number, allowed: number[] | null): string | null {
  if (!allowed || a.hCount !== undefined || used % 1 || !["P", "As", "S", "Se", "Te", "Cl", "Br", "I"].includes(a.el)) return null;
  if (used <= allowed[0] || allowed.includes(used) || used > allowed[allowed.length - 1]) return null;
  const q = a.charge ?? 0, kind = a.el === "P" ? " (phosphonium)" : a.el === "S" ? " (sulfonium)" : a.el === "I" ? " (iodonium)" : "";
  return `${a.el}${q ? sign(q) : ""} has ${used} bonds, which needs ${q ? "another charge" : `a + charge${used === allowed[0] + 1 ? kind : ""}`}, one bond more or one bond less.`;
}

/** Two positive charges on atoms bonded to each other. */
function chargeNextDoor(idx: Index, a: Atom): string | null {
  const plus = (x: Atom) => (x.charge ?? 0) > 0 && !isMetal(x.el) && !skip(x);
  // a + that an O− on the same atom cancels (nitro, N-oxide, sulfoxide) is no net charge
  const net = (x: Atom) => plus(x) && !idx.neighbors(x.id).some((n) => (n.charge ?? 0) < 0);
  if (!net(a)) return null;
  const b = (idx.adj.get(a.id) ?? []).find((x) => real(x) && idx.atom.get(end(x, a.id)) && net(idx.atom.get(end(x, a.id))!));
  return b ? `${a.el}+ is bonded to another + charge (${idx.atom.get(end(b, a.id))!.el}+). Two like charges side by side push each other apart: check which atom carries the charge.` : null;
}

/** More than one bond drawn between the same two atoms. */
function doubledBond(idx: Index, a: Atom): string | null {
  const seen = new Set<number>();
  for (const b of idx.adj.get(a.id) ?? []) {
    if (b.style === "hbond") continue;
    const o = end(b, a.id);
    if (seen.has(o)) return "Two separate bonds are drawn between the same two atoms. Delete one and set the order of the other.";
    seen.add(o);
  }
  return null;
}

/** Smallest ring through a bond that holds no metal and no coordination bond (chelates bend differently). */
function covalentRing(idx: Index, b: Bond, max: number): number[] | null {
  const r = idx.smallestRing(b, max);
  if (!r || r.length > max || r.some((id) => isMetal(idx.atom.get(id)!.el))) return null;
  return r.every((id, i) => { const x = idx.bondBetween(id, r[(i + 1) % r.length]); return x && real(x); }) ? r : null;
}

/**
 * A linear atom inside a small ring: two double bonds in a row, or a triple bond. The valence adds up,
 * but the ring can't close (the smallest stable ones have 9 and 8 atoms). Arynes are drawn on purpose.
 */
function linearInRing(idx: Index, a: Atom): string | null {
  const pi = (idx.adj.get(a.id) ?? []).filter((b) => real(b) && b.order >= 1.5);
  const triple = pi.find((b) => b.order === 3);
  if (triple) {
    const r = covalentRing(idx, triple, 7);
    if (!r) return null;
    // benzyne, pyridyne and the five-membered hetarynes: an aromatic ring that has lost two hydrogens
    const ends = [triple.a, triple.b], sp2 = (id: number) => (idx.adj.get(id) ?? []).some((b) => b.order === 2 || b.order === 1.5) || ["N", "O", "S"].includes(idx.atom.get(id)!.el);
    if ((r.length === 6 || r.length === 5) && r.every((id) => ends.includes(id) || sp2(id))) return null;
    return `${a.el} has a triple bond in a ring of ${r.length}. A triple bond is straight and needs a ring of at least 8.`;
  }
  if ((a.el !== "C" && a.el !== "N") || pi.length !== 2 || !pi.some((b) => b.order === 2)) return null;
  const r = covalentRing(idx, pi[0], 8);
  if (!r || !r.includes(end(pi[1], a.id))) return null;
  return `${a.el} has two double bonds in a row inside a ring of ${r.length}. That makes it straight, so the ring can't close. Make one of them single.`;
}

/** A double bond in a small ring drawn with the ring going on at opposite sides (trans). */
function transInRing(idx: Index, a: Atom): string | null {
  for (const b of idx.adj.get(a.id) ?? []) {
    if (b.a !== a.id || b.order !== 2 || !real(b)) continue;
    const r = covalentRing(idx, b, 7);
    if (!r) continue;
    const n = r.length, i = r.indexOf(b.a), j = r.indexOf(b.b), fwd = (i + 1) % n === j;
    const p = idx.atom.get(r[(i + (fwd ? n - 1 : 1)) % n])!, q = idx.atom.get(r[(j + (fwd ? 1 : n - 1)) % n])!, A = idx.atom.get(b.a)!, B = idx.atom.get(b.b)!;
    if (p === q) continue;
    const L = Math.hypot(B.x - A.x, B.y - A.y) || 1, side = (t: Atom) => ((B.x - A.x) * (t.y - A.y) - (B.y - A.y) * (t.x - A.x)) / L;
    const s = side(p), t = side(q);
    if (s * t < 0 && Math.min(Math.abs(s), Math.abs(t)) > 0.5) return `This double bond is trans inside a ring of ${n}, which is too small for it (the smallest has 8). Draw the ring on one side of the bond.`;
  }
  return null;
}

/** Bredt's rule: no double bond at the bridgehead of a small bicycle such as norbornane. */
function bridgehead(idx: Index, a: Atom): string | null {
  if (a.el !== "C" && a.el !== "N") return null;
  const bonds = (idx.adj.get(a.id) ?? []).filter(real);
  if (bonds.length !== 3 || !bonds.some((b) => b.order === 2)) return null;
  const starts = bonds.map((b) => end(b, a.id));
  // the other bridgehead is joined to this one by three separate bridges of at least one atom, six atoms in all at most
  const MOST = 6;
  const paths = starts.map((s) => {
    const out: { to: number; via: number[] }[] = [];
    const walk = (id: number, via: number[]) => {
      if (isMetal(idx.atom.get(id)!.el)) return;
      for (const b of idx.adj.get(id) ?? []) {
        const o = end(b, id);
        if (!real(b) || o === a.id || via.includes(o)) continue;
        if (!starts.includes(o)) out.push({ to: o, via });
        if (via.length < MOST - 2 && !starts.includes(o)) walk(o, [...via, o]);
      }
    };
    walk(s, [s]);
    return out;
  });
  for (const p of paths[0]) for (const q of paths[1]) {
    if (q.to !== p.to || p.via.length + q.via.length >= MOST || q.via.some((x) => p.via.includes(x))) continue;
    for (const r of paths[2]) {
      if (r.to !== p.to || p.via.length + q.via.length + r.via.length > MOST || r.via.some((x) => p.via.includes(x) || q.via.includes(x))) continue;
      return `${a.el} has a double bond at the bridgehead of a small bicycle. The bridges hold it out of plane, so the double bond can't form (Bredt's rule).`;
    }
  }
  return null;
}

/** An arrow-style (dative) bond into an atom with no empty orbital. */
function noAcceptor(idx: Index, a: Atom): string | null {
  if (!["C", "N", "F", "H"].includes(a.el) || (a.charge ?? 0) > 0) return null;
  return (idx.adj.get(a.id) ?? []).some((b) => b.style === "dative" && b.b === a.id) ? `A dative bond gives electrons to ${a.el}, which has no empty orbital to take them. Reverse the bond, or draw a normal one.` : null;
}

/** One wedge on a flat carbon: a stereo bond needs a tetrahedral centre. Not an impossible molecule, so only *Check drawing* says it. */
export function wedgeOnFlat(idx: Index, a: Atom): string | null {
  if (a.el !== "C" || skip(a)) return null;
  const bonds = (idx.adj.get(a.id) ?? []).filter((b) => b.style !== "hbond");
  const w = bonds.filter((b) => b.a === a.id && (b.style === "wedge" || b.style === "hash"));
  // a wedge and a hash together show a flat group seen from the side; an allene or a ring bond can show an axis
  if (w.length !== 1 || bonds.length !== 3) return null;
  const dbl = bonds.find((b) => b.order === 2);
  if (!dbl || idx.smallestRing(w[0], 8)) return null;
  const o = idx.atom.get(end(dbl, a.id))!;
  if ((idx.adj.get(o.id) ?? []).filter((b) => b.order === 2).length > 1 || idx.smallestRing(dbl, 8)) return null;
  return "A wedge starts at a flat carbon (it has a double bond), so it shows no stereochemistry. Use a plain bond, or start the wedge at the stereocentre.";
}

/** Every rule for one atom; `used` counts its bonds and unpaired electrons, `allowed` its valences. */
export function senseProblem(idx: Index, a: Atom, used: number, allowed: number[] | null): string | null {
  if (skip(a)) return null;
  return chargeProblem(idx, a) ?? isotopeProblem(a) ?? doubledBond(idx, a) ?? betweenValences(a, used, allowed) ?? chargeNextDoor(idx, a)
    ?? linearInRing(idx, a) ?? transInRing(idx, a) ?? bridgehead(idx, a) ?? noAcceptor(idx, a);
}
