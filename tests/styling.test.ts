// @vitest-environment node
import { describe, expect, it } from "vitest";
import { emptyDoc, addAtom, addBond, Index } from "../src/model/doc";
import { renderDoc } from "../src/render/svg";
import { matchPattern, insertText } from "../src/chem/rdkit";
import { PATTERNS } from "../src/chem/patterns";

function benzene() {
  const doc = emptyDoc();
  const ids: number[] = [];
  for (let i = 0; i < 6; i++) ids.push(addAtom(doc, Math.cos((i * Math.PI) / 3), Math.sin((i * Math.PI) / 3)).id);
  for (let i = 0; i < 6; i++) addBond(doc, ids[i], ids[(i + 1) % 6], i % 2 ? 1 : 2);
  return { doc, ids };
}

describe("ring shading and highlights", () => {
  it("draws a flat or gradient fill behind the ring", () => {
    const { doc, ids } = benzene();
    doc.fills = [{ id: 50, atoms: ids, color: "#7FB2E5" }];
    const flat = renderDoc(doc).body;
    expect(flat).toMatch(/<g class="fills"><path d="M[^"]+Z" fill="#7FB2E5" fill-opacity="0.3"\/>/);
    doc.fills[0].gradient = true;
    const grad = renderDoc(doc).body;
    expect(grad).toContain("<radialGradient id=\"rf50\"");
    expect(grad).toContain('fill="url(#rf50)"');
    // fills sit behind bonds
    expect(grad.indexOf("fills")).toBeLessThan(grad.indexOf('class="bonds"'));
  });
  it("draws a halo behind highlighted atoms and bonds", () => {
    const { doc, ids } = benzene();
    doc.highlights = [{ id: 51, atoms: ids.slice(0, 2), bonds: [doc.bonds[0].id], color: "#FFD000" }];
    const body = renderDoc(doc).body;
    expect(body).toMatch(/<g class="highlights"><g opacity="0.45"><path d="M[^"]+" stroke="#FFD000"/);
    expect((body.match(/<circle [^>]*fill="#FFD000"/g) ?? []).length).toBe(2);
  });
  it("finds the smallest ring for shading", () => {
    const { doc, ids } = benzene();
    const r = new Index(doc).smallestRing(doc.bonds[0])!;
    expect(new Set(r)).toEqual(new Set(ids));
  });
});

describe("pattern highlighting", () => {
  it("finds esters and amides, and one ester inside a CO2Me label", async () => {
    const doc = emptyDoc();
    await insertText(doc, "CC(=O)OCC(=O)NC");
    const esters = await matchPattern(doc, PATTERNS.find((p) => p.name === "Ester")!.smarts);
    expect(esters.length).toBe(1);
    expect(esters[0].atoms.length).toBe(5);
    expect(esters[0].bonds.length).toBe(4);
    const amides = await matchPattern(doc, PATTERNS.find((p) => p.name === "Amide")!.smarts);
    expect(amides.length).toBe(1);
    const d2 = emptyDoc();
    const c = addAtom(d2, 0, 0, "C");
    const lab = addAtom(d2, 1, 0, "*", { label: "CO2Me" });
    addBond(d2, c.id, lab.id);
    const hits = await matchPattern(d2, PATTERNS[0].smarts);
    expect(hits.length).toBe(1);
    expect(new Set(hits[0].atoms)).toEqual(new Set([c.id, lab.id]));
  });
  it("every built-in pattern is valid SMARTS", async () => {
    const doc = emptyDoc();
    await insertText(doc, "CCO");
    for (const p of PATTERNS) await expect(matchPattern(doc, p.smarts)).resolves.toBeDefined();
  });
});
