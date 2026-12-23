// Amino acids for the picker. Each has its side chain written from the alpha carbon, and the four
// forms are built from templates: side chain on a backbone stub, residue in a chain (stubs on N and
// C), free amino acid, zwitterion. "pH 7" charges Asp, Glu, Lys and Arg side chains.

import type { Doc } from "../model/types";
import { Index } from "../model/doc";
import { fromMolblock } from "./molfile";
import { rdkit } from "./rdkit";
import { insertResidue } from "./residues";

export interface AminoAcid {
  three: string;
  one: string;
  name: string;
  /** Side chain from the alpha carbon (empty for glycine). */
  side: string;
  /** Side chain at pH 7, where it differs. */
  side7?: string;
  kind: "nonpolar" | "polar" | "acidic" | "basic" | "special";
}

export const AMINO_ACIDS: AminoAcid[] = [
  { three: "Gly", one: "G", name: "glycine", side: "", kind: "special" },
  { three: "Ala", one: "A", name: "alanine", side: "C", kind: "nonpolar" },
  { three: "Val", one: "V", name: "valine", side: "C(C)C", kind: "nonpolar" },
  { three: "Leu", one: "L", name: "leucine", side: "CC(C)C", kind: "nonpolar" },
  { three: "Ile", one: "I", name: "isoleucine", side: "[C@@H](C)CC", kind: "nonpolar" },
  { three: "Met", one: "M", name: "methionine", side: "CCSC", kind: "nonpolar" },
  { three: "Phe", one: "F", name: "phenylalanine", side: "Cc1ccccc1", kind: "nonpolar" },
  { three: "Trp", one: "W", name: "tryptophan", side: "Cc1c[nH]c2ccccc12", kind: "nonpolar" },
  { three: "Pro", one: "P", name: "proline", side: "", kind: "special" },
  { three: "Ser", one: "S", name: "serine", side: "CO", kind: "polar" },
  { three: "Thr", one: "T", name: "threonine", side: "[C@H](O)C", kind: "polar" },
  { three: "Cys", one: "C", name: "cysteine", side: "CS", kind: "polar" },
  { three: "Tyr", one: "Y", name: "tyrosine", side: "Cc1ccc(O)cc1", kind: "polar" },
  { three: "Asn", one: "N", name: "asparagine", side: "CC(N)=O", kind: "polar" },
  { three: "Gln", one: "Q", name: "glutamine", side: "CCC(N)=O", kind: "polar" },
  { three: "Asp", one: "D", name: "aspartic acid", side: "CC(=O)O", side7: "CC(=O)[O-]", kind: "acidic" },
  { three: "Glu", one: "E", name: "glutamic acid", side: "CCC(=O)O", side7: "CCC(=O)[O-]", kind: "acidic" },
  { three: "Lys", one: "K", name: "lysine", side: "CCCCN", side7: "CCCC[NH3+]", kind: "basic" },
  { three: "Arg", one: "R", name: "arginine", side: "CCCNC(N)=N", side7: "CCCNC(N)=[NH2+]", kind: "basic" },
  { three: "His", one: "H", name: "histidine", side: "Cc1c[nH]cn1", kind: "basic" },
  { three: "Sec", one: "U", name: "selenocysteine", side: "C[SeH]", kind: "special" },
  { three: "Orn", one: "O", name: "ornithine", side: "CCCN", side7: "CCC[NH3+]", kind: "basic" },
];

export type AAForm = "side" | "residue" | "free" | "zwitterion";

