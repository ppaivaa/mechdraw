import { describe, expect, it } from "vitest";
import { emptyDoc } from "../src/model/doc";
import { insertText, smilesOf } from "../src/chem/rdkit";
import { ionisable, protonate } from "../src/chem/pka";
import { applyLabelTo } from "./helpers";

const at = async (smiles: string, pH: number) => {
  const d = emptyDoc();
  await insertText(d, smiles);
  await protonate(d, (s) => s.pKa > pH);
  return smilesOf(d);
};

describe("protonation at a pH", () => {
  it.each([
    ["CC(=O)O", 7.4, "CC(=O)[O-]"],
    ["CC(=O)[O-]", 2, "CC(=O)O"],
    ["CCN", 7.4, "CC[NH3+]"],
    ["CC[NH3+]", 13, "CCN"],
    ["NCC(=O)O", 7.4, "[NH3+]CC(=O)[O-]"],
    ["CC(=O)NC", 1, "CNC(C)=O"],
    ["NC(=O)c1ccccc1", 7.4, "NC(=O)c1ccccc1"],
    ["Nc1ccccc1", 7.4, "Nc1ccccc1"],
    ["Nc1ccccc1", 2, "[NH3+]c1ccccc1"],
    ["c1ccncc1", 3, "c1cc[nH+]cc1"],
    ["c1ccncc1", 7.4, "c1ccncc1"],
    ["c1c[nH]cn1", 5, "c1c[nH+]c[nH]1"],
    ["c1c[nH+]c[nH]1", 9, "c1c[nH]cn1"],
    ["Oc1ccccc1", 7.4, "Oc1ccccc1"],
    ["Oc1ccccc1", 12, "[O-]c1ccccc1"],
    ["NC(=N)NCC", 7.4, "CCNC(N)=[NH2+]"],
    ["COP(=O)(O)O", 7.4, "COP(=O)([O-])[O-]"],
    ["COP(=O)(O)O", 4, "COP(=O)([O-])O"],
    ["C1CNCCN1", 7.4, "C1C[NH2+]CCN1"],
    ["CCO", 7.4, "CCO"],
    ["CS(=O)(=O)N", 7.4, "CS(N)(=O)=O"],
    ["c1nnn[nH]1", 7.4, "c1nnn[n-]1"],
    ["C[N+](C)(C)C", 7.4, "C[N+](C)(C)C"],
    ["C[N+](=O)[O-]", 1, "C[N+](=O)[O-]"],
  ])("%s at pH %s", async (smi, pH, want) => {
    const norm = async (s: string) => { const d = emptyDoc(); await insertText(d, s); return smilesOf(d); };
    expect(await at(smi, pH)).toBe(await norm(want));
  });

  it("reads and changes group labels", async () => {
    const d = emptyDoc();
    await insertText(d, "CCCC");
    applyLabelTo(d, 0, "CO2H");
    applyLabelTo(d, 3, "NMe2");
    expect((await ionisable(d)).map((s) => s.name).sort()).toEqual(["Carboxylic acid", "Tertiary amine"]);
    await protonate(d, (s) => s.pKa > 7.4);
    expect(d.atoms[0].label).toBe("CO2-");
    expect(await smilesOf(d)).toBe("C[NH+](C)CCC(=O)[O-]");
  });

  it("keeps to the selected atoms", async () => {
    const d = emptyDoc();
    await insertText(d, "OC(=O)CCC(=O)O");
    const one = d.atoms.find((a) => a.el === "O" && !d.bonds.some((b) => b.order === 2 && (b.a === a.id || b.b === a.id)))!;
    await protonate(d, (s) => s.pKa > 7.4, new Set([one.id]));
    expect(d.atoms.filter((a) => a.charge === -1).map((a) => a.id)).toEqual([one.id]);
  });
});
