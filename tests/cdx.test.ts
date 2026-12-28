import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { cdxToCdxml, isCDX } from "../src/io/cdx";
import { readCDXML } from "../src/io/cdxml";
import { smilesOf } from "../src/chem/rdkit";

const load = (name: string) => new Uint8Array(readFileSync(`${__dirname}/fixtures/cdx/${name}`));

describe("ChemDraw .cdx", () => {
  // the files are made by fixtures/cdx/make.mjs
  it("recognises the binary header", () => {
    expect(isCDX(load("isopropanol.cdx"))).toBe(true);
    expect(isCDX(new TextEncoder().encode("<CDXML>"))).toBe(false);
  });
  it("reads a file as ChemDraw writes it, with a document object", async () => {
    const doc = readCDXML(cdxToCdxml(load("isopropanol.cdx")));
    expect(await smilesOf(doc)).toBe("CC(C)O");
  });
  it("scales the drawing by the bond length of the file", () => {
    for (const name of ["isopropanol.cdx", "ions-amide.cdx", "esterification.cdx"]) {
      const doc = readCDXML(cdxToCdxml(load(name)));
      for (const b of doc.bonds) {
        const [p, q] = [b.a, b.b].map((id) => doc.atoms.find((a) => a.id === id)!);
        expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeCloseTo(1, 2);
      }
    }
  });
  it("reads charges, rings and several molecules", async () => {
    const doc = readCDXML(cdxToCdxml(load("ions-amide.cdx")));
    const smi = (await smilesOf(doc)).split(".").sort();
    expect(smi).toEqual(["CCC(=O)[O-]", "CCCC(=O)Nc1ccccc1", "[CH3]", "[NH4+]"].sort());
  });
  it("reads a reaction with its arrow", async () => {
    const doc = readCDXML(cdxToCdxml(load("esterification.cdx")));
    expect(doc.arrows.length).toBeGreaterThanOrEqual(1);
    const smi = (await smilesOf(doc)).split(".").sort();
    expect(smi).toEqual(["CCC(=O)Cl", "CO", "CCC(=O)OC"].sort());
  });
});
