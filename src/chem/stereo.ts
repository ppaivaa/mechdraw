import type { Doc, StereoLabels } from "../model/types";
import { Index, clone } from "../model/doc";
import { expandForExport, kekulise, rdkit } from "./rdkit";
import { toMolblock } from "./molfile";

// Stereo descriptors (R/S, E/Z) for the drawing as it stands, worked out by RDKit, and the centres
// whose configuration isn't shown by a wedge.

/** Stereocentres and double bonds of a drawing. "?" marks a stereocentre with no wedge. */
export async function stereoLabels(doc: Doc, atomIds?: Set<number>): Promise<StereoLabels> {
  const m = await rdkit();
  const { doc: full, atomIds: ids } = await expandForExport(doc, atomIds);
  // hybrid bonds as alternating ones, which RDKit reads more reliably
  const { doubles } = kekulise(full);
  for (const b of full.bonds) if (b.order === 1.5) b.order = doubles.has(b.id) ? 2 : 1;
  const mine = new Set(doc.atoms.filter((a) => !a.label && !a.stub).map((a) => a.id));
  const out: StereoLabels = { atoms: [], bonds: [] };
  const idx = new Index(full);

  const tags = (d: Doc, frag: Set<number>) => {
    const atoms = d.atoms.filter((a) => frag.has(a.id)), res = { atoms: new Map<number, string>(), bonds: new Map<string, string>() };
    const mol = m.get_mol(toMolblock(d, { atomIds: frag }));
    try {
      if (!mol?.is_valid()) return null;
      const t = JSON.parse(mol.get_stereo_tags()) as { CIP_atoms?: [number, string][]; CIP_bonds?: [number, number, string][] };
      for (const [i, s] of t.CIP_atoms ?? []) if (atoms[i]) res.atoms.set(atoms[i].id, s.replace(/[()]/g, ""));
      for (const [i, j, s] of t.CIP_bonds ?? []) if (atoms[i] && atoms[j]) res.bonds.set(`${atoms[i].id} ${atoms[j].id}`, s.replace(/[()]/g, ""));
      return res;
    } finally {
      mol?.delete();
    }
  };

  for (const f of idx.fragments()) {
    const frag = new Set(f.filter((id) => ids.has(id)));
    if (frag.size < 4) continue;
    const a = tags(full, frag);
    if (!a || !(a.atoms.size + a.bonds.size)) continue;
    // "R", "Ser195" and the like stand for something unknown. Rank them lowest, then highest: a label
    // that changes depends on what they are, so it can't be given.
    const unknown = full.atoms.filter((x) => frag.has(x.id) && (x.label || x.el === "*"));
    let b = a;
    if (unknown.length) {
      const heavy = clone(full);
      for (const x of heavy.atoms) if (unknown.some((u) => u.id === x.id)) { x.el = "U"; x.label = undefined; x.charge = undefined; x.hCount = undefined; }
      b = tags(heavy, frag) ?? a;
    }
    for (const [id, s] of a.atoms) if (mine.has(id) && (b.atoms.get(id) === s || s === "?")) out.atoms.push([id, s]);
    for (const [key, s] of a.bonds) {
      if (b.bonds.get(key) !== s || !/^[EZ]$/.test(s)) continue;
      const [p, q] = key.split(" ").map(Number);
      const bond = doc.bonds.find((x) => (x.a === p && x.b === q) || (x.a === q && x.b === p));
      if (bond) out.bonds.push([bond.id, s]);
    }
  }
  return out;
}

/** "2 R, 1 S, 1 undefined; 1 E", or "" when there is nothing to say. */
export function stereoSummary(s: StereoLabels): string {
  const count = (xs: [number, string][]) => {
    const n = new Map<string, number>();
    for (const [, l] of xs) n.set(l, (n.get(l) ?? 0) + 1);
    return [...n].sort(([a], [b]) => (a === "?" ? 1 : b === "?" ? -1 : a.localeCompare(b))).map(([l, k]) => `${k} ${l === "?" ? "undefined" : l}`).join(", ");
  };
  return [count(s.atoms), count(s.bonds)].filter(Boolean).join("; ");
}

/** The stereocentres with no wedge. */
export const undefinedCentres = (s: StereoLabels): number[] => s.atoms.filter(([, l]) => l === "?").map(([id]) => id);
