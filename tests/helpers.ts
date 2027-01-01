import type { Doc } from "../src/model/types";
import { interpretLabel } from "../src/chem/labels";

/** Type a label on the nth atom, as the editor does. */
export function applyLabelTo(d: Doc, n: number, text: string): void {
  Object.assign(d.atoms[n], interpretLabel(text));
}
