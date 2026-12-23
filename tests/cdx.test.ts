import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { cdxToCdxml, isCDX } from "../src/io/cdx";
import { readCDXML } from "../src/io/cdxml";
import { smilesOf } from "../src/chem/rdkit";

const load = (name: string) => new Uint8Array(readFileSync(`${__dirname}/fixtures/cdx/${name}`));

describe("ChemDraw .cdx", () => {
  it("recognises the binary header", () => {
    expect(isCDX(load("ethanol.cdx"))).toBe(true);
    expect(isCDX(new TextEncoder().encode("<CDXML>"))).toBe(false);
  });
  it("reads ethanol (Open Babel test file)", async () => {
    const doc = readCDXML(cdxToCdxml(load("ethanol.cdx")));
    expect(await smilesOf(doc)).toBe("CCO");
  });
  it("reads charges, rings and several molecules", async () => {
    const doc = readCDXML(cdxToCdxml(load("ions-anilide.cdx")));
    const smi = (await smilesOf(doc)).split(".").sort();
    expect(smi).toEqual(["CC(=O)[O-]", "CCCCCC(=O)Nc1ccccc1", "[CH2]C", "[NH4+]"].sort());
  });
  it("reads a reaction with its arrow", async () => {
    const doc = readCDXML(cdxToCdxml(load("ester-rxn.cdx")));
    expect(doc.arrows.length).toBeGreaterThanOrEqual(1);
    const smi = (await smilesOf(doc)).split(".").sort();
    expect(smi).toEqual(["CC(=O)Cl", "CCOC(C)=O", "CCO"].sort());
  });
});
