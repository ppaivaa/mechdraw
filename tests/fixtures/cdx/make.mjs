// Writes the .cdx files in this folder: node tests/fixtures/cdx/make.mjs
// They are built from scratch, record by record, from the published CDX format (see src/io/cdx.ts).
import { writeFileSync } from "node:fs";

const u8 = (v) => [v & 0xff];
const u16 = (v) => [v & 0xff, (v >> 8) & 0xff];
const u32 = (v) => [...u16(v), ...u16(v >> 16)];
const pt = (v) => u32(Math.round(v * 65536));
const chars = (s) => [...Buffer.from(s, "latin1")];

/** A property: tag, length, data. */
const prop = (tag, data) => [...u16(tag), ...u16(data.length), ...data];
/** An object: tag, id, properties and child objects, end mark. */
const obj = (tag, id, ...content) => [...u16(tag), ...u32(id), ...content.flat(), 0, 0];

// The header, and then the document object. Some programs leave zeros in place of its tag.
const HEADER = [...chars("VjCD0100"), 4, 3, 2, 1, ...Array(10).fill(0)];
const file = (documentTag, ...content) => Uint8Array.from([...HEADER, ...u16(documentTag), ...u32(0), ...content.flat(), 0, 0, 0, 0]);

const box = (x1, y1, x2, y2) => prop(0x0204, [y1, x1, y2, x2].flatMap(pt));
const at = ([x, y]) => prop(0x0200, [...pt(y), ...pt(x)]);
const FORMULA = 0x60, SUPERSCRIPT = 0x40;

/** A label: runs of [text, face], 10 pt in the first font. */
function text(p, ...runs) {
  let start = 0;
  const styles = runs.flatMap(([s, face]) => {
    const run = [...u16(start), ...u16(3), ...u16(face), ...u16(200), ...u16(0)];
    start += s.length;
    return run;
  });
  return obj(0x8006, 0, at(p), prop(0x0700, [...u16(runs.length), ...styles, ...chars(runs.map(([s]) => s).join(""))]));
}

/** An atom; anything but a plain carbon has its element, H count and label. */
function atom(id, p, o = {}) {
  return obj(0x8004, id,
    o.el ? prop(0x0402, u16(o.el)) : [],
    o.charge ? prop(0x0421, u8(o.charge)) : [],
    o.radical ? prop(0x0422, u8(o.radical)) : [],
    o.el ? prop(0x042b, u16(o.h ?? 0)) : [],
    at(p),
    o.label ? text(p, ...o.label) : []);
}

const DOUBLE = 0x0002, AROMATIC = 0x0080;
function bond(id, a, b, order) {
  return obj(0x8005, id,
    prop(0x0604, u32(a)), prop(0x0605, u32(b)),
    order ? prop(0x0600, u16(order)) : [],
    // aromatic bonds are drawn as a solid and a dashed line
    order === AROMATIC ? [prop(0x0601, u16(0)), prop(0x0602, u16(1))].flat() : []);
}

const fragment = (id, ...content) => obj(0x8003, id, ...content);
const page = (...content) => obj(0x8001, 1, prop(0x0810, u16(1)), prop(0x080f, u16(1)), ...content);

const font = (id, name) => [...u16(id), ...u16(1252), ...u16(name.length), ...chars(name)];
// not 14.4 pt, the length assumed when a file gives none
const L = 18;
const settings = [
  prop(0x0805, pt(L)), // bond length
  prop(0x0100, [...u16(0), ...u16(2), ...font(3, "Arial"), ...font(4, "Times New Roman")]),
  prop(0x0300, [...u16(4), ...[[1, 1, 1], [0, 0, 0], [1, 0, 0], [0, 0, 1]].flat().flatMap((v) => u16(v * 65535))]),
].flat();

const O = { el: 8, label: [["O", FORMULA]] };
const OH = { el: 8, h: 1, label: [["OH", FORMULA]] };
const NH = { el: 7, h: 1, label: [["NH", FORMULA]] };

const DX = L * Math.cos(Math.PI / 6), DY = L / 2;
/** Point i of a zigzag chain that starts at (x, y) going up. */
const zig = (x, y, i) => [x + i * DX, y - (i % 2) * DY];

