import { isElement } from "../model/elements";

/** Diatomic and other one-element formulas that are written with a subscript (C18 or P450 are names, not formulas). */
const ONE = new Set(["H2", "N2", "O2", "O3", "F2", "Cl2", "Br2", "I2", "P4", "S8", "D2"]);

/** Is this word a chemical formula with numbers in it, such as K2CO3, (NH4)2SO4 or Pd(PPh3)4? */
function isFormula(w: string): boolean {
  if (ONE.has(w)) return true;
  if (!/\d/.test(w) || !/^[A-Z([]/.test(w)) return false;
  const parts = w.match(/[A-Z][a-z]?|\d+|[()[\]·]/g);
  if (!parts || parts.join("") !== w) return false;
  const groups = new Set(["Me", "Et", "Pr", "Bu", "Ph", "Ac", "Bn", "Ts", "Tf", "Ms", "Cy"]);
  const els = parts.filter((p) => /^[A-Z]/.test(p));
  return els.length > 1 && els.every((p) => isElement(p) || groups.has(p) || p === "D" || p === "R");
}

/** Lower the numbers in chemical formulas ("K2CO3, DMF, 80 °C"), leaving other words and markup alone. */
export function formulaMarkup(text: string): string {
  return text.replace(/[A-Za-z0-9()[\]·_^{}*]+/g, (w) => (/[_^{}*]/.test(w) || !isFormula(w) ? w : w.replace(/(?<=[A-Za-z)\]])(\d+)/g, "_{$1}")));
}