/** SMILES for an amino acid in the given form; "*" marks backbone stubs. */
export function aaSmiles(aa: AminoAcid, form: AAForm, ph7: boolean): string {
  const r = ph7 && aa.side7 ? aa.side7 : aa.side;
  if (aa.three === "Pro") {
    return { side: "*C1CCCN1*", residue: "*N1CCC[C@H]1C(=O)*", free: "OC(=O)[C@@H]1CCCN1", zwitterion: "[O-]C(=O)[C@@H]1CCC[NH2+]1" }[form];
  }
  if (aa.three === "Gly") {
    return { side: "*[H]", residue: "*NCC(=O)*", free: "NCC(=O)O", zwitterion: "[NH3+]CC(=O)[O-]" }[form];
  }
  const sc = `(${r})`;
  return {
    side: `*${r}`,
    residue: `*N[C@@H]${sc}C(=O)*`,
    free: `N[C@@H]${sc}C(=O)O`,
    zwitterion: `[NH3+][C@@H]${sc}C(=O)[O-]`,
  }[form];
}

/** Add an amino acid to the drawing to the right of what is there; returns the new atom ids. */
export async function insertAminoAcid(doc: Doc, aa: AminoAcid, form: AAForm, ph7: boolean): Promise<number[]> {
  const x0 = doc.atoms.length ? Math.max(...doc.atoms.map((a) => a.x)) + 2 : 0;
  const y0 = doc.atoms.length ? doc.atoms.reduce((s, a) => s + a.y, 0) / doc.atoms.length : 0;
  if (form === "side" && aa.three !== "Gly" && aa.three !== "Pro") {
    return insertResidue(doc, { name: aa.three, label: aa.three, smiles: aaSmiles(aa, "side", ph7), group: "" }, { x: x0 + 1, y: y0 + 1 });
  }
  const m = await rdkit();
  const mol = m.get_mol(aaSmiles(aa, form, ph7));
  if (!mol) throw new Error(`Could not build ${aa.name}`);
  mol.set_new_coords(true);
  const block = mol.get_molblock(JSON.stringify({ kekulize: true }));
  mol.delete();
  const before = new Set(doc.atoms.map((a) => a.id));
  fromMolblock(block, doc);
  const mine = doc.atoms.filter((a) => !before.has(a.id));
  const minX = Math.min(...mine.map((a) => a.x));
  const cy = mine.reduce((s, a) => s + a.y, 0) / mine.length;
  for (const a of mine) {
    a.x += x0 - minX;
    a.y += y0 - cy;
    // "*" ends are backbone stubs: wavy line, no label
    if (a.el === "*" || a.label === "R" || a.label === "*") Object.assign(a, { el: "*", stub: true, noCheck: true, label: undefined });
  }
  // the side-chain form of Gly and Pro has stubs too: name them like the other residues
  if (form === "side") {
    const idx = new Index(doc);
    const stub = mine.find((a) => a.stub && idx.neighbors(a.id).length);
    if (stub) stub.label = aa.three;
  }
  return mine.map((a) => a.id);
}

// ---------------------------------------------------------------- peptides

export type Termini = "free" | "zwitterion" | "stubs" | "capped";

/** One residue inside a chain, N to C: N–Cα(R)–C(=O), with the alpha carbon written as L. */
function unit(aa: AminoAcid, ph7: boolean): string {
  if (aa.three === "Pro") return "N1CCC[C@H]1C(=O)";
  if (aa.three === "Gly") return "NCC(=O)";
  return `N[C@@H](${ph7 && aa.side7 ? aa.side7 : aa.side})C(=O)`;
}

/** SMILES of a peptide (N-terminus first). */
export function peptideSmiles(seq: AminoAcid[], termini: Termini, ph7: boolean): string {
  if (!seq.length) return "";
  let body = seq.map((aa) => unit(aa, ph7)).join("");
  if (termini === "zwitterion") body = body.replace(/^N/, seq[0].three === "Pro" ? "[NH2+]" : "[NH3+]");
  const pre = { free: "", zwitterion: "", stubs: "*", capped: "CC(=O)" }[termini];
  const post = { free: "O", zwitterion: "[O-]", stubs: "*", capped: "N" }[termini];
  return pre + body + post;
}

