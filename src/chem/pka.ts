import type { Doc } from "../model/types";
import { Index, removeAtoms } from "../model/doc";
import { ABBREVIATIONS } from "./abbreviations";
import { expandAbbreviation, matchPattern } from "./rdkit";

// An estimate of which groups are charged at a pH, from typical pKa values of each kind of group in
// water (25 °C). A binding site, a salt bridge or a nearby charge can move a pKa by several units.

interface Rule {
  name: string;
  /** Matches the group with and without its proton; the first atom is the one that gains or loses it. */
  smarts: string;
  pKa: number;
  /** Charge with the proton on: 0 for acids (COOH), 1 for bases (NH3+). */
  q: 0 | 1;
}

const OH = "[OX2H1,OX1-]";
/** A nitrogen whose lone pair is free: not an amide, aniline, sulfonamide, enamine, hydrazine… */
const AMINE = "[NX3;!$(N[#6]=[O,S,N]);!$(N[#6]=[NX3+]);!$(Nc);!$(NC=C);!$(N[SX4]);!$(N[N,O,P]);!$(N~[#0])";
const CATION = "[NX4+;!H0;!$(N[N,O,P]);!$(Nc)";
const amine = (h: string, hp: string, rest = "") => `[$(${AMINE}${h}]${rest}),$(${CATION}${hp}]${rest})]`;

