import type { Doc } from "../model/types";
import { Index, addAtom, addBond } from "../model/doc";
import { fromMolblock } from "./molfile";
import { rdkit } from "./rdkit";
import { angleOf, type Pt } from "../model/geometry";

// Amino-acid side chains for active-site drawings: the side chain is real chemistry, the backbone
// is a wavy stub, and the residue name is the stub's label (press Enter on it to edit: Ser_nuc, His^41).
// SMILES start at the alpha carbon "*" (the stub).

export interface Residue {
  name: string;
  label: string;
  smiles: string;
  group: string;
  /** Backbone pieces drawn as in active-site figures: N–H or C=O with a backbone bond on each side. */
  backbone?: "nh" | "co";
}

export const RESIDUES: Residue[] = [
  { group: "Nucleophiles", name: "Ser", label: "Ser", smiles: "*CO" },
  { group: "Nucleophiles", name: "Ser (alkoxide)", label: "Ser", smiles: "*C[O-]" },
  { group: "Nucleophiles", name: "Thr", label: "Thr", smiles: "*C(C)O" },
  { group: "Nucleophiles", name: "Cys", label: "Cys", smiles: "*CS" },
  { group: "Nucleophiles", name: "Cys (thiolate)", label: "Cys", smiles: "*C[S-]" },
  { group: "Nucleophiles", name: "Tyr", label: "Tyr", smiles: "*Cc1ccc(O)cc1" },
  { group: "Acids & bases", name: "His (neutral, Nε–H)", label: "His", smiles: "*Cc1cnc[nH]1" },
  { group: "Acids & bases", name: "His (neutral, Nδ–H)", label: "His", smiles: "*Cc1c[nH]cn1" },
  { group: "Acids & bases", name: "His (protonated)", label: "His", smiles: "*Cc1c[nH]c[nH+]1" },
  { group: "Acids & bases", name: "Lys (neutral)", label: "Lys", smiles: "*CCCCN" },
  { group: "Acids & bases", name: "Lys (ammonium)", label: "Lys", smiles: "*CCCC[NH3+]" },
  { group: "Acids & bases", name: "Asp", label: "Asp", smiles: "*CC(=O)[O-]" },
  { group: "Acids & bases", name: "Asp (neutral)", label: "Asp", smiles: "*CC(=O)O" },
  { group: "Acids & bases", name: "Glu", label: "Glu", smiles: "*CCC(=O)[O-]" },
  { group: "Acids & bases", name: "Glu (neutral)", label: "Glu", smiles: "*CCC(=O)O" },
  { group: "Acids & bases", name: "Arg", label: "Arg", smiles: "*CCCNC(N)=[NH2+]" },
  { group: "Others", name: "Asn", label: "Asn", smiles: "*CC(N)=O" },
  { group: "Others", name: "Gln", label: "Gln", smiles: "*CCC(N)=O" },
  { group: "Others", name: "Met", label: "Met", smiles: "*CCSC" },
  { group: "Others", name: "Phe", label: "Phe", smiles: "*Cc1ccccc1" },
  { group: "Others", name: "Trp", label: "Trp", smiles: "*Cc1c[nH]c2ccccc12" },
  { group: "Others", name: "Ala", label: "Ala", smiles: "*C" },
  { group: "Backbone", name: "Backbone N–H (oxyanion hole)", label: "", smiles: "", backbone: "nh" },
  { group: "Backbone", name: "Backbone C=O", label: "", smiles: "", backbone: "co" },
];

/**
 * Insert a residue with its stub at `at`, the side chain pointing along `angle` (radians).
 * Returns the new atom ids.
 */
export async function insertResidue(doc: Doc, r: Residue, at: Pt, angle = -Math.PI / 2): Promise<number[]> {
  if (r.backbone) {
    // the N (or C) sits at the click; H (or O) points along `angle`; the chain leaves at ±120°
    const P = (a: number, d = 1) => ({ x: at.x + Math.cos(a) * d, y: at.y + Math.sin(a) * d });
    const centre = addAtom(doc, at.x, at.y, r.backbone === "nh" ? "N" : "C");
    const tipP = P(angle);
    const tip = addAtom(doc, tipP.x, tipP.y, r.backbone === "nh" ? "H" : "O");
    addBond(doc, centre.id, tip.id, r.backbone === "nh" ? 1 : 2);
    const ids = [centre.id, tip.id];
    for (const k of [-1, 1]) {
      const q = P(angle + (k * 2 * Math.PI) / 3);
      const end = addAtom(doc, q.x, q.y, "C", { noCheck: true });
      addBond(doc, centre.id, end.id, 1);
      ids.push(end.id);
    }
    return ids;
  }
  const m = await rdkit();
  const mol = m.get_mol(r.smiles);
  if (!mol) throw new Error(`Could not build ${r.name}`);
  mol.set_new_coords(true);
  const block = mol.get_molblock();
  mol.delete();
  const tmp = fromMolblock(block).doc;
  const tidx = new Index(tmp);
  const star = tmp.atoms.find((a) => a.label === "R" || a.el === "*")!;
  const first = tidx.neighbors(star.id)[0];
  // rotate so the stub -> first side-chain atom points along `angle`
  const rot = angle - angleOf(star, first);
  const c = Math.cos(rot), s = Math.sin(rot);
  const map = new Map<number, number>();
  const ids: number[] = [];
  for (const t of tmp.atoms) {
    const dx = t.x - star.x, dy = t.y - star.y;
    const x = at.x + dx * c - dy * s, y = at.y + dx * s + dy * c;
    const extra = t === star ? { stub: true, noCheck: true, label: r.label } : t.charge ? { charge: t.charge } : {};
    const a = addAtom(doc, x, y, t === star ? "*" : t.el, extra);
    map.set(t.id, a.id);
    ids.push(a.id);
  }
  for (const b of tmp.bonds) addBond(doc, map.get(b.a)!, map.get(b.b)!, b.order, b.style);
  return ids;
}
