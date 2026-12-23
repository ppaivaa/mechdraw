import { describe, expect, it } from "vitest";
import { emptyDoc, addAtom, addBond, Index } from "../src/model/doc";
import { defaultBend, cycleArcs } from "../src/render/curves";
import { writeCDXML } from "../src/io/cdxml-write";
import { readCDXML } from "../src/io/cdxml";
import { encodeTIFF, lzw } from "../src/io/tiff";
import { withPdfFont } from "../src/io/pdf";
import { toSVG } from "../src/render/svg";

function sample() {
  const doc = emptyDoc();
  const o = addAtom(doc, 0, 0, "O", { charge: -1, color: "#C00000" });
  const c = addAtom(doc, 3, 0, "C");
  const o2 = addAtom(doc, 3.87, -0.5, "O");
  const me = addAtom(doc, 3.87, 0.5, "*", { label: "CO2Me" });
  const b = addBond(doc, c.id, o2.id, 2);
  addBond(doc, c.id, me.id, 1, "wedge");
  doc.curves.push({ id: 90, from: { kind: "atom", id: o.id }, to: { kind: "atom", id: c.id }, ...defaultBend(o, c), head: "full", color: "#0070C0" });
  doc.curves.push({ id: 91, from: { kind: "bond", id: b.id }, to: { kind: "atom", id: o2.id }, ...defaultBend({ x: 3.4, y: -0.25 }, o2), head: "half" });
  doc.arrows.push({ id: 92, x1: 6, y1: 0, x2: 9, y2: 0, kind: "equilibrium" });
  doc.arrows.push({ id: 93, x1: 6, y1: 2, x2: 9, y2: 2, kind: "reaction", dash: true });
  doc.texts.push({ id: 94, x: 7.5, y: -1, text: "K_{2}CO_{3} + **heat**", align: "center" });
  doc.texts.push({ id: 95, x: 7.5, y: 3, text: "TURN-OVER", align: "center", box: "pill", fill: "#D9D9D9" });
  doc.arcs.push(...cycleArcs(20, 20, 6, 3, 20).map((a, i) => ({ ...a, id: 200 + i })));
  doc.nextId = 300;
  return doc;
}

describe("CDXML writer", () => {
  const doc = sample();
  const xml = writeCDXML(doc);
  it("is well-formed XML with ChemDraw's structure", () => {
    const dom = new DOMParser().parseFromString(xml, "application/xml");
    expect(dom.getElementsByTagName("parsererror").length).toBe(0);
    expect(dom.documentElement.getAttribute("BondLength")).toBe("14.4");
    expect(dom.getElementsByTagName("fragment").length).toBe(2);
    expect(xml).toContain('Charge="-1"');
    expect(xml).toContain('Display="WedgeBegin"');
    expect(xml).toMatch(/<s [^>]*face="32"[^>]*>2<\/s>/); // K₂ subscript
  });
  it("reads back atoms, bonds, labels and colours", () => {
    const d = readCDXML(xml, doc.style);
    expect(d.atoms.length).toBe(4);
    expect(d.bonds.map((b) => b.order).sort()).toEqual([1, 2]);
    expect(d.bonds.some((b) => b.style === "wedge")).toBe(true);
    expect(d.atoms.find((a) => a.el === "O" && a.charge === -1)?.color).toBe("#C00000");
    expect(d.atoms.some((a) => a.label === "CO2Me")).toBe(true);
    const o = d.atoms.find((a) => a.charge === -1)!;
    expect(o.x).toBeCloseTo(0, 2);
  });
  it("reads back curved arrows tied to the same atoms and bonds", () => {
    const d = readCDXML(xml, doc.style);
    expect(d.curves.length).toBe(2);
    const idx = new Index(d);
    const [k1, k2] = d.curves;
    expect(k1.head).toBe("full");
    expect(k1.color).toBe("#0070C0");
    expect(k1.from.kind).toBe("atom");
    expect(k1.to.kind).toBe("atom");
    expect(idx.atom.get((k1.to as { id: number }).id)!.el).toBe("C");
    expect(k1.cx).toBeCloseTo(doc.curves[0].cx, 2);
    expect(k1.cy).toBeCloseTo(doc.curves[0].cy, 2);
    expect(k2.head).toBe("half");
    expect(k2.from.kind).toBe("bond");
  });
  it("reads back arrows, captions with their pill, and cycle arcs", () => {
    const d = readCDXML(xml, doc.style);
    expect(d.arrows.map((a) => a.kind)).toEqual(["equilibrium", "reaction"]);
    expect(d.arrows[1].dash).toBe(true);
    const pill = d.texts.find((t) => t.text === "TURN-OVER")!;
    expect(pill.box).toBe("pill");
    expect(d.texts.find((t) => t.text.startsWith("K"))!.text).toBe("K_{2}CO_3 + **heat**");
    expect(d.arcs.length).toBe(3);
    for (let i = 0; i < 3; i++) {
      expect(d.arcs[i].r).toBeCloseTo(doc.arcs[i].r, 2);
      expect(Math.cos(d.arcs[i].a0)).toBeCloseTo(Math.cos(doc.arcs[i].a0), 2);
      expect(Math.sin(d.arcs[i].a1)).toBeCloseTo(Math.sin(doc.arcs[i].a1), 2);
    }
  });
});

describe("TIFF writer", () => {
  it("writes a little-endian TIFF with LZW and the resolution", () => {
    const px = new Uint8Array(4 * 4 * 4).fill(255);
    const t = encodeTIFF(px, 4, 4, 600, false);
    const dv = new DataView(t.buffer);
    expect(String.fromCharCode(t[0], t[1])).toBe("II");
    expect(dv.getUint16(2, true)).toBe(42);
    const ifd = dv.getUint32(4, true), n = dv.getUint16(ifd, true);
    const tags = new Map<number, number>();
    for (let i = 0; i < n; i++) tags.set(dv.getUint16(ifd + 2 + i * 12, true), dv.getUint32(ifd + 2 + i * 12 + 8, true));
    expect(tags.get(259)! & 0xffff).toBe(5);
    expect(dv.getUint32(tags.get(282)!, true)).toBe(600);
  });
  it("compresses runs well", () => {
    expect(lzw(new Uint8Array(30000).fill(255)).length).toBeLessThan(1500);
  });
});

describe("PDF export", () => {
  it("sets all text in the embedded font", () => {
    const svg = withPdfFont(toSVG(sample()));
    expect(svg).not.toMatch(/font-family="(?!LiberationSans)/);
    expect(svg).toContain('font-family="LiberationSans"');
  });
});

describe("CDXML ring shading", () => {
  it("writes ring fills and reads them back", () => {
    const doc = emptyDoc();
    const ids: number[] = [];
    for (let i = 0; i < 6; i++) ids.push(addAtom(doc, Math.cos((i * Math.PI) / 3), Math.sin((i * Math.PI) / 3)).id);
    for (let i = 0; i < 6; i++) addBond(doc, ids[i], ids[(i + 1) % 6], 1);
    doc.fills = [{ id: 70, atoms: ids, color: "#7FB2E5" }];
    doc.highlights = [{ id: 71, atoms: [ids[0]], bonds: [], color: "#FFD000" }];
    const d = readCDXML(writeCDXML(doc), doc.style);
    expect(d.fills?.length).toBe(1);
    expect(d.fills![0].atoms.length).toBe(6);
    expect(d.texts.length).toBe(0);
  });
});