/** The first rule that matches an atom decides, so special cases come before general ones. */
const RULES: Rule[] = [
  { name: "Sulfonic acid", smarts: `${OH}[SX4](=O)(=O)[#6,#7,#8]`, pKa: -2, q: 0 },
  { name: "Phosphonate", smarts: `${OH}[PX4](=O)[#6]`, pKa: 2.3, q: 0 },
  { name: "Phosphate", smarts: `${OH}[PX4](=O)`, pKa: 1.5, q: 0 },
  { name: "Trifluoroacetic acid", smarts: `${OH}C(=O)C(F)(F)F`, pKa: 0.5, q: 0 },
  { name: "α-Amino acid COOH", smarts: `${OH}C(=O)[CX4][$([NX3;!$(N[#6]=[O,S])]),$([NX4+])]`, pKa: 2.2, q: 0 },
  { name: "Aromatic carboxylic acid", smarts: `${OH}C(=O)c`, pKa: 4.2, q: 0 },
  { name: "Carboxylic acid", smarts: `${OH}C(=O)[#6,#1,#0]`, pKa: 4.7, q: 0 },
  { name: "Hydroxamic acid", smarts: `${OH}[NX3]C=O`, pKa: 9, q: 0 },
  { name: "Nitrophenol", smarts: `[$(${OH}c1ccc([NX3+](=O)[OX1-])cc1),$(${OH}c1c([NX3+](=O)[OX1-])cccc1)]`, pKa: 7.1, q: 0 },
  { name: "Phenol", smarts: `${OH}c`, pKa: 10, q: 0 },
  { name: "Aromatic thiol", smarts: "[SX2H1,SX1-]c", pKa: 6.5, q: 0 },
  { name: "Cysteine thiol", smarts: "[SX2H1,SX1-][CH2][$([CX4][NX3,NX4+]),$([#0])]", pKa: 8.3, q: 0 },
  { name: "Thiol", smarts: "[SX2H1,SX1-][CX4]", pKa: 10.3, q: 0 },
  { name: "Acyl sulfonamide", smarts: "[$([NX3;H1]),$([NX2-])](C=O)[SX4](=O)=O", pKa: 4.5, q: 0 },
  { name: "Sulfonamide", smarts: "[$([NX3;H1,H2]),$([NX2-])][SX4](=O)(=O)[#6]", pKa: 10.1, q: 0 },
  { name: "Imide", smarts: "[$([NX3;H1]),$([NX2-])](C=O)C=O", pKa: 9.6, q: 0 },
  { name: "Tetrazole", smarts: "[$([nH1]),$([nX2-])]1nnnc1", pKa: 4.9, q: 0 },
  { name: "Tetrazole", smarts: "[$([nH1]),$([nX2-])]1ncnn1", pKa: 4.9, q: 0 },
  { name: "Guanidine", smarts: "[$([NX2;!$(N[#6]=[O,S,N]);!$(N[N,O,S])]),$([NX3+;!H0])]=[CX3]([NX3])[NX3]", pKa: 13.6, q: 1 },
  { name: "Amidine", smarts: "[$([NX2;!$(N[N,O,S])]),$([NX3+;!H0])]=[CX3]([NX3])[#6]", pKa: 11.6, q: 1 },
  { name: "Histidine side chain", smarts: "[$([nX2]),$([nX3+;H1])]1c[nX3]cc1[CH2][$([CX4][NX3,NX4+]),$([#0])]", pKa: 6, q: 1 },
  { name: "Histidine side chain", smarts: "[$([nX2]),$([nX3+;H1])]1c[nX3]c([CH2][$([CX4][NX3,NX4+]),$([#0])])c1", pKa: 6, q: 1 },
  { name: "Benzimidazole", smarts: "[$([nX2]),$([nX3+;H1])]1c[nX3]c2ccccc12", pKa: 5.5, q: 1 },
  { name: "Imidazole", smarts: "[$([nX2]),$([nX3+;H1])]1c[nX3]cc1", pKa: 7, q: 1 },
  { name: "4-Aminopyridine", smarts: "[$([nX2]),$([nX3+;H1])]1ccc([NX3])cc1", pKa: 9.2, q: 1 },
  { name: "2-Aminopyridine", smarts: "[$([nX2]),$([nX3+;H1])]1c([NX3])cccc1", pKa: 6.9, q: 1 },
  { name: "Pyridine", smarts: "[$([nX2]),$([nX3+;H1])]1ccccc1", pKa: 5.2, q: 1 },
  { name: "α-Amino acid NH2", smarts: amine(";H1,H2", "", "[CX4]C(=O)[OX2H1,OX1-]"), pKa: 9.6, q: 1 },
  { name: "N-terminal or α-amino carbonyl", smarts: amine("", "", "[CX4]C=O"), pKa: 7.8, q: 1 },
  { name: "Morpholine", smarts: amine("", "", "1CCOCC1"), pKa: 8.4, q: 1 },
  { name: "Benzylic amine", smarts: amine("", "", "[CX4]c"), pKa: 9.3, q: 1 },
  { name: "Primary amine", smarts: amine(";H2", ";H3", "[CX4]"), pKa: 10.6, q: 1 },
  { name: "Secondary amine", smarts: amine(";H1", ";H2", "[CX4]"), pKa: 11, q: 1 },
  { name: "Tertiary amine", smarts: amine(";H0", ";H1", "[CX4]"), pKa: 9.8, q: 1 },
  { name: "Aniline", smarts: "[$([NX3;!$(N[#6]=[O,S,N]);!$(N[SX4]);!$(N[N,O]);!$(Nc:n);!$(Nc:c:c:n)]c),$([NX4+;!H0]c)]", pKa: 4.6, q: 1 },
  { name: "Imine", smarts: "[$([NX2;!$(N[N,O,S])]),$([NX3+;H1])](=[CX3;!$(C[N,O,S])])[#6]", pKa: 7, q: 1 },
];

/** pKa of the second and third proton on the same phosphorus. */
const NEXT_P: Record<string, number[]> = { Phosphate: [1.5, 6.8, 12.3], Phosphonate: [2.3, 7.7] };

export interface Site {
  /** The drawn atom (or group label) that gains or loses the proton. */
  atom: number;
  name: string;
  pKa: number;
  q: 0 | 1;
  /** Does it have its proton in the drawing? */
  on: boolean;
}

/** Labels that have a charged form of their own. */
const PAIRS: [string, string][] = [["CO2H", "CO2-"], ["COOH", "COO"], ["SO3H", "SO3-"]];

