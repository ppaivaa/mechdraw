import type { Doc } from "../model/types";
import { Index, clone } from "../model/doc";
import { toMolblock } from "./molfile";
import { rdkit } from "./rdkit";

// Names for a selected part of a molecule: the selection is cut out with a dummy atom "*" on each
// bond that leaves it, and the result is matched against common groups (phenyl, carbonyl, amide…).

const GROUPS: [string, string][] = [
  // one attachment
  ["C*", "methyl"], ["CC*", "ethyl"], ["CCC*", "propyl"], ["CC(C)*", "isopropyl"], ["CCCC*", "butyl"],
  ["CC(C)C*", "isobutyl"], ["CCC(C)*", "sec-butyl"], ["CC(C)(C)*", "tert-butyl"], ["C=C*", "vinyl"], ["C=CC*", "allyl"],
  ["C#C*", "ethynyl"], ["c1ccccc1*", "phenyl"], ["c1ccccc1C*", "benzyl"], ["Cc1ccc(*)cc1", "p-tolyl"],
  ["c1ccc2ccccc2c1*", "naphthyl"], ["c1ccncc1*", "pyridyl"], ["C1CCCCC1*", "cyclohexyl"], ["C1CCCC1*", "cyclopentyl"], ["C1CC1*", "cyclopropyl"],
  ["O*", "hydroxyl"], ["CO*", "methoxy"], ["CCO*", "ethoxy"], ["c1ccccc1O*", "phenoxy"], ["S*", "thiol (sulfanyl)"], ["CS*", "methylthio"],
  ["N*", "amino"], ["CN*", "methylamino"], ["CN(C)*", "dimethylamino"], ["[NH3+]*", "ammonio"], ["N#C*", "cyano (nitrile)"],
  ["O=[N+]([O-])*", "nitro"], ["O=C*", "formyl"], ["CC(=O)*", "acetyl"], ["c1ccccc1C(=O)*", "benzoyl"], ["OC(=O)*", "carboxyl"],
  ["[O-]C(=O)*", "carboxylate"], ["COC(=O)*", "methoxycarbonyl (methyl ester)"], ["CCOC(=O)*", "ethoxycarbonyl (ethyl ester)"],
  ["NC(=O)*", "carbamoyl (primary amide)"], ["CC(=O)O*", "acetoxy"], ["CC(=O)N*", "acetamido"], ["CC(C)(C)OC(=O)*", "Boc"],
  ["CC(C)(C)OC(=O)N*", "Boc-amino"], ["FC(F)(F)*", "trifluoromethyl"], ["F*", "fluoro"], ["Cl*", "chloro"], ["Br*", "bromo"], ["I*", "iodo"],
  ["Cc1ccc(S(=O)(=O)*)cc1", "tosyl"], ["CS(=O)(=O)*", "mesyl"], ["OS(=O)(=O)*", "sulfo"], ["OP(=O)(O)O*", "phosphate"], ["[Si](C)(C)(C)*", "trimethylsilyl"],
  // two attachments
  ["*C*", "methylene (–CH2–)"], ["*CC*", "ethylene (–CH2CH2–)"], ["*CCC*", "trimethylene"], ["*C=C*", "vinylene (–CH=CH–)"],
  ["*O*", "ether oxygen (–O–)"], ["*S*", "thioether (–S–)"], ["*N*", "imino (–NH–)"], ["*C(*)=O", "carbonyl (C=O)"], ["*C=O", "carbonyl (C=O)"],
  ["*OC(*)=O", "ester (–C(=O)O–)"], ["*NC(*)=O", "amide (–C(=O)NH–)"], ["*N(*)C(*)=O", "amide (–C(=O)N<)"], ["*OC(=O)N*", "carbamate (–OC(=O)NH–)"],
  ["*NC(=O)N*", "urea (–NHC(=O)NH–)"], ["*OC(=O)O*", "carbonate"], ["*SS*", "disulfide"], ["*S(*)(=O)=O", "sulfonyl"], ["*C(*)=N*", "imine"],
  ["*c1ccc(*)cc1", "1,4-phenylene (para)"], ["*c1cccc(*)c1", "1,3-phenylene (meta)"], ["*c1ccccc1*", "1,2-phenylene (ortho)"],
  ["*C(=O)C(*)=O", "1,2-dicarbonyl"], ["*OP(=O)(O)O*", "phosphodiester"],
];

const ALKANE = ["", "meth", "eth", "prop", "but", "pent", "hex", "hept", "oct", "non", "dec", "undec", "dodec", "tridec", "tetradec", "pentadec", "hexadec", "heptadec", "octadec", "nonadec", "icos"];

let table: Map<string, string> | null = null;

async function canon(smi: string): Promise<string> {
  const m = await rdkit();
  const mol = m.get_mol(smi);
  if (!mol) return "";
  try { return mol.get_smiles(); } finally { mol.delete(); }
}

async function groupTable(): Promise<Map<string, string>> {
  if (table) return table;
  const t = new Map<string, string>();
  for (const [smi, name] of GROUPS) {
    const c = await canon(smi);
    if (c && !t.has(c)) t.set(c, name);
  }
  return (table = t);
}

/** SMILES of the selected atoms with "*" on every bond that leaves the selection. */
export async function cutSmiles(doc: Doc, ids: Set<number>): Promise<{ smiles: string; cuts: number }> {
  const idx = new Index(doc);
  const d = clone(doc);
  const keep = new Set(ids);
  let cuts = 0;
  for (const b of doc.bonds) {
    const ia = ids.has(b.a), ib = ids.has(b.b);
    if (ia === ib || b.style === "hbond" || b.order === 0) continue;
    // one dummy per leaving bond, so a ring closure through the rest of the molecule stays open
    const outside = ia ? b.b : b.a, inside = ia ? b.a : b.b;
    const o = idx.atom.get(outside)!;
    const id = d.nextId++;
    d.atoms.push({ id, x: o.x, y: o.y, el: "*" });
    const nb = d.bonds.find((x) => x.id === b.id)!;
    if (nb.a === outside) nb.a = id; else nb.b = id;
    void inside;
    keep.add(id);
    cuts++;
  }
  const m = await rdkit();
  const mol = m.get_mol(toMolblock(d, { atomIds: keep }));
  if (!mol) return { smiles: "", cuts };
  try { return { smiles: mol.get_smiles(), cuts }; } finally { mol.delete(); }
}

/** A name for a part of a molecule, e.g. "phenyl", "carbonyl (C=O)", "n-decyl", or null if unknown. */
export async function groupName(doc: Doc, ids: Set<number>): Promise<string | null> {
  const { smiles, cuts } = await cutSmiles(doc, ids);
  if (!smiles || !cuts) return null;
  const hit = (await groupTable()).get(smiles);
  if (hit) return hit;
  // straight saturated chains: n-alkyl (one cut) or polymethylene (two cuts at the ends)
  const body = smiles.replace(/\*/g, "");
  if (/^C+$/.test(body) && body.length < ALKANE.length) {
    if (cuts === 1 && /^\*?C+\*?$/.test(smiles)) return `${body.length > 2 ? "n-" : ""}${ALKANE[body.length]}yl`;
    if (cuts === 2 && /^\*C+\*$/.test(smiles)) return `${ALKANE[body.length]}ane-1,${body.length}-diyl (–(CH2)${body.length}–)`;
  }
  return null;
}
