import { describe, expect, it } from "vitest";
import { emptyDoc, Index } from "../src/model/doc";
import { insertText } from "../src/chem/rdkit";
import { groupName } from "../src/chem/groups";

async function mol(smiles: string) {
  const doc = emptyDoc();
  await insertText(doc, smiles);
  return doc;
}

describe("group names for a selected part", () => {
  it("names the phenyl ring of 1-phenyltridecan-4-one", async () => {
    const doc = await mol("O=C(CCCc1ccccc1)CCCCCCCCC");
    const idx = new Index(doc);
    const ring = doc.atoms.filter((a) => idx.neighbors(a.id).length >= 2 && doc.bonds.some((b) => (b.a === a.id || b.b === a.id) && b.order !== 1)).filter((a) => a.el === "C");
    // aromatic ring carbons: those in a 6-ring with alternating bonds; pick via a 6-cycle search is overkill, use all C with a double bond except the carbonyl C
    const carbonylC = doc.atoms.find((a) => a.el === "C" && idx.neighbors(a.id).some((n) => n.el === "O"))!;
    const ids = new Set(ring.filter((a) => a.id !== carbonylC.id).map((a) => a.id));
    expect(ids.size).toBe(6);
    expect(await groupName(doc, ids)).toBe("phenyl");
    const o = doc.atoms.find((a) => a.el === "O")!;
    expect(await groupName(doc, new Set([carbonylC.id, o.id]))).toBe("carbonyl (C=O)");
  });
  it("names an amide and an n-alkyl chain", async () => {
    const doc = await mol("CCCCCC(=O)Nc1ccccc1");
    const idx = new Index(doc);
    const n = doc.atoms.find((a) => a.el === "N")!;
    const c = idx.neighbors(n.id).find((x) => idx.neighbors(x.id).some((y) => y.el === "O"))!;
    const o = doc.atoms.find((a) => a.el === "O")!;
    expect(await groupName(doc, new Set([n.id, c.id, o.id]))).toBe("amide (–C(=O)NH–)");
    const chain = doc.atoms.filter((a) => a.el === "C" && !doc.bonds.some((b) => (b.a === a.id || b.b === a.id) && b.order !== 1) && !idx.neighbors(a.id).some((x) => x.el === "N"));
    const pentyl = new Set(chain.map((a) => a.id));
    expect(pentyl.size).toBe(5);
    expect(await groupName(doc, pentyl)).toBe("n-pentyl");
  });
});
