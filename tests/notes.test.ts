import { expect, it } from "vitest";
import { checkStructure, insertText } from "../src/chem/rdkit";
import { stereoLabels } from "../src/chem/stereo";
import { Index, addAtom, addBond, emptyDoc } from "../src/model/doc";
import { drawingNotes, idleWedges } from "../src/model/notes";
import type { Atom, Bond } from "../src/model/types";
import { validate } from "../src/model/valence";

type A = [number, number, string, Partial<Atom>?];
type B = [number, number, Bond["order"], Bond["style"]?];
const notes = async (atoms: A[], bonds: B[]) => {
  const d = emptyDoc(), ids = atoms.map(([x, y, e, o]) => addAtom(d, x, y, e, o).id);
  bonds.forEach(([a, b, o, s]) => addBond(d, ids[a], ids[b], o, s ?? "plain"));
  const idx = new Index(d), st = await stereoLabels(d);
  return [...drawingNotes(idx), ...idleWedges(idx, new Set(st.atoms.map(([id]) => id)))].map((n) => n.message).join(" | ");
};
const X: A[] = [[0, 0, "C"], [0, -1, "F"], [1, 0, "Cl"], [0, 1, "Br"], [-1, 0, "I"]];
const star = (...s: Bond["style"][]): B[] => s.map((k, i) => [0, i + 1, 1, k]);
// plain bonds at 210 and 330 degrees, third bond straight up
const Y: A[] = [[0, 0, "C"], [-0.87, 0.5, "F"], [0.87, 0.5, "Cl"], [0, -1, "Br"]];

it("reports wedges that contradict each other", async () => {
  expect(await notes(X, star("wedge", "wedge", "wedge", "plain"))).toMatch(/too many/);
  expect(await notes(X, star("wedge", "plain", "hash", "plain"))).toMatch(/opposite sides/);
  expect(await notes(X, star("wedge", "hash", "wedge", "hash"))).toMatch(/square planar/);
  expect(await notes([X[0], X[2], X[4], X[1]], star("plain", "plain", "wedge"))).toMatch(/T-shaped/);
  expect(await notes([Y[0], Y[1], Y[2], [0, 1, "Br"]], star("plain", "plain", "wedge"))).toMatch(/narrow side/);
  expect(await notes(X, star("wedge", "hash", "plain", "plain"))).toBe("");
  expect(await notes(Y, star("plain", "plain", "wedge"))).toBe("");
});
it("reports a wedge where there is no stereocentre", async () => {
  expect(await notes([Y[0], [-0.87, 0.5, "C"], [0.87, 0.5, "C"], Y[3]], star("plain", "plain", "wedge"))).toMatch(/isn't a stereocentre/);
  expect(await notes([Y[0], [-0.87, 0.5, "O"], [0.87, 0.5, "C"], Y[3]], [[0, 1, 2], [0, 2, 1], [0, 3, 1, "wedge"]])).toMatch(/flat carbon/);
});
it("reports angles that suggest another atom", async () => {
  const L: A[] = [[0, 0, "C"], [1, 0, "C"], [2, 0, "C"]], V: A[] = [[0, 0, "C"], [1, 0, "C"], [1.5, 0.87, "C"]];
  expect(await notes(L, [[0, 1, 1], [1, 2, 1]])).toMatch(/straight line/);
  expect(await notes(L, [[0, 1, 2], [1, 2, 1]])).toMatch(/straight line/);
  expect(await notes(V, [[0, 1, 3], [1, 2, 1]])).toMatch(/linear/);
  expect(await notes(L, [[0, 1, 3], [1, 2, 1]])).toBe("");
  expect(await notes(V, [[0, 1, 1], [1, 2, 1]])).toBe("");
});
it("reports atoms and molecules drawn over each other, covalent salts and unknown groups", async () => {
  expect(await notes([[0, 0, "C"], [1, 0, "C"], [0.5, 0.02, "O"]], [[0, 1, 1]])).toMatch(/sits on a bond/);
  expect(await notes([[0, 0, "C"], [1, 1, "C"], [0, 1, "C"], [1, 0, "C"]], [[0, 1, 1], [2, 3, 1]])).toMatch(/across each other/);
  expect(await notes([[0, 0, "C"], [1, 0, "O"], [1.5, 0.87, "Na"]], [[0, 1, 1], [1, 2, 1]])).toMatch(/ionic/);
  expect(await notes([[0, 0, "C"], [1, 0, "*", { label: "COOCH3", noCheck: true }]], [[0, 1, 1]])).toMatch(/counts as text/);
  expect(await notes([[0, 0, "C"], [1, 0, "*", { label: "Ser195", noCheck: true }]], [[0, 1, 1]])).toBe("");
});
it("flags an isotope that doesn't exist", () => {
  const p = (el: string, isotope: number) => { const d = emptyDoc(); addAtom(d, 0, 0, el, { isotope }); return validate(new Index(d)).size; };
  for (const [e, m] of [["C", 99], ["C", 31], ["H", 13], ["N", 51], ["I", 13]] as const) expect([e, m, p(e, m)]).toEqual([e, m, 1]);
  for (const [e, m] of [["C", 11], ["C", 13], ["C", 14], ["H", 2], ["H", 3], ["N", 15], ["O", 18], ["F", 18], ["P", 32], ["S", 35], ["I", 125], ["I", 131], ["Tc", 99], ["Cu", 64], ["U", 238], ["Ga", 68], ["Br", 81], ["Se", 77]] as const) expect([e, m, p(e, m)]).toEqual([e, m, 0]);
});
it("has nothing to say about ordinary drawings", async () => {
  for (const s of ["C[C@H](N)C(=O)O", "CC#CC", "C=C=C", "CN=C=NC", "OC[C@H]1O[C@@H](O)[C@H](O)[C@@H](O)[C@@H]1O", "C1CC2CCC1C2", "CC(C)(C)OC(=O)N[C@@H](Cc1ccccc1)C(=O)O", "C[C@]12CC[C@H]3[C@@H](CCc4cc(O)ccc43)[C@@H]1CC[C@@H]2O",
    "CN1CCC23C4C1CC5=C2C(=C(C=C5)O)OC3C(C=C4)O", "CC1(C)S[C@@H]2[C@H](NC(=O)Cc3ccccc3)C(=O)N2[C@H]1C(=O)O", "C[S@](=O)c1ccccc1", "[Na+].CC(=O)[O-]", "C/C=C/C", "N#Cc1ccccc1"]) {
    const d = emptyDoc(); await insertText(d, s);
    const idx = new Index(d), st = await stereoLabels(d);
    expect([s, ...drawingNotes(idx), ...idleWedges(idx, new Set(st.atoms.map(([id]) => id))), ...(await checkStructure(d))]).toEqual([s]);
  }
});
