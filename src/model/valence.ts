import type { Atom, Bond } from "./types";
import { Index } from "./doc";
import { ORGANIC_SUBSET, allowedValences, isElement } from "./elements";
import { ABBREVIATIONS } from "../chem/abbreviations";

/** Bond order as counted for valence; H-bonds and dative bonds to the atom don't count. */
export function valenceContribution(b: Bond, atomId: number): number {
  if (b.style === "hbond" || b.order === 0) return 0;
  // a dative bond (drawn a -> b) adds to the donor's valence only
  if (b.style === "dative") return b.a === atomId ? 1 : 0;
  return b.order;
}

export interface AtomInfo {
  /** Hydrogens to draw (implicit or explicit). */
  h: number;
  /** Human-readable problem, or null when fine. */
  problem: string | null;
}

function bondSum(idx: Index, a: Atom): number {
  let s = 0;
  for (const b of idx.adj.get(a.id) ?? []) s += valenceContribution(b, a.id);
  return s;
}

const fmtCharge = (c: number) => (c === 0 ? "" : `${Math.abs(c) > 1 ? Math.abs(c) : ""}${c > 0 ? "+" : "−"}`);

/** Hydrogen count and valence problems for one atom. */
export function atomInfo(idx: Index, a: Atom): AtomInfo {
  if (a.label) {
    const ab = ABBREVIATIONS[a.label];
    if (!ab || a.noCheck) return { h: 0, problem: null };
    const n = Math.round(bondSum(idx, a));
    return { h: 0, problem: n > 1 ? `${a.label} is a group with one attachment point, but has ${n} bonds` : null };
  }
  if (a.el === "*" || !isElement(a.el)) return { h: 0, problem: null };
  const charge = a.charge ?? 0;
  const rad = a.radical ?? 0;
  const sum = bondSum(idx, a);
  const used = Math.round(sum * 2) / 2 + rad;
  const allowed = allowedValences(a.el, charge);
  const explicitH = a.hCount;
  if (!allowed || allowed.length === 0) {
    return { h: explicitH ?? 0, problem: null };
  }
  const max = allowed[allowed.length - 1];
  if (explicitH !== undefined) {
    const total = used + explicitH;
    const ok = allowed.some((v) => Math.abs(v - total) < 0.01) || (sum % 1 !== 0 && allowed.some((v) => total <= v + 0.5));
    return {
      h: explicitH,
      problem: ok || a.noCheck ? null : describe(a, total, allowed, charge),
    };
  }
  let h = 0;
  if (ORGANIC_SUBSET.has(a.el)) {
    // aromatic bonds (1.5) round the way RDKit does: an aromatic C with two ring bonds has 3
    const v = allowed.find((x) => x >= used - 0.01);
    h = v === undefined ? 0 : Math.max(0, Math.floor(v - used + 0.01));
  }
  if (a.noCheck) return { h, problem: null };
  if (used > max + 0.51) return { h: 0, problem: describe(a, used, allowed, charge) };
  return { h, problem: null };
}

function describe(a: Atom, total: number, allowed: number[], charge: number): string {
  const name = `${a.el}${fmtCharge(charge)}`;
  const v = Number.isInteger(total) ? total : total.toFixed(1);
  const list = allowed.join(" or ");
  let hint = "";
  if (charge === 0 && ["N", "P"].includes(a.el) && total === allowed[0] + 1) hint = " Add a + charge for an ammonium-type atom.";
  if (charge === 0 && ["O", "S"].includes(a.el) && total === allowed[0] + 1) hint = " Add a + charge for an oxonium-type atom.";
  if (a.el === "C" && total === 5) hint = " Carbon cannot have five bonds.";
  return `${name} has valence ${v}; allowed: ${list}.${hint}`;
}

/** Valence (outer-shell) electrons of the neutral atom. */
const VALENCE_E: Record<string, number> = { H: 1, Li: 1, Na: 1, K: 1, Be: 2, Mg: 2, B: 3, Al: 3, C: 4, Si: 4, Ge: 4, N: 5, P: 5, As: 5, O: 6, S: 6, Se: 6, Te: 6, F: 7, Cl: 7, Br: 7, I: 7 };
/** Pauling electronegativities. */
const EN: Record<string, number> = { H: 2.2, Li: 0.98, B: 2.04, C: 2.55, N: 3.04, O: 3.44, F: 3.98, Na: 0.93, Mg: 1.31, Al: 1.61, Si: 1.9, P: 2.19, S: 2.58, Cl: 3.16, K: 0.82, Se: 2.55, Br: 2.96, I: 2.66 };
const SECOND_ROW = new Set(["B", "C", "N", "O", "F"]);

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

/**
 * Electron bookkeeping for an atom with drawn lone pairs or unpaired electrons: the drawn electrons
 * plus the bonding ones must fit the atom (no more than its valence electrons minus bonds and
 * charge allow, and at most an octet for B–F, two for H).
 */
