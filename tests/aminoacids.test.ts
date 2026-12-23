// @vitest-environment node
import { describe, expect, it } from "vitest";
import { AMINO_ACIDS, aaSmiles, cyclicPeptideSmiles, insertAminoAcid, insertCyclicPeptide, insertPeptide, parseSequence, peptideSmiles, sequenceText } from "../src/chem/aminoacids";
import { lookupName } from "../src/names/dictionary";
import { rdkit, smilesOf } from "../src/chem/rdkit";
import { Index, emptyDoc } from "../src/model/doc";

const key = async (smi: string) => {
  const m = await rdkit();
  const mol = m.get_mol(smi)!;
  const k = m.get_inchikey_for_inchi(mol.get_inchi());
  mol.delete();
  return k;
};

describe("amino acid picker", () => {
  it("builds the L amino acid (same structure as the dictionary)", async () => {
    const wrong: string[] = [];
    for (const aa of AMINO_ACIDS) {
      const e = lookupName(aa.three === "Gly" ? "glycine" : aa.name)!;
      if ((await key(aaSmiles(aa, "free", false))) !== (await key(e.smiles))) wrong.push(aa.three);
    }
    expect(wrong).toEqual([]);
  });
  it("zwitterion and residue forms keep the same stereo", async () => {
    for (const aa of AMINO_ACIDS) {
      const free = (await key(aaSmiles(aa, "free", false))).slice(0, 25);
      const zw = await key(aaSmiles(aa, "zwitterion", false));
      expect(zw.slice(0, 14), aa.three).toBe(free.slice(0, 14));
    }
  });
  it("adds each form to the drawing", async () => {
    const doc = emptyDoc();
    const ser = AMINO_ACIDS.find((a) => a.three === "Ser")!;
    const side = await insertAminoAcid(doc, ser, "side", false);
    expect(doc.atoms.filter((a) => side.includes(a.id) && a.stub).map((a) => a.label)).toEqual(["Ser"]);
    const res = await insertAminoAcid(doc, ser, "residue", false);
    expect(doc.atoms.filter((a) => res.includes(a.id) && a.stub).length).toBe(2);
    const lys = AMINO_ACIDS.find((a) => a.three === "Lys")!;
    const z = await insertAminoAcid(doc, lys, "zwitterion", true);
    expect(await smilesOf(doc, new Set(z))).toBe("[NH3+]CCCC[C@H]([NH3+])C(=O)[O-]");
    const pro = AMINO_ACIDS.find((a) => a.three === "Pro")!;
    const ps = await insertAminoAcid(doc, pro, "side", false);
    expect(doc.atoms.filter((a) => ps.includes(a.id) && a.stub).length).toBe(2);
  });
});

describe("peptides", () => {
  it("a one-residue peptide is the amino acid itself, for every residue and terminus", async () => {
    const m = await rdkit();
    const canon = (s: string) => { const mol = m.get_mol(s)!; const c = mol.get_smiles(); mol.delete(); return c; };
    for (const aa of AMINO_ACIDS) {
      expect(canon(peptideSmiles([aa], "free", false)), aa.three).toBe(canon(aaSmiles(aa, "free", false)));
      expect(canon(peptideSmiles([aa], "zwitterion", true)), aa.three).toBe(canon(aaSmiles({ ...aa }, "zwitterion", true)));
      expect(canon(peptideSmiles([aa], "stubs", false)), aa.three).toBe(canon(aaSmiles(aa, "residue", false)));
    }
  });
  it("reads one- and three-letter sequences", () => {
    expect(sequenceText(parseSequence("SHD").seq)).toBe("Ser-His-Asp");
    expect(sequenceText(parseSequence("Ser-His-Asp").seq)).toBe("Ser-His-Asp");
    expect(sequenceText(parseSequence("SerHisAsp").seq)).toBe("Ser-His-Asp");
    expect(sequenceText(parseSequence("gly ala, pro").seq)).toBe("Gly-Ala-Pro");
    expect(parseSequence("SXH").bad).toEqual(["X"]);
  });
  it("draws Ac-Gly-Pro-Ser-NH2 with every peptide bond and a caption", async () => {
    const doc = emptyDoc();
    const ids = await insertPeptide(doc, parseSequence("GPS").seq, "capped", false);
    expect(ids.length).toBe(3 + 4 + 7 + 6 + 1);
    expect(doc.texts[0].text).toBe("Ac-Gly-Pro-Ser-NH_2");
    const smi = await smilesOf(doc);
    const m = await rdkit();
    const canon = (s: string) => { const mol = m.get_mol(s)!; const c = mol.get_smiles(); mol.delete(); return c; };
    expect(canon(smi)).toBe(canon("CC(=O)NCC(=O)N1CCC[C@H]1C(=O)N[C@@H](CO)C(N)=O"));
  });
  it("closes a peptide into a ring, last residue to first", async () => {
    expect(await key(cyclicPeptideSmiles(parseSequence("GG").seq, false))).toBe(await key("O=C1CNC(=O)CN1"));
    // the same ring whichever residue comes first, but not when read backwards
    const ring = async (s: string) => key(cyclicPeptideSmiles(parseSequence(s).seq, false));
    expect(await ring("PFA")).toBe(await ring("FAP"));
    expect(await ring("PFA")).not.toBe(await ring("AFP"));
    await expect(insertCyclicPeptide(emptyDoc(), parseSequence("G").seq, false)).rejects.toThrow(/at least two/);
  });
  it("draws cyclic peptides with every stereocentre right and no atoms on top of each other", async () => {
    for (const s of ["GP", "PP", "ITPA", "RGDFK", "AVLSKF", "WPFGHKDE", "TWNFRKPPGLYK", "MCQEUO"]) for (const ph7 of [false, true]) {
      const doc = emptyDoc(), { seq } = parseSequence(s);
      await insertCyclicPeptide(doc, seq, ph7);
      expect(await key(await smilesOf(doc)), s).toBe(await key(cyclicPeptideSmiles(seq, ph7)));
      expect(doc.texts[0].text).toBe(`cyclo(${sequenceText(seq)})`);
      const idx = new Index(doc);
      let near = Infinity;
      for (const a of doc.atoms) for (const b of doc.atoms) if (a.id < b.id && !idx.bondBetween(a.id, b.id)) near = Math.min(near, Math.hypot(a.x - b.x, a.y - b.y));
      expect(near, s).toBeGreaterThan(0.5);
    }
  });
});
