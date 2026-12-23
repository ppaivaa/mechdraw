// Offline name dictionary: the compounds that come up in enzyme mechanisms, hydrolysis studies,
// polyurethane chemistry and the lab. Each entry has its preferred name, synonyms and
// abbreviations, the CAS registry number and an isomeric SMILES (L-amino acids, D-sugars).

export type Category = "amino acid" | "cofactor" | "substrate" | "polyurethane" | "solvent" | "reagent";

export interface Entry {
  name: string;
  synonyms: string[];
  cas: string;
  smiles: string;
  category: Category;
}

const e = (category: Category, name: string, cas: string, smiles: string, ...synonyms: string[]): Entry => ({ name, synonyms, cas, smiles, category });

const AA = "amino acid", CO = "cofactor", SU = "substrate", PU = "polyurethane", SO = "solvent", RE = "reagent";

export const DICTIONARY: Entry[] = [
  // amino acids (L unless noted)
  e(AA, "L-glycine", "56-40-6", "NCC(=O)O", "glycine", "Gly"),
  e(AA, "L-alanine", "56-41-7", "C[C@H](N)C(=O)O", "alanine", "Ala"),
  e(AA, "L-valine", "72-18-4", "CC(C)[C@H](N)C(=O)O", "valine", "Val"),
  e(AA, "L-leucine", "61-90-5", "CC(C)C[C@H](N)C(=O)O", "leucine", "Leu"),
  e(AA, "L-isoleucine", "73-32-5", "CC[C@H](C)[C@H](N)C(=O)O", "isoleucine", "Ile"),
  e(AA, "L-proline", "147-85-3", "OC(=O)[C@@H]1CCCN1", "proline", "Pro"),
  e(AA, "L-phenylalanine", "63-91-2", "N[C@@H](Cc1ccccc1)C(=O)O", "phenylalanine", "Phe"),
  e(AA, "L-tryptophan", "73-22-3", "N[C@@H](Cc1c[nH]c2ccccc12)C(=O)O", "tryptophan", "Trp"),
  e(AA, "L-methionine", "63-68-3", "CSCC[C@H](N)C(=O)O", "methionine", "Met"),
  e(AA, "L-serine", "56-45-1", "N[C@@H](CO)C(=O)O", "serine", "Ser"),
  e(AA, "L-threonine", "72-19-5", "C[C@@H](O)[C@H](N)C(=O)O", "threonine", "Thr"),
  e(AA, "L-cysteine", "52-90-4", "N[C@@H](CS)C(=O)O", "cysteine", "Cys"),
  e(AA, "L-tyrosine", "60-18-4", "N[C@@H](Cc1ccc(O)cc1)C(=O)O", "tyrosine", "Tyr"),
  e(AA, "L-asparagine", "70-47-3", "N[C@@H](CC(N)=O)C(=O)O", "asparagine", "Asn"),
  e(AA, "L-glutamine", "56-85-9", "N[C@@H](CCC(N)=O)C(=O)O", "glutamine", "Gln"),
  e(AA, "L-aspartic acid", "56-84-8", "N[C@@H](CC(=O)O)C(=O)O", "aspartic acid", "aspartate", "Asp"),
  e(AA, "L-glutamic acid", "56-86-0", "N[C@@H](CCC(=O)O)C(=O)O", "glutamic acid", "glutamate", "Glu"),
  e(AA, "L-lysine", "56-87-1", "NCCCC[C@H](N)C(=O)O", "lysine", "Lys"),
  e(AA, "L-arginine", "74-79-3", "N[C@@H](CCCNC(N)=N)C(=O)O", "arginine", "Arg"),
  e(AA, "L-histidine", "71-00-1", "N[C@@H](Cc1c[nH]cn1)C(=O)O", "histidine", "His"),
  e(AA, "L-selenocysteine", "10236-58-5", "N[C@@H](C[SeH])C(=O)O", "selenocysteine", "Sec"),
  e(AA, "L-ornithine", "70-26-8", "NCCC[C@H](N)C(=O)O", "ornithine", "Orn"),
  e(AA, "L-citrulline", "372-75-8", "NC(=O)NCCC[C@H](N)C(=O)O", "citrulline", "Cit"),
  e(AA, "γ-aminobutyric acid", "56-12-2", "NCCCC(=O)O", "GABA", "4-aminobutanoic acid"),
  e(AA, "β-alanine", "107-95-9", "NCCC(=O)O", "beta-alanine", "3-aminopropanoic acid"),
  e(AA, "taurine", "107-35-7", "NCCS(=O)(=O)O", "2-aminoethanesulfonic acid"),
  e(AA, "glutathione", "70-18-8", "N[C@@H](CCC(=O)N[C@@H](CS)C(=O)NCC(=O)O)C(=O)O", "GSH", "reduced glutathione"),

  // cofactors and metabolites
  e(CO, "pyridoxal 5′-phosphate", "54-47-7", "Cc1ncc(COP(=O)(O)O)c(C=O)c1O", "PLP", "pyridoxal phosphate", "pyridoxal 5'-phosphate"),
  e(CO, "pyridoxal", "66-72-8", "Cc1ncc(CO)c(C=O)c1O"),
  e(CO, "pyridoxamine", "85-87-0", "Cc1ncc(CO)c(CN)c1O"),
  e(CO, "pyridoxine", "65-23-6", "Cc1ncc(CO)c(CO)c1O", "vitamin B6"),
  e(CO, "thiamine diphosphate", "136-08-3", "Cc1ncc(C[n+]2csc(CCOP(=O)(O)OP(=O)(O)O)c2C)c(N)n1", "ThDP", "TPP", "thiamine pyrophosphate"),
  e(CO, "biotin", "58-85-5", "OC(=O)CCCC[C@@H]1SC[C@@H]2NC(=O)N[C@H]12", "vitamin B7", "vitamin H"),
  e(CO, "(R)-lipoic acid", "1200-22-2", "OC(=O)CCCC[C@@H]1CCSS1", "lipoic acid", "α-lipoic acid", "thioctic acid"),
  e(CO, "L-ascorbic acid", "50-81-7", "OC[C@H](O)[C@H]1OC(=O)C(O)=C1O", "ascorbic acid", "vitamin C"),
  e(CO, "S-adenosyl-L-methionine", "29908-03-0", "C[S+](CC[C@H](N)C(=O)[O-])C[C@H]1O[C@@H](n2cnc3c(N)ncnc32)[C@H](O)[C@@H]1O", "SAM", "AdoMet", "S-adenosylmethionine"),
  e(CO, "adenosine", "58-61-7", "Nc1ncnc2c1ncn2[C@@H]1O[C@H](CO)[C@@H](O)[C@H]1O"),
  e(CO, "adenosine 5′-monophosphate", "61-19-8", "Nc1ncnc2c1ncn2[C@@H]1O[C@H](COP(=O)(O)O)[C@@H](O)[C@H]1O", "AMP", "adenylic acid"),
  e(CO, "adenosine 5′-diphosphate", "58-64-0", "Nc1ncnc2c1ncn2[C@@H]1O[C@H](COP(=O)(O)OP(=O)(O)O)[C@@H](O)[C@H]1O", "ADP"),
  e(CO, "adenosine 5′-triphosphate", "56-65-5", "Nc1ncnc2c1ncn2[C@@H]1O[C@H](COP(=O)(O)OP(=O)(O)OP(=O)(O)O)[C@@H](O)[C@H]1O", "ATP"),
  e(CO, "NAD+", "53-84-9", "NC(=O)c1ccc[n+](c1)[C@@H]1O[C@H](COP(=O)([O-])OP(=O)(O)OC[C@H]2O[C@@H](n3cnc4c(N)ncnc43)[C@H](O)[C@@H]2O)[C@@H](O)[C@H]1O", "NAD", "nicotinamide adenine dinucleotide", "β-NAD+"),
  e(CO, "NADH", "58-68-4", "NC(=O)C1=CN(C=CC1)[C@@H]1O[C@H](COP(=O)(O)OP(=O)(O)OC[C@H]2O[C@@H](n3cnc4c(N)ncnc43)[C@H](O)[C@@H]2O)[C@@H](O)[C@H]1O", "reduced NAD", "β-NADH"),
  e(CO, "riboflavin", "83-88-5", "Cc1cc2nc3c(=O)[nH]c(=O)nc-3n(C[C@H](O)[C@H](O)[C@H](O)CO)c2cc1C", "vitamin B2"),
  e(CO, "flavin mononucleotide", "146-17-8", "Cc1cc2nc3c(=O)[nH]c(=O)nc-3n(C[C@H](O)[C@H](O)[C@H](O)COP(=O)(O)O)c2cc1C", "FMN", "riboflavin 5′-phosphate"),
  e(CO, "flavin adenine dinucleotide", "146-14-5", "Cc1cc2nc3c(=O)[nH]c(=O)nc-3n(C[C@H](O)[C@H](O)[C@H](O)COP(=O)(O)OP(=O)(O)OC[C@H]3O[C@@H](n4cnc5c(N)ncnc54)[C@H](O)[C@@H]3O)c2cc1C", "FAD"),
  e(CO, "coenzyme A", "85-61-0", "CC(C)(COP(=O)(O)OP(=O)(O)OC[C@H]1O[C@@H](n2cnc3c(N)ncnc32)[C@H](O)[C@@H]1OP(=O)(O)O)[C@@H](O)C(=O)NCCC(=O)NCCS", "CoA", "CoASH"),
  e(CO, "acetyl coenzyme A", "72-89-9", "CC(=O)SCCNC(=O)CCNC(=O)[C@H](O)C(C)(C)COP(=O)(O)OP(=O)(O)OC[C@H]1O[C@@H](n2cnc3c(N)ncnc32)[C@H](O)[C@@H]1OP(=O)(O)O", "acetyl-CoA"),
  e(CO, "folic acid", "59-30-3", "Nc1nc2ncc(CNc3ccc(cc3)C(=O)N[C@@H](CCC(=O)O)C(=O)O)nc2c(=O)[nH]1", "folate", "vitamin B9"),
  e(CO, "pyruvic acid", "127-17-3", "CC(=O)C(=O)O", "pyruvate"),
  e(CO, "L-lactic acid", "79-33-4", "C[C@H](O)C(=O)O", "lactic acid", "lactate"),
  e(CO, "D-glucose", "50-99-7", "OC[C@H]1OC(O)[C@H](O)[C@@H](O)[C@@H]1O", "glucose", "dextrose"),
  e(CO, "choline", "62-49-7", "C[N+](C)(C)CCO"),
  e(CO, "acetylcholine", "51-84-3", "CC(=O)OCC[N+](C)(C)C", "ACh"),

  // hydrolase substrates, products and inhibitors
  e(SU, "4-nitrophenyl acetate", "830-03-5", "CC(=O)Oc1ccc(cc1)[N+](=O)[O-]", "p-nitrophenyl acetate", "pNPA"),
  e(SU, "4-nitrophenyl butyrate", "2635-84-9", "CCCC(=O)Oc1ccc(cc1)[N+](=O)[O-]", "p-nitrophenyl butyrate", "pNPB"),
  e(SU, "4-nitrophenol", "100-02-7", "Oc1ccc(cc1)[N+](=O)[O-]", "p-nitrophenol", "pNP"),
  e(SU, "phenyl acetate", "122-79-2", "CC(=O)Oc1ccccc1"),
  e(SU, "methyl acetate", "79-20-9", "COC(C)=O"),
  e(SU, "vinyl acetate", "108-05-4", "CC(=O)OC=C"),
  e(SU, "triacetin", "102-76-1", "CC(=O)OCC(COC(C)=O)OC(C)=O", "glyceryl triacetate"),
  e(SU, "tributyrin", "60-01-5", "CCCC(=O)OCC(COC(=O)CCC)OC(=O)CCC", "glyceryl tributyrate"),
  e(SU, "acetamide", "60-35-5", "CC(N)=O"),
  e(SU, "N-methylacetamide", "79-16-3", "CNC(C)=O", "NMA"),
  e(SU, "urea", "57-13-6", "NC(N)=O", "carbamide"),
  e(SU, "methyl carbamate", "598-55-0", "COC(N)=O"),
  e(SU, "ethyl carbamate", "51-79-6", "CCOC(N)=O", "urethane"),
  e(SU, "S-methyl thioacetate", "1534-08-3", "CSC(C)=O", "methyl thioacetate"),
  e(SU, "acetic anhydride", "108-24-7", "CC(=O)OC(C)=O", "Ac2O"),
  e(SU, "dimethyl carbonate", "616-38-6", "COC(=O)OC", "DMC"),
  e(SU, "diethyl carbonate", "105-58-8", "CCOC(=O)OCC", "DEC"),
  e(SU, "ε-caprolactone", "502-44-3", "O=C1CCCCCO1", "caprolactone", "epsilon-caprolactone"),
  e(SU, "ε-caprolactam", "105-60-2", "O=C1CCCCCN1", "caprolactam", "epsilon-caprolactam"),
  e(SU, "aspirin", "50-78-2", "CC(=O)Oc1ccccc1C(=O)O", "acetylsalicylic acid"),
  e(SU, "paracetamol", "103-90-2", "CC(=O)Nc1ccc(O)cc1", "acetaminophen"),
  e(SU, "bis(2-hydroxyethyl) terephthalate", "959-26-2", "OCCOC(=O)c1ccc(cc1)C(=O)OCCO", "BHET"),
  e(SU, "terephthalic acid", "100-21-0", "OC(=O)c1ccc(cc1)C(=O)O", "TPA"),
  e(SU, "glycolic acid", "79-14-1", "OCC(=O)O", "hydroxyacetic acid"),
  e(SU, "adipic acid", "124-04-9", "OC(=O)CCCCC(=O)O", "hexanedioic acid"),
  e(SU, "diisopropyl fluorophosphate", "55-91-4", "CC(C)OP(=O)(F)OC(C)C", "DFP"),
  e(SU, "phenylmethylsulfonyl fluoride", "329-98-6", "O=S(=O)(F)Cc1ccccc1", "PMSF"),

  // polyurethane building blocks
  e(PU, "4,4′-methylenedianiline", "101-77-9", "Nc1ccc(Cc2ccc(N)cc2)cc1", "MDA", "4,4'-methylenedianiline", "4,4′-diaminodiphenylmethane"),
  e(PU, "4,4′-methylene diphenyl diisocyanate", "101-68-8", "O=C=Nc1ccc(Cc2ccc(cc2)N=C=O)cc1", "MDI", "4,4'-MDI", "methylene diphenyl diisocyanate"),
  e(PU, "toluene 2,4-diisocyanate", "584-84-9", "Cc1ccc(cc1N=C=O)N=C=O", "2,4-TDI", "TDI"),
  e(PU, "2,4-diaminotoluene", "95-80-7", "Cc1ccc(N)cc1N", "2,4-TDA", "TDA", "toluene-2,4-diamine"),
  e(PU, "hexamethylene diisocyanate", "822-06-0", "O=C=NCCCCCCN=C=O", "HDI"),
  e(PU, "hexamethylenediamine", "124-09-4", "NCCCCCCN", "HMDA", "1,6-diaminohexane"),
  e(PU, "isophorone diisocyanate", "4098-71-9", "CC1(C)CC(CC(C)(CN=C=O)C1)N=C=O", "IPDI"),
  e(PU, "phenyl isocyanate", "103-71-9", "O=C=Nc1ccccc1"),
  e(PU, "methyl N-phenylcarbamate", "2603-10-3", "COC(=O)Nc1ccccc1", "methyl phenylcarbamate"),
  e(PU, "aniline", "62-53-3", "Nc1ccccc1"),
  e(PU, "ethylene glycol", "107-21-1", "OCCO", "1,2-ethanediol", "EG", "MEG"),
  e(PU, "diethylene glycol", "111-46-6", "OCCOCCO", "DEG"),
  e(PU, "propylene glycol", "57-55-6", "CC(O)CO", "1,2-propanediol"),
  e(PU, "1,4-butanediol", "110-63-4", "OCCCCO", "BDO", "butane-1,4-diol"),
  e(PU, "glycerol", "56-81-5", "OCC(O)CO", "glycerin"),
  e(PU, "1,4-diazabicyclo[2.2.2]octane", "280-57-9", "C1CN2CCN1CC2", "DABCO", "triethylenediamine"),
  e(PU, "benzyl alcohol", "100-51-6", "OCc1ccccc1"),

  // solvents
  e(SO, "water", "7732-18-5", "O", "H2O"),
  e(SO, "methanol", "67-56-1", "CO", "MeOH"),
  e(SO, "ethanol", "64-17-5", "CCO", "EtOH"),
  e(SO, "2-propanol", "67-63-0", "CC(C)O", "isopropanol", "IPA", "iPrOH"),
  e(SO, "1-butanol", "71-36-3", "CCCCO", "n-butanol", "BuOH"),
  e(SO, "tert-butanol", "75-65-0", "CC(C)(C)O", "t-BuOH", "tert-butyl alcohol"),
  e(SO, "acetone", "67-64-1", "CC(C)=O", "propan-2-one"),
  e(SO, "acetonitrile", "75-05-8", "CC#N", "MeCN", "ACN"),
  e(SO, "dimethyl sulfoxide", "67-68-5", "CS(C)=O", "DMSO"),
  e(SO, "N,N-dimethylformamide", "68-12-2", "CN(C)C=O", "DMF", "dimethylformamide"),
  e(SO, "N,N-dimethylacetamide", "127-19-5", "CN(C)C(C)=O", "DMAc", "DMA"),
  e(SO, "N-methyl-2-pyrrolidone", "872-50-4", "CN1CCCC1=O", "NMP"),
  e(SO, "tetrahydrofuran", "109-99-9", "C1CCOC1", "THF"),
  e(SO, "2-methyltetrahydrofuran", "96-47-9", "CC1CCCO1", "2-MeTHF"),
  e(SO, "1,4-dioxane", "123-91-1", "C1COCCO1", "dioxane"),
  e(SO, "diethyl ether", "60-29-7", "CCOCC", "ether", "Et2O"),
  e(SO, "methyl tert-butyl ether", "1634-04-4", "COC(C)(C)C", "MTBE"),
  e(SO, "1,2-dimethoxyethane", "110-71-4", "COCCOC", "DME", "glyme"),
  e(SO, "ethyl acetate", "141-78-6", "CCOC(C)=O", "EtOAc"),
  e(SO, "dichloromethane", "75-09-2", "ClCCl", "DCM", "methylene chloride", "CH2Cl2"),
  e(SO, "chloroform", "67-66-3", "ClC(Cl)Cl", "CHCl3", "trichloromethane"),
  e(SO, "carbon tetrachloride", "56-23-5", "ClC(Cl)(Cl)Cl", "CCl4"),
  e(SO, "toluene", "108-88-3", "Cc1ccccc1", "PhMe"),
  e(SO, "benzene", "71-43-2", "c1ccccc1"),
  e(SO, "chlorobenzene", "108-90-7", "Clc1ccccc1", "PhCl"),
  e(SO, "n-hexane", "110-54-3", "CCCCCC", "hexane"),
  e(SO, "n-heptane", "142-82-5", "CCCCCCC", "heptane"),
  e(SO, "cyclohexane", "110-82-7", "C1CCCCC1"),
  e(SO, "pyridine", "110-86-1", "c1ccncc1", "py"),
  e(SO, "acetic acid", "64-19-7", "CC(=O)O", "AcOH", "glacial acetic acid"),
  e(SO, "formic acid", "64-18-6", "OC=O"),
  e(SO, "trifluoroacetic acid", "76-05-1", "OC(=O)C(F)(F)F", "TFA"),
  e(SO, "2,2,2-trifluoroethanol", "75-89-8", "OCC(F)(F)F", "TFE"),
  e(SO, "1,1,1,3,3,3-hexafluoro-2-propanol", "920-66-1", "OC(C(F)(F)F)C(F)(F)F", "HFIP"),
  e(SO, "ethylene carbonate", "96-49-1", "O=C1OCCO1"),
  e(SO, "propylene carbonate", "108-32-7", "CC1COC(=O)O1"),
  e(SO, "sulfolane", "126-33-0", "O=S1(=O)CCCC1"),
  e(SO, "nitromethane", "75-52-5", "C[N+](=O)[O-]", "MeNO2"),

  // reagents and buffers
  e(RE, "tris(hydroxymethyl)aminomethane", "77-86-1", "NC(CO)(CO)CO", "Tris", "THAM", "trometamol"),
  e(RE, "HEPES", "7365-45-9", "OCCN1CCN(CCS(=O)(=O)O)CC1"),
  e(RE, "MES", "4432-31-9", "OS(=O)(=O)CCN1CCOCC1", "2-(N-morpholino)ethanesulfonic acid"),
  e(RE, "imidazole", "288-32-4", "c1c[nH]cn1"),
  e(RE, "triethylamine", "121-44-8", "CCN(CC)CC", "TEA", "Et3N", "NEt3"),
  e(RE, "N,N-diisopropylethylamine", "7087-68-5", "CCN(C(C)C)C(C)C", "DIPEA", "DIEA", "Hünig's base"),
  e(RE, "ethanolamine", "141-43-5", "NCCO", "2-aminoethanol", "MEA"),
  e(RE, "hydroxylamine", "7803-49-8", "NO"),
  e(RE, "methylamine", "74-89-5", "CN", "MeNH2"),
  e(RE, "ammonia", "7664-41-7", "N", "NH3"),
  e(RE, "carbon dioxide", "124-38-9", "O=C=O", "CO2"),
  e(RE, "formaldehyde", "50-00-0", "C=O", "methanal"),
  e(RE, "acetaldehyde", "75-07-0", "CC=O", "ethanal"),
  e(RE, "phenol", "108-95-2", "Oc1ccccc1"),
];

