// Periodic table data: symbols, positions for the picker, allowed valences and display colours.

export const SYMBOLS = [
  "H", "He", "Li", "Be", "B", "C", "N", "O", "F", "Ne", "Na", "Mg", "Al", "Si", "P", "S", "Cl", "Ar",
  "K", "Ca", "Sc", "Ti", "V", "Cr", "Mn", "Fe", "Co", "Ni", "Cu", "Zn", "Ga", "Ge", "As", "Se", "Br", "Kr",
  "Rb", "Sr", "Y", "Zr", "Nb", "Mo", "Tc", "Ru", "Rh", "Pd", "Ag", "Cd", "In", "Sn", "Sb", "Te", "I", "Xe",
  "Cs", "Ba", "La", "Ce", "Pr", "Nd", "Pm", "Sm", "Eu", "Gd", "Tb", "Dy", "Ho", "Er", "Tm", "Yb", "Lu",
  "Hf", "Ta", "W", "Re", "Os", "Ir", "Pt", "Au", "Hg", "Tl", "Pb", "Bi", "Po", "At", "Rn",
  "Fr", "Ra", "Ac", "Th", "Pa", "U", "Np", "Pu", "Am", "Cm", "Bk", "Cf", "Es", "Fm", "Md", "No", "Lr",
  "Rf", "Db", "Sg", "Bh", "Hs", "Mt", "Ds", "Rg", "Cn", "Nh", "Fl", "Mc", "Lv", "Ts", "Og",
] as const;

const Z_OF = new Map<string, number>(SYMBOLS.map((s, i) => [s, i + 1]));

export function atomicNumber(sym: string): number {
  return Z_OF.get(sym) ?? 0;
}
export function symbolOf(z: number): string {
  return SYMBOLS[z - 1] ?? "*";
}
export function isElement(sym: string): boolean {
  return Z_OF.has(sym);
}

/** Row and column (1-based) in the standard 18-column table; lanthanides and actinides go to rows 9 and 10. */
export function tablePosition(z: number): { row: number; col: number } {
  if (z === 1) return { row: 1, col: 1 };
  if (z === 2) return { row: 1, col: 18 };
  const starts = [3, 11, 19, 37, 55, 87];
  let period = 2;
  for (let i = 0; i < starts.length; i++) if (z >= starts[i]) period = i + 2;
  const first = starts[period - 2];
  const k = z - first;
  if (period <= 3) return { row: period, col: k < 2 ? k + 1 : k + 11 };
  if (period <= 5) return { row: period, col: k + 1 };
  // periods 6 and 7 carry the f-block
  if (k < 2) return { row: period, col: k + 1 };
  if (k < 17) return { row: period + 3, col: k + 2 }; // La..Lu / Ac..Lr
  return { row: period, col: k - 14 + 1 };
}

/**
 * Allowed valences of the neutral atom, smallest first, following RDKit's defaults.
 * An empty list means "any" (metals and others we do not check).
 */
const VALENCES: Record<string, number[]> = {
  H: [1], He: [0], Li: [1], Be: [2], B: [3], C: [4], N: [3], O: [2], F: [1], Ne: [0],
  Na: [1], Mg: [2], Al: [3, 6], Si: [4], P: [3, 5], S: [2, 4, 6], Cl: [1], Ar: [0],
  K: [1], Ca: [2], Ga: [3], Ge: [4], As: [3, 5], Se: [2, 4, 6], Br: [1], Kr: [0, 2],
  Rb: [1], Sr: [2], In: [3], Sn: [2, 4], Sb: [3, 5, 7], Te: [2, 4, 6], I: [1, 3, 5, 7], Xe: [0, 2, 4, 6],
  Cs: [1], Ba: [2], Tl: [1, 3], Pb: [2, 4], Bi: [3, 5, 7], Po: [2, 4, 6], At: [1, 3, 5, 7], Rn: [0],
};

