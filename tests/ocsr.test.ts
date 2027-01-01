import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { unzlibSync } from "fflate";
import { recognise } from "../src/ocsr/recognise";
import { emptyDoc } from "../src/model/doc";
import { insertText, smilesOf } from "../src/chem/rdkit";

/** Pixels of an 8-bit RGB(A) PNG: there is no canvas in the tests. */
function pixels(path: string): { px: Uint8Array; w: number; h: number } {
  const b = readFileSync(path), w = b.readUInt32BE(16), h = b.readUInt32BE(20), n = b[25] === 6 ? 4 : 3, parts: Buffer[] = [];
  for (let i = 8; i < b.length;) { const len = b.readUInt32BE(i); if (b.toString("latin1", i + 4, i + 8) === "IDAT") parts.push(b.subarray(i + 8, i + 8 + len)); i += len + 12; }
  const raw = unzlibSync(Buffer.concat(parts)), row = w * n, line = new Uint8Array(row * (h + 1)), px = new Uint8Array(w * h * 4).fill(255);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (row + 1)];
    for (let x = 0; x < row; x++) {
      const at = (y + 1) * row + x, a = x >= n ? line[at - n] : 0, up = line[at - row], c = x >= n ? line[at - row - n] : 0, p = a + up - c;
      const near = Math.abs(p - a) <= Math.abs(p - up) && Math.abs(p - a) <= Math.abs(p - c) ? a : Math.abs(p - up) <= Math.abs(p - c) ? up : c;
      line[at] = raw[y * (row + 1) + 1 + x] + [0, a, up, (a + up) >> 1, near][f];
      px[(y * w + ((x / n) | 0)) * 4 + (x % n)] = line[at];
    }
  }
  return { px, w, h };
}
const canon = async (s: string) => { const d = emptyDoc(); await insertText(d, s); return smilesOf(d); };
const file = (n: string) => `tests/fixtures/ocsr/${n}.png`;

describe("structure from a picture", () => {
  it.each([
    ["phenylalanine", "N[C@@H](Cc1ccccc1)C(=O)O"],
    ["caffeine", "Cn1cnc2c1c(=O)n(C)c(=O)n2C"],
    ["nitrobenzene", "O=[N+]([O-])c1ccccc1"],
    ["nicotine", "CN1CCC[C@H]1c1cccnc1"],
    ["butyne", "CC#CC"],
    ["chlorpromazine", "CN(C)CCCN1c2ccccc2Sc2ccc(Cl)cc12"],
  ])("reads %s", async (name, smiles) => {
    const { px, w, h } = pixels(file(name));
    expect(await smilesOf(recognise(px, w, h).doc)).toBe(await canon(smiles));
  });

  it("reads white on black too", async () => {
    const { px, w, h } = pixels(file("caffeine"));
    for (let i = 0; i < px.length; i++) if (i % 4 !== 3) px[i] = 255 - px[i];
    expect(await smilesOf(recognise(px, w, h).doc)).toBe(await canon("Cn1cnc2c1c(=O)n(C)c(=O)n2C"));
  });

  it("says so when there is nothing to read", () => {
    const r = recognise(new Uint8Array(200 * 100 * 4).fill(255), 200, 100);
    expect(r.doc.atoms).toHaveLength(0);
    expect(r.doubts[0].text).toMatch(/No structure/);
  });

  it("does not choke on noise", () => {
    let s = 1;
    const px = Uint8Array.from({ length: 300 * 200 * 4 }, () => (s = (s * 16807) % 2147483647) % 256);
    const t = Date.now();
    recognise(px, 300, 200);
    expect(Date.now() - t).toBeLessThan(5000);
  });
});
