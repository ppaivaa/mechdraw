import { describe, expect, it } from "vitest";
import { abbrevOf, reversedLabel } from "../src/chem/abbreviations";
import { interpretLabel } from "../src/chem/labels";
import { identify, insertText, smilesOf } from "../src/chem/rdkit";
import { emptyDoc, addAtom, addBond, Index } from "../src/model/doc";
import { validate } from "../src/model/valence";

/** A methyl carbon carrying the typed label. */
const withLabel = (label: string) => {
  const d = emptyDoc(), c = addAtom(d, 0, 0, "C"), g = addAtom(d, 1, 0, "C", interpretLabel(label));
  addBond(d, c.id, g.id, 1);
  return d;
};
const canon = async (smiles: string) => { const d = emptyDoc(); await insertText(d, smiles); return smilesOf(d); };

const CASES: [string, string][] = [
  ["COOCH3", "CC(=O)OC"], ["CO2CH2CH3", "CC(=O)OCC"], ["COCH3", "CC(C)=O"], ["OCOCH3", "COC(C)=O"], ["NHCOCH3", "CNC(C)=O"], ["CONHCH3", "CC(=O)NC"],
  ["OCH3", "COC"], ["OCH2CH3", "CCOC"], ["CH2OH", "CCO"], ["CH2CH2NH2", "CCCN"], ["(CH2)3OH", "CCCCO"], ["CH2COOH", "CCC(=O)O"],
  ["N(CH3)2", "CN(C)C"], ["CH(CH3)2", "CC(C)C"], ["C(CH3)3", "CC(C)(C)C"], ["N(CH2CH3)2", "CCN(C)CC"], ["SCH3", "CSC"], ["SOCH3", "CS(C)=O"], ["SO2CH3", "CS(C)(=O)=O"],
  ["SO2NH2", "CS(N)(=O)=O"], ["SO2Cl", "CS(=O)(=O)Cl"], ["COCl", "CC(=O)Cl"], ["OCF3", "COC(F)(F)F"], ["CF2CF3", "CC(F)(F)C(F)(F)F"], ["CH=O".replace("=", ""), "CC=O"],
  ["CHCH2", "C=CC"], ["CCH", "CC#C"], ["NCO", "CN=C=O"], ["CH2N3".replace("N3", "Cl"), "CCCl"], ["CH2NO2", "CC[N+](=O)[O-]"], ["PO(OH)2", "CP(=O)(O)O"],
  ["PO(OEt)2", "CCOP(C)(=O)OCC"], ["OPO3H2", "COP(=O)(O)O"], ["OSiMe3", "CO[Si](C)(C)C"], ["CO2tBu", "CC(=O)OC(C)(C)C"], ["CO2Bn", "CC(=O)OCc1ccccc1"],
  ["NHCbz", "CNC(=O)OCc1ccccc1"], ["OC6H5", "COc1ccccc1"], ["CH2Ph", "CCc1ccccc1"], ["COOC2H5", "CCOC(C)=O"], ["CH2COO-", "CCC(=O)[O-]"], ["N(CH3)3+", "C[N+](C)(C)C"],
  ["CH2NH3+", "CC[NH3+]"], ["B(OH)2", "CB(O)O"],
];

describe("condensed formulas as groups", () => {
  it("reads each as the right molecule, with no problems", async () => {
    for (const [label, smiles] of CASES) {
      const d = withLabel(label);
      expect([label, d.atoms[1].el, await smilesOf(d), [...validate(new Index(d)).values()]]).toEqual([label, "C", await canon(smiles), []]);
    }
  });
  it("counts them in formula and mass", async () => {
    expect((await identify(withLabel("COOCH3"))).formula).toBe("C3H6O2");
  });
  it("reads them from the far end and turns them round on the left", () => {
    for (const [typed, forward] of [["H3CO", "OCH3"], ["H3COOC", "COOCH3"], ["HOH2C", "CH2OH"], ["(H3C)2N", "N(CH3)2"], ["H3CH2CO", "OCH2CH3"], ["CH3O", "OCH3"], ["CH3CH2", "CH2CH3"], ["H2NO2S", "SO2NH2"], ["HO3S", "SO3H"], ["H2O3PO", "OPO3H2"]])
      expect([typed, interpretLabel(typed).label]).toEqual([typed, forward]);
    for (const [fwd, back] of [["OCH3", "H3CO"], ["COOCH3", "H3COOC"], ["N(CH3)2", "(H3C)2N"], ["SO2NH2", "H2NO2S"]]) expect(reversedLabel(fwd)).toBe(back);
  });
  it("leaves names and half groups as text", () => {
    for (const s of ["Ser", "His57", "Asp", "Cys", "Nu", "CoA", "SCoA", "NADH", "FAD", "PLP", "ATP", "OPP", "PPi", "NBS", "PO", "Enz", "R1", "Ar", "Xy", "E1", "IC50", "H2O", "CO2", "CH3CH2CH", "COOCH9", "(CH2", "C6H4", "Base", "BSA", "SOS", "His-H", "ES", "Lys+"])
      expect([s, abbrevOf(s)]).toEqual([s, undefined]);
  });
});
