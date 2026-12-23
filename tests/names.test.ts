// @vitest-environment node
import { describe, expect, it } from "vitest";
import { DICTIONARY, lookupName, normName, suggest, validCAS } from "../src/names/dictionary";
import { rdkit } from "../src/chem/rdkit";

describe("name dictionary", () => {
  it("has valid CAS numbers", () => {
    const bad = DICTIONARY.filter((e) => !validCAS(e.cas)).map((e) => `${e.name} ${e.cas}`);
    expect(bad).toEqual([]);
    expect(new Set(DICTIONARY.map((e) => e.cas)).size).toBe(DICTIONARY.length);
  });
  it("has no name or synonym used by two compounds", () => {
    const seen = new Map<string, string>();
    const clashes: string[] = [];
    for (const e of DICTIONARY)
      for (const k of new Set([e.name, ...e.synonyms].map(normName))) {
        if (seen.has(k) && seen.get(k) !== e.name) clashes.push(`${k}: ${seen.get(k)} / ${e.name}`);
        seen.set(k, e.name);
      }
    expect(clashes).toEqual([]);
  });
  it("has SMILES RDKit reads, with unique structures", async () => {
    const m = await rdkit();
    const keys = new Map<string, string>();
    const bad: string[] = [];
    for (const e of DICTIONARY) {
      const mol = m.get_mol(e.smiles);
      if (!mol || !mol.is_valid()) { bad.push(e.name); mol?.delete(); continue; }
      const k = m.get_inchikey_for_inchi(mol.get_inchi());
      mol.delete();
      if (keys.has(k)) bad.push(`${e.name} = ${keys.get(k)}`);
      keys.set(k, e.name);
    }
    expect(bad).toEqual([]);
  });
  it("looks up by name, synonym, abbreviation and CAS", () => {
    expect(lookupName("PLP")?.name).toBe("pyridoxal 5′-phosphate");
    expect(lookupName("pyridoxal 5'-phosphate")?.cas).toBe("54-47-7");
    expect(lookupName("p-Nitrophenyl acetate")?.cas).toBe("830-03-5");
    expect(lookupName("101-77-9")?.synonyms).toContain("MDA");
    expect(lookupName("L-Serine")?.smiles).toBe("N[C@@H](CO)C(=O)O");
    expect(lookupName("epsilon-caprolactone")?.name).toBe("ε-caprolactone");
    expect(lookupName("unobtainium")).toBeNull();
  });
  it("suggests while typing", () => {
    expect(suggest("pyrid").map((e) => e.name)).toContain("pyridoxamine");
    expect(suggest("caprolacto").map((e) => e.name)).toEqual(["ε-caprolactone"]);
  });
});

describe("naming drawn structures", () => {
  it("names every dictionary compound after it is drawn from its SMILES", async () => {
    const { insertText, identify } = await import("../src/chem/rdkit");
    const { emptyDoc } = await import("../src/model/doc");
    const { nameOffline } = await import("../src/names/resolve");
    const misses: string[] = [];
    for (const e of DICTIONARY) {
      const doc = emptyDoc();
      await insertText(doc, e.smiles);
      const info = await identify(doc);
      const n = await nameOffline(info.inchikey);
      if (n?.name !== e.name || n.match !== "dictionary") misses.push(`${e.name} -> ${n?.name ?? "none"} (${n?.match})`);
    }
    expect(misses).toEqual([]);
  }, 60000);
  it("resolves names offline without touching the network", async () => {
    const { resolveName } = await import("../src/names/resolve");
    expect((await resolveName("NADH", false))?.source).toBe("dictionary");
    expect(await resolveName("2-(4-isobutylphenyl)propanoic acid", false)).toBeNull();
  });
});