/** Lower-case, no spaces, dashes, primes or brackets; Greek letters spelled out. */
export function normName(s: string): string {
  return s
    .toLowerCase()
    .replace(/α/g, "alpha").replace(/β/g, "beta").replace(/γ/g, "gamma").replace(/ε/g, "epsilon")
    .replace(/[\s\-–—,'′’()[\]{}]/g, "");
}

const CAS_RE = /^\d{2,7}-\d{2}-\d$/;

/** CAS numbers carry a check digit: the weighted sum of the other digits, mod 10. */
export function validCAS(cas: string): boolean {
  if (!CAS_RE.test(cas)) return false;
  const digits = cas.replace(/-/g, "");
  const check = Number(digits.at(-1));
  const body = digits.slice(0, -1).split("").reverse();
  return body.reduce((s, d, i) => s + Number(d) * (i + 1), 0) % 10 === check;
}

let index: Map<string, Entry> | null = null;

function buildIndex(): Map<string, Entry> {
  const m = new Map<string, Entry>();
  for (const en of DICTIONARY) {
    for (const k of [en.name, ...en.synonyms]) {
      const n = normName(k);
      if (!m.has(n)) m.set(n, en);
    }
    m.set(en.cas, en);
  }
  return m;
}

/** Exact lookup by name, synonym, abbreviation or CAS number. */
export function lookupName(q: string): Entry | null {
  index ??= buildIndex();
  const t = q.trim();
  if (!t) return null;
  return index.get(t) ?? index.get(normName(t)) ?? null;
}

/** Entries whose names start with (then contain) the query, for suggestions while typing. */
export function suggest(q: string, limit = 12): Entry[] {
  const n = normName(q);
  if (n.length < 2) return [];
  const starts: Entry[] = [], contains: Entry[] = [];
  for (const en of DICTIONARY) {
    const keys = [en.name, ...en.synonyms].map(normName);
    if (keys.some((k) => k.startsWith(n)) || en.cas.startsWith(q.trim())) starts.push(en);
    else if (keys.some((k) => k.includes(n))) contains.push(en);
  }
  return [...starts, ...contains].slice(0, limit);
}
