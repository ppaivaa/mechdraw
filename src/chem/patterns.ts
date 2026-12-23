// Ready-made substructure patterns for highlighting, focused on hydrolysable groups and the
// groups that come up in enzyme mechanisms and polyurethane chemistry. SMARTS match the group's
// own atoms (carbonyl, heteroatoms and the carbons on either side).

export interface Pattern {
  name: string;
  smarts: string;
}

export const PATTERNS: Pattern[] = [
  { name: "Ester", smarts: "[#6][CX3](=O)[OX2H0][#6]" },
  { name: "Amide", smarts: "[#6][CX3](=O)[NX3]" },
  { name: "Peptide bond", smarts: "[CX4][CX3](=O)[NX3][CX4]" },
  { name: "Carbamate (urethane)", smarts: "[NX3][CX3](=O)[OX2][#6]" },
  { name: "Urea", smarts: "[NX3][CX3](=O)[NX3]" },
  { name: "Thioester", smarts: "[#6][CX3](=O)[SX2][#6]" },
  { name: "Carbonate", smarts: "[OX2][CX3](=O)[OX2]" },
  { name: "Anhydride", smarts: "[CX3](=O)[OX2][CX3](=O)" },
  { name: "Carboxylic acid / carboxylate", smarts: "[CX3](=O)[OX2H1,OX1-]" },
  { name: "Phosphate ester", smarts: "P(=O)([OX2,OX1-])O[#6]" },
  { name: "Acetal / ketal", smarts: "[CX4]([OX2][#6])[OX2][#6]" },
  { name: "Imine / Schiff base", smarts: "[CX3]=[NX2,NX3+]" },
  { name: "Isocyanate", smarts: "N=C=O" },
  { name: "Thiol", smarts: "[SX2H1,SX1-]" },
  { name: "Disulfide", smarts: "[SX2][SX2]" },
  { name: "Aromatic ring", smarts: "a1aaaaa1" },
];