/** Read a sequence typed as one-letter codes (SHD), or three-letter codes with any separator (Ser-His-Asp). */
export function parseSequence(text: string): { seq: AminoAcid[]; bad: string[] } {
  const t = text.trim();
  const seq: AminoAcid[] = [], bad: string[] = [];
  if (!t) return { seq, bad };
  const byThree = new Map(AMINO_ACIDS.map((a) => [a.three.toLowerCase(), a]));
  const byOne = new Map(AMINO_ACIDS.map((a) => [a.one, a]));
  const parts = t.split(/[\s,;\-–·.]+/).filter(Boolean);
  const three = parts.length > 1 || (parts[0].length % 3 === 0 && /^([A-Z][a-z]{2})+$/.test(parts[0]));
  if (three) {
    for (const p of parts) {
      // allow run-together codes such as SerHisAsp
      const chunks = /^([A-Z][a-z]{2})+$/.test(p) ? p.match(/[A-Z][a-z]{2}/g)! : [p];
      for (const c of chunks) {
        const aa = byThree.get(c.toLowerCase()) ?? (c.length === 1 ? byOne.get(c.toUpperCase()) : undefined);
        if (aa) seq.push(aa);
        else bad.push(c);
      }
    }
  } else {
    for (const ch of parts.join("")) {
      const aa = byOne.get(ch.toUpperCase());
      if (aa) seq.push(aa);
      else bad.push(ch);
    }
  }
  return { seq, bad };
}

export const sequenceText = (seq: AminoAcid[]) => seq.map((a) => a.three).join("-");

/** Add a peptide to the drawing, to the right of what is there, with its sequence as a caption. */
export async function insertPeptide(doc: Doc, seq: AminoAcid[], termini: Termini, ph7: boolean): Promise<number[]> {
  if (!seq.length) return [];
  const m = await rdkit();
  const mol = m.get_mol(peptideSmiles(seq, termini, ph7));
  if (!mol) throw new Error("Could not build this peptide");
  mol.set_new_coords(true);
  const block = mol.get_molblock(JSON.stringify({ kekulize: true }));
  mol.delete();
  const x0 = doc.atoms.length ? Math.max(...doc.atoms.map((a) => a.x)) + 2 : 0;
  const y0 = doc.atoms.length ? doc.atoms.reduce((s, a) => s + a.y, 0) / doc.atoms.length : 0;
  const before = new Set(doc.atoms.map((a) => a.id));
  fromMolblock(block, doc);
  const mine = doc.atoms.filter((a) => !before.has(a.id));
  // lay the backbone out horizontally: turn so the first and last backbone atoms are level
  const ends = [mine[termini === "capped" ? 3 : termini === "stubs" ? 1 : 0], mine[mine.length - 1]];
  const ang = Math.atan2(ends[1].y - ends[0].y, ends[1].x - ends[0].x);
  const c = Math.cos(-ang), sn = Math.sin(-ang);
  for (const a of mine) [a.x, a.y] = [a.x * c - a.y * sn, a.x * sn + a.y * c];
  const minX = Math.min(...mine.map((a) => a.x)), maxY = Math.max(...mine.map((a) => a.y));
  const cy = mine.reduce((s, a) => s + a.y, 0) / mine.length;
  for (const a of mine) {
    a.x += x0 - minX;
    a.y += y0 - cy;
    if (a.el === "*" || a.label === "R" || a.label === "*") Object.assign(a, { el: "*", stub: true, noCheck: true, label: undefined });
  }
  const xs = mine.map((a) => a.x);
  doc.texts.push({ id: doc.nextId++, x: (Math.min(...xs) + Math.max(...xs)) / 2, y: maxY - cy + y0 + 1.3, text: (termini === "capped" ? "Ac-" : "") + sequenceText(seq) + (termini === "capped" ? "-NH_2" : ""), align: "center" });
  return mine.map((a) => a.id);
}