export function electronProblem(idx: Index, a: Atom): string | null {
  if (a.label || a.noCheck || a.el === "*") return null;
  const V = VALENCE_E[a.el];
  if (V === undefined) return null;
  const lp = a.lonePairs ?? 0, rad = a.radical ?? 0;
  if (!lp && !rad) return null;
  const bonds = Math.round(bondSum(idx, a) + atomInfo(idx, a).h);
  const charge = a.charge ?? 0;
  const drawn = 2 * lp + rad;
  const around = 2 * bonds + drawn;
  const name = `${a.el}${fmtCharge(charge)}`;
  const parts = [plural(bonds, "bond"), lp ? plural(lp, "lone pair") : "", rad ? plural(rad, "unpaired electron") : ""].filter(Boolean).join(", ");
  const limit = a.el === "H" ? 2 : SECOND_ROW.has(a.el) ? 8 : Infinity;
  if (around > limit) return `${name} has ${around} electrons around it (${parts}); ${a.el === "H" ? "H holds at most 2" : "an octet is 8"}. Remove dots, or a bond or H.`;
  const free = V - bonds - charge; // non-bonding electrons the atom can have
  if (drawn > free) {
    const fc = V - bonds - drawn;
    const fix = fc < charge ? ` Its formal charge would be ${fc > 0 ? "+" : ""}${fc}: remove ${plural(drawn - Math.max(free, 0), "dot")} or add a ${fc < 0 ? "−" : "+"} charge.` : "";
    return `${name} with ${plural(bonds, "bond")} has ${Math.max(free, 0)} non-bonding electron${free === 1 ? "" : "s"}, but ${drawn} are drawn (${parts}).${fix}`;
  }
  return null;
}

/**
 * A linear atom inside a small ring: two double bonds in a row, or a triple bond. The valence adds up,
 * but the ring can't close (the smallest stable ones have 9 and 8 atoms). Arynes are drawn on purpose.
 */
export function ringStrainProblem(idx: Index, a: Atom): string | null {
  if (a.label || a.noCheck || (a.el !== "C" && a.el !== "N")) return null;
  const pi = (idx.adj.get(a.id) ?? []).filter((b) => b.style !== "hbond" && b.order >= 1.5), other = (b: Bond) => (b.a === a.id ? b.b : b.a);
  const triple = pi.find((b) => b.order === 3);
  if (triple) {
    const r = idx.smallestRing(triple, 8);
    if (!r || r.length > 7) return null;
    const inRing = new Set(r), ends = [triple.a, triple.b];
    const aryne = r.length === 6 && ends.every((e) => idx.neighbors(e).some((n) => inRing.has(n.id) && !ends.includes(n.id) && (idx.adj.get(n.id) ?? []).some((b) => b.order === 2 || b.order === 1.5)));
    return aryne ? null : `${a.el} has a triple bond in a ring of ${r.length}. A triple bond is straight and needs a ring of at least 8.`;
  }
  if (pi.length !== 2 || !pi.some((b) => b.order === 2)) return null;
  const r = idx.smallestRing(pi[0], 9);
  if (!r || r.length > 8 || !r.includes(other(pi[1]))) return null;
  return `${a.el} has two double bonds in a row inside a ring of ${r.length}. That makes it straight, so the ring can't close. Make one of them single.`;
}

/** All valence problems in the document. */
export function validate(idx: Index): Map<number, string> {
  const out = new Map<number, string>();
  for (const a of idx.doc.atoms) {
    const p = atomInfo(idx, a).problem ?? electronProblem(idx, a) ?? ringStrainProblem(idx, a);
    if (p) out.set(a.id, p);
  }
  // a curved arrow's tail on an atom moves one of its lone pairs (or its unpaired electron)
  for (const k of idx.doc.curves) {
    if (k.from.kind !== "atom") continue;
    const a = idx.atom.get(k.from.id);
    if (!a || out.has(a.id) || a.label || a.noCheck || a.el === "*" || VALENCE_E[a.el] === undefined) continue;
    const bonds = Math.round(bondSum(idx, a) + atomInfo(idx, a).h);
    const free = VALENCE_E[a.el] - bonds - (a.charge ?? 0);
    if (free <= 0) out.set(a.id, `A curved arrow starts at ${a.el}${fmtCharge(a.charge ?? 0)}, which has no lone pair or unpaired electron to give. Start it at a bond instead.`);
  }
  // δ+ / δ− next to an atom should match electronegativity: δ− on the more electronegative end of a bond
  for (const ar of idx.doc.arrows) {
    if (ar.kind !== "shape" || (ar.shape !== "sym-dplus" && ar.shape !== "sym-dminus")) continue;
    const c = { x: (ar.x1 + ar.x2) / 2, y: (ar.y1 + ar.y2) / 2 };
    let a: Atom | null = null, best = 1.1;
    for (const t of idx.doc.atoms) { const d = Math.hypot(t.x - c.x, t.y - c.y); if (d < best && EN[t.el]) { best = d; a = t; } }
    if (!a || out.has(a.id)) continue;
    const nb = idx.neighbors(a.id).filter((n) => EN[n.el]);
    if (!nb.length) continue;
    const minus = ar.shape === "sym-dminus";
    const more = nb.some((n) => EN[n.el] > EN[a!.el] + 0.3), less = nb.some((n) => EN[n.el] < EN[a!.el] - 0.3);
    const wrong = minus ? more && !less : less && !more;
    if (wrong) out.set(a.id, `${minus ? "δ−" : "δ+"} on ${a.el} looks reversed: ${a.el} is ${minus ? "less" : "more"} electronegative than ${[...new Set(nb.filter((n) => (minus ? EN[n.el] > EN[a!.el] : EN[n.el] < EN[a!.el])).map((n) => n.el))].join(", ")}.`);
  }
  // atoms drawn on top of each other read as one atom
  const atoms = idx.doc.atoms.filter((a) => a.el !== "*");
  for (let i = 0; i < atoms.length; i++)
    for (let j = i + 1; j < atoms.length; j++) {
      const A = atoms[i], B = atoms[j];
      if (Math.abs(A.x - B.x) < 0.15 && Math.abs(A.y - B.y) < 0.15 && !out.has(A.id)) out.set(A.id, "Two atoms sit on top of each other. Move one or merge them.");
    }
  for (const b of idx.doc.bonds) {
    if (b.a === b.b) out.set(b.a, "A bond connects an atom to itself.");
  }
  return out;
}