// 2-propanol, in a document object with a creator name, as ChemDraw writes it
const isopropanol = file(0x8000,
  prop(0x0003, [0, 0, ...chars("mechdraw test file")]),
  settings,
  box(50, 50, 110, 90),
  page(fragment(10,
    atom(11, zig(60, 80, 0)),
    atom(12, zig(60, 80, 1)),
    atom(13, zig(60, 80, 2)),
    atom(14, [60 + DX, 80 - DY - L], OH),
    bond(15, 11, 12), bond(16, 12, 13), bond(17, 12, 14))));

// propanoate, ammonium, N-phenylbutanamide with an aromatic ring and a methyl radical, all in one
// fragment, with no document tag
const ring = (i) => [100 + L * Math.cos((i * Math.PI) / 3), 120 + L * Math.sin((i * Math.PI) / 3)];
const chain = (i) => zig(100 + 2 * L, 120, i);
const ionsAmide = file(0, settings, page(fragment(10,
  atom(11, zig(60, 60, 0)), atom(12, zig(60, 60, 1)), atom(13, zig(60, 60, 2)),
  atom(14, [60 + 2 * DX, 60 + L], O),
  atom(15, zig(60, 60, 3), { el: 8, charge: -1, label: [["O", FORMULA], ["-", SUPERSCRIPT]] }),
  bond(16, 11, 12), bond(17, 12, 13), bond(18, 13, 14, DOUBLE), bond(19, 13, 15),
  atom(20, [140, 60], { el: 7, h: 4, charge: 1, label: [["NH4", FORMULA], ["+", SUPERSCRIPT]] }),
  atom(21, [180, 60], { radical: 2 }),
  ...[0, 1, 2, 3, 4, 5].map((i) => atom(30 + i, ring(i))),
  ...[0, 1, 2, 3, 4, 5].map((i) => bond(40 + i, 30 + i, 30 + ((i + 1) % 6), AROMATIC)),
  atom(50, chain(0), NH), atom(51, chain(1)), atom(52, chain(2)), atom(53, chain(3)), atom(54, chain(4)),
  atom(55, [chain(1)[0], chain(1)[1] - L], O),
  bond(60, 30, 50), bond(61, 50, 51), bond(62, 51, 55, DOUBLE), bond(63, 51, 52), bond(64, 52, 53), bond(65, 53, 54))));

// propanoyl chloride + methanol → methyl propanoate, with a plus sign, the arrow and the reaction step
const esterification = file(0, settings, page(
  fragment(10,
    atom(11, zig(40, 80, 0)), atom(12, zig(40, 80, 1)), atom(13, zig(40, 80, 2)),
    atom(14, [40 + 2 * DX, 80 + L], O), atom(15, zig(40, 80, 3), { el: 17, label: [["Cl", FORMULA]] }),
    bond(16, 11, 12), bond(17, 12, 13), bond(18, 13, 14, DOUBLE), bond(19, 13, 15)),
  obj(0x8007, 20, box(95, 76, 95, 84), prop(0x0a00, u16(7)), prop(0x0a07, u16(8))),
  fragment(21,
    atom(22, zig(110, 80, 0)), atom(23, zig(110, 80, 1), OH),
    bond(24, 22, 23)),
  obj(0x8021, 30, box(150, 78, 200, 82),
    prop(0x0a2f, u16(1)), prop(0x0a35, u16(2)), // solid, full head
    prop(0x0207, [200, 80, 0].flatMap(pt)), prop(0x0208, [150, 80, 0].flatMap(pt))),
  fragment(40,
    atom(41, zig(220, 80, 0)), atom(42, zig(220, 80, 1)), atom(43, zig(220, 80, 2)),
    atom(44, [220 + 2 * DX, 80 + L], O), atom(45, zig(220, 80, 3), O), atom(46, zig(220, 80, 4)),
    bond(47, 41, 42), bond(48, 42, 43), bond(49, 43, 44, DOUBLE), bond(50, 43, 45), bond(51, 45, 46)),
  obj(0x800d, 60, obj(0x800e, 61,
    prop(0x0c01, [...u32(10), ...u32(21)]), prop(0x0c02, u32(40)), prop(0x0c04, u32(30))))));

for (const [name, content] of Object.entries({ isopropanol, "ions-amide": ionsAmide, esterification }))
  writeFileSync(new URL(`${name}.cdx`, import.meta.url), content);