/** The groups of the drawing (or of these atoms) that could gain or lose a proton. */
export async function ionisable(doc: Doc, atomIds?: Set<number>): Promise<Site[]> {
  const idx = new Index(doc), out: Site[] = [];
  for (const frag of idx.fragments()) {
    const ids = new Set(frag);
    if (frag.every((id) => { const a = idx.atom.get(id)!; return a.el === "*" && !ABBREVIATIONS[a.label ?? ""]; })) continue;
    const found = new Map<number, Site>();
    for (const r of RULES) {
      let hits;
      try { hits = await matchPattern(doc, r.smarts, ids); } catch { break; /* RDKit can't read this molecule */ }
      for (const h of hits) {
        const a = idx.atom.get(h.atoms[0])!;
        if (found.has(a.id) || a.noCheck) continue;
        const charge = a.label ? (PAIRS.some(([, b]) => b === a.label) || /[+-]\}?$/.test(a.label) ? (r.q ? 1 : -1) : 0) : a.charge ?? 0;
        found.set(a.id, { atom: a.id, name: r.name, pKa: r.pKa, q: r.q, on: charge === r.q });
      }
    }
    const sites = [...found.values()];
    // the protons of one phosphate leave one after the other, charged ones first
    for (const [name, steps] of Object.entries(NEXT_P)) {
      const byP = new Map<number, Site[]>();
      for (const s of sites.filter((x) => x.name === name)) {
        const p = idx.neighbors(s.atom).find((n) => n.el === "P");
        if (p) byP.set(p.id, [...(byP.get(p.id) ?? []), s]);
      }
      for (const g of byP.values()) g.sort((a, b) => Number(a.on) - Number(b.on)).forEach((s, i) => (s.pKa = steps[Math.min(i, steps.length - 1)]));
    }
    // two amines two carbons apart (piperazine, ethylenediamine): the second one is much harder to protonate
    const amines = sites.filter((s) => / amine$|^Morpholine/.test(s.name)).sort((a, b) => b.pKa - a.pKa || Number(b.on) - Number(a.on));
    amines.forEach((s, i) => {
      const near = (id: number, n: number): number[] => (n ? idx.neighbors(id).flatMap((x) => [x.id, ...near(x.id, n - 1)]) : []);
      const reach = new Set(near(s.atom, 3));
      if (amines.slice(0, i).some((o) => reach.has(o.atom))) { s.pKa -= 4; s.name += " (second)"; }
    });
    out.push(...sites.filter((s) => !atomIds || atomIds.has(s.atom)));
  }
  return out.map((s) => ({ ...s, pKa: Math.round(s.pKa * 10) / 10 }));
}

/** Share of molecules with the proton on at this pH (Henderson–Hasselbalch). */
export const fractionOn = (pKa: number, pH: number): number => 1 / (1 + 10 ** (pH - pKa));

/** Give or take the proton of one site. Returns false for a group label that must be expanded first. */
function set(doc: Doc, s: Site, on: boolean): boolean {
  const a = doc.atoms.find((x) => x.id === s.atom)!;
  if (a.label) {
    const pair = PAIRS.find((p) => p.includes(a.label!));
    if (!pair) return false;
    a.label = pair[on ? 0 : 1];
    return true;
  }
  a.charge = (on ? s.q : s.q - 1) || undefined;
  a.hideCharge = undefined;
  if (a.lonePairs) a.lonePairs = Math.max(0, a.lonePairs + (on ? -1 : 1)) || undefined;
  if (on) { if (a.hCount !== undefined) a.hCount++; return true; }
  const idx = new Index(doc), h = idx.neighbors(a.id).find((n) => n.el === "H" && (idx.adj.get(n.id) ?? []).length === 1);
  if (h) removeAtoms(doc, new Set([h.id]));
  else if (a.hCount) a.hCount--;
  return true;
}

/** Set each site (by atom id) with or without its proton. Labels with no charged form (NMe2, OPO3H2) are expanded. */
export async function protonate(doc: Doc, want: (s: Site) => boolean, atomIds?: Set<number>): Promise<number> {
  let n = 0;
  const ids = atomIds && new Set(atomIds);
  for (let round = 0; round < 3; round++) {
    const todo = (await ionisable(doc, ids)).filter((s) => want(s) !== s.on);
    const labels = new Set<number>();
    for (const s of todo) {
      if (set(doc, s, want(s))) n++;
      else labels.add(s.atom);
    }
    if (!labels.size) break;
    for (const id of labels) for (const x of await expandAbbreviation(doc, id)) ids?.add(x);
  }
  // a charge drawn inside a ring belonged to an atom that may not have it any more
  for (const r of doc.rings ?? []) if (r.chargeAtom !== undefined && !doc.atoms.find((a) => a.id === r.chargeAtom)?.charge) { r.sign = undefined; r.chargeAtom = undefined; }
  return n;
}
