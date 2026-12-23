// @vitest-environment node
import { describe, expect, it } from "vitest";
import { emptyDoc, addAtom, addBond, Index } from "../src/model/doc";
import { insertText, smilesOf, checkStructure, chemProblems, sdfOf, identify, cleanUp, expandAbbreviation } from "../src/chem/rdkit";

describe("rdkit", () => {
  it("reads SMILES and writes canonical SMILES", async () => {
    const doc = emptyDoc();
    await insertText(doc, "OC(=O)c1ccccc1");
    expect(doc.atoms.length).toBe(9);
    expect(await smilesOf(doc)).toBe("O=C(O)c1ccccc1");
  });
  it("expands abbreviations on export", async () => {
    const doc = emptyDoc();
    const c = addAtom(doc, 0, 0, "C");
    const g = addAtom(doc, 1, 0, "C", { label: "CO2Me" });
    addBond(doc, c.id, g.id);
    expect(await smilesOf(doc)).toBe("COC(C)=O");
    await expandAbbreviation(doc, g.id);
    expect(doc.atoms.length).toBe(5);
  });
  it("reports valence errors", async () => {
    const doc = emptyDoc();
    const c = addAtom(doc, 0, 0, "C");
    for (let i = 0; i < 5; i++) addBond(doc, c.id, addAtom(doc, Math.cos(i), Math.sin(i), "C").id);
    const issues = await checkStructure(doc);
    expect(issues.length).toBeGreaterThan(0);
    expect(issues[0].message).toMatch(/valence/i);
  });
  it("flags aromatic rings that can't be kekulised", async () => {
    const doc = emptyDoc();
    const ids = [0, 1, 2, 3, 4].map((i) => addAtom(doc, Math.cos((i * 2 * Math.PI) / 5), Math.sin((i * 2 * Math.PI) / 5), "C").id);
    ids.forEach((id, i) => addBond(doc, id, ids[(i + 1) % 5], 1.5));
    const found = await chemProblems(doc);
    expect(found.size).toBe(5);
    expect([...found.values()][0]).toMatch(/alternating/);
    // the cyclopentadienyl anion is fine
    doc.atoms[0].charge = -1;
    expect((await chemProblems(doc)).size).toBe(0);
    // pyrrole drawn with an NH, and benzene, pass too
    doc.atoms[0].charge = undefined;
    doc.atoms[0].el = "N";
    doc.atoms[0].hCount = 1;
    expect((await chemProblems(doc)).size).toBe(0);
    const bz = emptyDoc();
    const b6 = [0, 1, 2, 3, 4, 5].map((i) => addAtom(bz, Math.cos(i), Math.sin(i), "C").id);
    b6.forEach((id, i) => addBond(bz, id, b6[(i + 1) % 6], 1.5));
    expect((await chemProblems(bz)).size).toBe(0);
  });
  it("writes SDF and identifies molecules", async () => {
    const doc = emptyDoc();
    await insertText(doc, "CCO\nc1ccncc1");
    const sdf = await sdfOf(doc);
    expect(sdf.match(/\$\$\$\$/g)?.length).toBe(2);
    const id = await identify(doc, new Set(new Index(doc).fragments()[0]));
    expect(id.smiles).toBe("CCO");
    expect(id.inchikey).toBe("LFQSCWFLJHTTHZ-UHFFFAOYSA-N");
  });
  it("cleans up coordinates keeping bond length 1", async () => {
    const doc = emptyDoc();
    const ids = [addAtom(doc, 0, 0), addAtom(doc, 3, 0.2), addAtom(doc, 3.5, 3)].map((a) => a.id);
    addBond(doc, ids[0], ids[1]);
    addBond(doc, ids[1], ids[2]);
    await cleanUp(doc, new Set(ids));
    const [a, b] = doc.atoms;
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeCloseTo(1, 1);
  });
});

describe("clean up", () => {
  it("keeps orientation and stereochemistry", async () => {
    const doc = emptyDoc();
    await insertText(doc, "C[C@H](N)C(=O)O");
    const before = await smilesOf(doc);
    // turn the molecule by 70° and push one atom out of place
    const c = Math.cos(1.2), s = Math.sin(1.2);
    for (const a of doc.atoms) [a.x, a.y] = [a.x * c - a.y * s, a.x * s + a.y * c];
    const ref = doc.atoms.map((a) => ({ x: a.x, y: a.y }));
    doc.atoms[0].x += 0.4;
    await cleanUp(doc, new Set(doc.atoms.map((a) => a.id)));
    expect(await smilesOf(doc)).toBe(before);
    const rms = Math.sqrt(doc.atoms.reduce((e, a, i) => e + (a.x - ref[i].x) ** 2 + (a.y - ref[i].y) ** 2, 0) / doc.atoms.length);
    expect(rms).toBeLessThan(0.35);
  });
});
