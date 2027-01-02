// Group abbreviations: drawn as a label, exported as the full structure.
// `smiles` starts with the attachment point "*"; `rev` is how the label reads when it hangs off the left.

import { condensed } from "./condensed";

export interface Abbrev {
  smiles: string;
  rev?: string;
}

/** Straight alkyl chains C4H9 … C24H49 (fatty acyl tails), written H31C15 when hanging off the left. */
const ALKYLS: Record<string, Abbrev> = Object.fromEntries(
  Array.from({ length: 21 }, (_, i) => i + 4).map((n) => [`C${n}H${2 * n + 1}`, { smiles: "*" + "C".repeat(n), rev: `H${2 * n + 1}C${n}` }]),
);

export const ABBREVIATIONS: Record<string, Abbrev> = {
  ...ALKYLS,
  Me: { smiles: "*C" },
  Et: { smiles: "*CC" },
  Pr: { smiles: "*CCC" },
  iPr: { smiles: "*C(C)C" },
  nBu: { smiles: "*CCCC" },
  Bu: { smiles: "*CCCC" },
  tBu: { smiles: "*C(C)(C)C" },
  Ph: { smiles: "*c1ccccc1" },
  Bn: { smiles: "*Cc1ccccc1" },
  Bz: { smiles: "*C(=O)c1ccccc1" },
  Ac: { smiles: "*C(C)=O" },
  OAc: { smiles: "*OC(C)=O", rev: "AcO" },
  OMe: { smiles: "*OC", rev: "MeO" },
  OEt: { smiles: "*OCC", rev: "EtO" },
  OPh: { smiles: "*Oc1ccccc1", rev: "PhO" },
  OBn: { smiles: "*OCc1ccccc1", rev: "BnO" },
  OtBu: { smiles: "*OC(C)(C)C", rev: "tBuO" },
  OTs: { smiles: "*OS(=O)(=O)c1ccc(C)cc1", rev: "TsO" },
  OMs: { smiles: "*OS(C)(=O)=O", rev: "MsO" },
  OTf: { smiles: "*OS(=O)(=O)C(F)(F)F", rev: "TfO" },
  Ts: { smiles: "*S(=O)(=O)c1ccc(C)cc1" },
  Ms: { smiles: "*S(C)(=O)=O" },
  Tf: { smiles: "*S(=O)(=O)C(F)(F)F" },
  Boc: { smiles: "*C(=O)OC(C)(C)C" },
  Cbz: { smiles: "*C(=O)OCc1ccccc1" },
  Fmoc: { smiles: "*C(=O)OCC1c2ccccc2-c2ccccc12" },
  TMS: { smiles: "*[Si](C)(C)C" },
  TBS: { smiles: "*[Si](C)(C)C(C)(C)C" },
  OTBS: { smiles: "*O[Si](C)(C)C(C)(C)C", rev: "TBSO" },
  CO2H: { smiles: "*C(=O)O", rev: "HO2C" },
  COOH: { smiles: "*C(=O)O", rev: "HOOC" },
  CO2Me: { smiles: "*C(=O)OC", rev: "MeO2C" },
  CO2Et: { smiles: "*C(=O)OCC", rev: "EtO2C" },
  "CO2-": { smiles: "*C(=O)[O-]", rev: "-O2C" },
  COO: { smiles: "*C(=O)[O-]", rev: "OOC" },
  CHO: { smiles: "*C=O", rev: "OHC" },
  CN: { smiles: "*C#N", rev: "NC" },
  NO2: { smiles: "*[N+](=O)[O-]", rev: "O2N" },
  CF3: { smiles: "*C(F)(F)F", rev: "F3C" },
  CCl3: { smiles: "*C(Cl)(Cl)Cl", rev: "Cl3C" },
  NHAc: { smiles: "*NC(C)=O", rev: "AcHN" },
  NHBoc: { smiles: "*NC(=O)OC(C)(C)C", rev: "BocHN" },
  NHMe: { smiles: "*NC", rev: "MeHN" },
  NMe2: { smiles: "*N(C)C", rev: "Me2N" },
  NEt2: { smiles: "*N(CC)CC", rev: "Et2N" },
  SMe: { smiles: "*SC", rev: "MeS" },
  SO3H: { smiles: "*S(=O)(=O)O", rev: "HO3S" },
  "SO3-": { smiles: "*S(=O)(=O)[O-]", rev: "-O3S" },
  OPO3H2: { smiles: "*OP(=O)(O)O", rev: "H2O3PO" },
  "OPO3^{2-}": { smiles: "*OP(=O)([O-])[O-]", rev: "^{2-}O3PO" },
  CONH2: { smiles: "*C(N)=O", rev: "H2NOC" },
  NH3: { smiles: "*[NH3+]", rev: "H3N" },
  "NH3+": { smiles: "*[NH3+]", rev: "+H3N" },
  "NH3^+": { smiles: "*[NH3+]", rev: "^+H3N" },
};

/** The group a label stands for: a listed abbreviation, or a condensed formula such as COOCH3. */
export function abbrevOf(label: string | undefined): Abbrev | undefined {
  if (!label) return undefined;
  return Object.hasOwn(ABBREVIATIONS, label) ? ABBREVIATIONS[label] : (condensed(label) ?? undefined);
}

/** Reversed form of a label for a group hanging off the left of its bond. */
export function reversedLabel(label: string): string {
  const ab = abbrevOf(label);
  if (ab?.rev) return ab.rev;
  return label;
}