/** Elements that get implicit hydrogens when drawn without an explicit H count. */
export const ORGANIC_SUBSET = new Set(["B", "C", "N", "O", "P", "S", "F", "Cl", "Br", "I"]);

/** Group number (1-18) of a main-group element, used for charge rules. */
export function group(z: number): number {
  return tablePosition(z).col;
}

/** Allowed valences for an element carrying a formal charge, or null when not checked. */
export function allowedValences(sym: string, charge: number): number[] | null {
  const z = atomicNumber(sym);
  if (!z) return null;
  if (charge === 0) return VALENCES[sym] ?? null;
  const g = group(z);
  if (!VALENCES[sym]) return null;
  if (g >= 15) {
    // N+ behaves like C, O+ like N, O- like F, N- like O: isoelectronic element
    const iso = symbolOf(z - charge);
    // trihalides such as I3− and Br3−
    if (sym === "Cl" && charge === -1) return [0, 2];
    const v = VALENCES[iso];
    if (v && group(z - charge) <= 18 && Math.abs(charge) <= 2) return v;
    return VALENCES[sym].map((x) => x + charge).filter((x) => x >= 0);
  }
  if (g === 14 || g === 13) {
    // C+ and C- are both trivalent; B- is tetravalent (borate)
    if (g === 13 && charge === -1) return [4];
    // silicates: five bonds with one − charge (an intermediate), six with two
    if (sym !== "C" && charge < 0 && charge >= -2) return charge === -1 ? [3, 5] : [6];
    return VALENCES[sym].map((x) => x - Math.abs(charge)).filter((x) => x >= 0);
  }
  // groups 1 and 2 cations: Na+ 0, Mg2+ 0
  return VALENCES[sym].map((x) => x - Math.abs(charge)).filter((x) => x >= 0);
}

/** Heteroatom colours used by "colour heteroatoms" (journal style: O red, N blue, S amber...). */
const COLOURS: Record<string, string> = {
  H: "#555555", C: "#000000", N: "#2340B5", O: "#E0201B", F: "#2E9E3A", Cl: "#2E9E3A", Br: "#A0301F",
  I: "#7A1FA0", S: "#C79A00", P: "#E07B00", B: "#D4705A", Si: "#8A7350", Se: "#C07A00",
  Fe: "#C25A12", Zn: "#6A6AAA", Cu: "#B86A2A", Mg: "#2D8A2D", Ca: "#2D8A2D", Na: "#6A3AC0", K: "#6A3AC0",
  Mn: "#8A4AAA", Co: "#3050C0", Ni: "#3A9A4A", Mo: "#4A9A9A", Pd: "#2A6A8A", Pt: "#5A5A7A", Ru: "#2A7A8A",
};
export function elementColour(sym: string): string {
  return COLOURS[sym] ?? "#4A4A4A";
}

export const ELEMENT_NAMES: Record<string, string> = {
  H: "Hydrogen", C: "Carbon", N: "Nitrogen", O: "Oxygen", F: "Fluorine", P: "Phosphorus", S: "Sulfur",
  Cl: "Chlorine", Br: "Bromine", I: "Iodine", B: "Boron", Si: "Silicon", Se: "Selenium", Na: "Sodium",
  K: "Potassium", Li: "Lithium", Mg: "Magnesium", Ca: "Calcium", Fe: "Iron", Zn: "Zinc", Cu: "Copper",
  Mn: "Manganese", Co: "Cobalt", Ni: "Nickel", Mo: "Molybdenum", Pd: "Palladium", Pt: "Platinum",
  Ru: "Ruthenium", Rh: "Rhodium", Ir: "Iridium", Au: "Gold", Ag: "Silver", Hg: "Mercury", Sn: "Tin",
  Al: "Aluminium", Ti: "Titanium", V: "Vanadium", Cr: "Chromium", W: "Tungsten", Cd: "Cadmium",
};
