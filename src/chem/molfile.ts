import type { Atom, Bond, Doc } from "../model/types";
import { Index, addAtom, addBond, emptyDoc } from "../model/doc";
import { atomInfo } from "../model/valence";
import { kekulise } from "../model/kekule";
import { isMetal } from "../model/sense";
import { ORGANIC_SUBSET, allowedValences, isElement } from "../model/elements";

/** Ångström per bond-length unit in exported files (a C–C bond is 1.5 Å, as RDKit draws it). */
export const ANGSTROM = 1.5;

const pad = (s: string | number, n: number, right = false) => {
  const t = String(s);
  return right ? t.padEnd(n).slice(0, n) : t.padStart(n).slice(-n);
};
const num = (x: number) => pad(x.toFixed(4), 10);

export interface MolWriteOptions {
  /** Only these atoms (a fragment). */
  atomIds?: Set<number>;
  title?: string;
}

/** A plain bond from this atom to a metal that its valence has no room for: a coordination bond. */
function donates(idx: Index, b: Bond, id: number): boolean {
  const a = idx.atom.get(id)!, m = idx.other(b, id);
  if (!m || a.label || m.label || isMetal(a.el) || !isMetal(m.el)) return false;
  const all = (idx.adj.get(id) ?? []).filter((x) => x.style !== "hbond" && x.style !== "dative"), v = allowedValences(a.el, a.charge ?? 0);
  return !!v?.length && all.reduce((s, x) => s + x.order, 0) > v[0] && a.el !== "C";
}
/** N→O or S→O, which is N+–O− written with an arrow. */
function toOxygen(idx: Index, b: Bond): boolean {
  const o = idx.atom.get(b.b), d = idx.atom.get(b.a);
  return b.style === "dative" && o?.el === "O" && !o.label && !o.charge && !!d && !isMetal(d.el) && d.el !== "*" && idx.adj.get(o.id)!.length === 1;
}

/**
 * Write a V2000 molfile. Text-label atoms are written as "*" with an alias; H-bonds are left out.
 * Abbreviations must be expanded first (see expandForExport) for a chemically complete file.
 */
export function toMolblock(doc: Doc, opts: MolWriteOptions = {}): string {
  const idx = new Index(doc);
  const atoms = doc.atoms.filter((a) => !opts.atomIds || opts.atomIds.has(a.id));
  const num0 = new Map<number, number>(atoms.map((a, i) => [a.id, i + 1]));
  const bonds = doc.bonds.filter((b) => num0.has(b.a) && num0.has(b.b) && b.style !== "hbond" && b.order !== 0);
  // explicit hydrogens where the drawn H count differs from what valence rules imply
  const extraH: { x: number; y: number; to: number }[] = [];
  for (const a of atoms) {
    if (a.hCount === undefined || a.label || !isElement(a.el)) continue;
    const implied = atomInfo(idx, { ...a, hCount: undefined }).h;
    const usesImplicit = ORGANIC_SUBSET.has(a.el);
    if (usesImplicit && implied === a.hCount) continue;
    for (let i = 0; i < a.hCount; i++) extraH.push({ x: a.x + 0.6 * Math.cos(i * 2), y: a.y + 0.6 * Math.sin(i * 2), to: num0.get(a.id)! });
  }
  const lines: string[] = [];
  lines.push(opts.title ?? "", "  mechdraw          2D", "");
  lines.push(`${pad(atoms.length + extraH.length, 3)}${pad(bonds.length + extraH.length, 3)}  0  0  0  0  0  0  0  0999 V2000`);
  const chg: string[] = [], rad: string[] = [], iso: string[] = [], alias: string[] = [];
  atoms.forEach((a, i) => {
    const sym = a.label || !isElement(a.el) ? "*" : a.el;
    lines.push(`${num(a.x * ANGSTROM)}${num(-a.y * ANGSTROM)}${num(0)} ${pad(sym, 3, true)} 0  0  0  0  0  0  0  0  0  0  0  0`);
    const oxide = (idx.adj.get(a.id) ?? []).filter((b) => toOxygen(idx, b)).reduce((q, b) => q + (b.a === a.id ? 1 : -1), a.charge ?? 0);
    if (oxide) chg.push(`${pad(i + 1, 4)}${pad(oxide, 4)}`);
    if (a.radical) rad.push(`${pad(i + 1, 4)}${pad(a.radical === 1 ? 2 : 3, 4)}`);
    if (a.isotope) iso.push(`${pad(i + 1, 4)}${pad(a.isotope, 4)}`);
    if (a.label) alias.push(`A  ${pad(i + 1, 3)}\n${a.label}`);
  });
  for (const h of extraH) lines.push(`${num(h.x * ANGSTROM)}${num(-h.y * ANGSTROM)}${num(0)} H   0  0  0  0  0  0  0  0  0  0  0  0`);
  // hybrid bonds as alternating ones, the form every program reads (RDKit refuses aromatic bonds on a charged carbon)
  const kek = bonds.some((b) => b.order === 1.5) ? kekulise(doc, idx) : null, open = new Set(kek?.unmatched);
  for (const b of bonds) {
    let type: number = b.order !== 1.5 ? b.order : open.has(b.a) || open.has(b.b) ? 4 : kek!.doubles.has(b.id) ? 2 : 1;
    if (b.style === "dative") type = 9;
    // coordination drawn as a plain line to an atom that is already full, and N→O, in the form RDKit reads
    const from = type === 1 && (donates(idx, b, b.a) ? b.a : donates(idx, b, b.b) ? b.b : 0);
    if (from) { lines.push(`${pad(num0.get(from)!, 3)}${pad(num0.get(from === b.a ? b.b : b.a)!, 3)}  9  0`); continue; }
    if (toOxygen(idx, b)) type = 1;
    const stereo = b.style === "wedge" ? 1 : b.style === "hash" ? 6 : b.style === "wavy" ? 4 : 0;
    lines.push(`${pad(num0.get(b.a)!, 3)}${pad(num0.get(b.b)!, 3)}${pad(type, 3)}${pad(stereo, 3)}`);
  }
  extraH.forEach((h, i) => lines.push(`${pad(h.to, 3)}${pad(atoms.length + i + 1, 3)}  1  0`));
  const block = (tag: string, items: string[]) => {
    for (let i = 0; i < items.length; i += 8) {
      const chunk = items.slice(i, i + 8);
      lines.push(`M  ${tag}${pad(chunk.length, 3)}${chunk.join("")}`);
    }
  };
  block("CHG", chg);
  block("RAD", rad);
  block("ISO", iso);
  lines.push(...alias);
  lines.push("M  END");
  return lines.join("\n");
}

/**
 * Parse a V2000 molfile into a new document (coordinates scaled so the median bond is 1).
 * `maps` gives the document atom for each atom-map number (from SMILES such as [C:2]); hydrogens
 * that carry a map number are kept as atoms, because a mechanism arrow may point at them.
 */
export function fromMolblock(block: string, into: Doc = emptyDoc()): { doc: Doc; atomIds: number[]; maps: Map<number, number> } {
  const lines = block.replace(/\r/g, "").split("\n");
  const ci = lines.findIndex((l) => /V2000\s*$/.test(l));
  if (ci < 0) throw new Error("Only V2000 molfiles can be read without RDKit.");
  const nA = parseInt(lines[ci].slice(0, 3), 10), nB = parseInt(lines[ci].slice(3, 6), 10);
  const raw: { x: number; y: number; el: string; charge?: number; aam: number }[] = [];
  for (let i = 0; i < nA; i++) {
    const l = lines[ci + 1 + i];
    const el = l.slice(31, 34).trim();
    const ccc = parseInt(l.slice(36, 39), 10) || 0;
    const charge = ccc ? [0, 3, 2, 1, 0, -1, -2, -3][ccc] : 0;
    raw.push({ x: parseFloat(l.slice(0, 10)), y: -parseFloat(l.slice(10, 20)), el, charge: charge || undefined, aam: parseInt(l.slice(60, 63), 10) || 0 });
  }
  const rb: { a: number; b: number; t: number; s: number }[] = [];
  for (let i = 0; i < nB; i++) {
    const l = lines[ci + 1 + nA + i];
    rb.push({ a: parseInt(l.slice(0, 3), 10) - 1, b: parseInt(l.slice(3, 6), 10) - 1, t: parseInt(l.slice(6, 9), 10), s: parseInt(l.slice(9, 12), 10) || 0 });
  }
  const props = new Map<number, Partial<Atom>>();
  const prop = (i: number) => props.get(i) ?? (props.set(i, {}), props.get(i)!);
  let hasChg = false;
  for (let i = ci + 1 + nA + nB; i < lines.length; i++) {
    const l = lines[i];
    if (l.startsWith("M  END")) break;
    const m = /^M {2}(CHG|RAD|ISO)\s*(\d+)(.*)$/.exec(l);
    if (m) {
      const vals = m[3].trim().split(/\s+/).map(Number);
      for (let k = 0; k + 1 < vals.length; k += 2) {
        const p = prop(vals[k] - 1);
        if (m[1] === "CHG") { p.charge = vals[k + 1] || undefined; hasChg = true; }
        if (m[1] === "RAD") p.radical = vals[k + 1] === 2 ? 1 : vals[k + 1] === 0 ? undefined : 2;
        if (m[1] === "ISO") p.isotope = vals[k + 1];
      }
    } else if (l.startsWith("A  ")) {
      prop(parseInt(l.slice(3), 10) - 1).label = lines[++i]?.trim();
    }
  }
  // scale: median bond length -> 1
  const lens = rb.map((b) => Math.hypot(raw[b.a].x - raw[b.b].x, raw[b.a].y - raw[b.b].y)).filter((x) => x > 1e-3).sort((a, b) => a - b);
  const scale = lens.length ? 1 / lens[lens.length >> 1] : 1 / ANGSTROM;
  // drop plain hydrogens on organic-subset atoms (drawn implicitly)
  const drop = new Set<number>();
  raw.forEach((r, i) => {
    if (r.el !== "H" || r.aam || props.get(i)?.isotope || (hasChg ? props.get(i)?.charge : r.charge)) return;
    const bs = rb.filter((b) => b.a === i || b.b === i);
    if (bs.length !== 1 || bs[0].t !== 1) return;
    const o = bs[0].a === i ? bs[0].b : bs[0].a;
    if (ORGANIC_SUBSET.has(raw[o].el) && bs[0].s === 0) drop.add(i);
  });
  const doc = into;
  const ids: number[] = [];
  const map = new Map<number, number>();
  const maps = new Map<number, number>();
  raw.forEach((r, i) => {
    if (drop.has(i)) return;
    const p = props.get(i) ?? {};
    const extra: Partial<Atom> = { ...p };
    if (!hasChg && r.charge) extra.charge = r.charge;
    if (r.el === "*" || r.el === "R" || r.el === "R#" || r.el === "A") {
      extra.label = extra.label ?? (r.el === "*" ? "R" : r.el.replace("#", ""));
      extra.noCheck = true;
    }
    const el = extra.label ? (isElement(r.el) ? r.el : "*") : isElement(r.el) ? r.el : "*";
    const a = addAtom(doc, r.x * scale, r.y * scale, el, extra);
    map.set(i, a.id);
    if (r.aam) maps.set(r.aam, a.id);
    ids.push(a.id);
  });
  for (const b of rb) {
    if (!map.has(b.a) || !map.has(b.b)) continue;
    const order: Bond["order"] = b.t === 4 ? 1.5 : b.t === 2 ? 2 : b.t === 3 ? 3 : b.t === 8 ? 0 : 1;
    const style: Bond["style"] = b.t === 9 ? "dative" : b.s === 1 ? "wedge" : b.s === 6 ? "hash" : b.s === 4 ? "wavy" : "plain";
    addBond(doc, map.get(b.a)!, map.get(b.b)!, order, style);
  }
  return { doc, atomIds: ids, maps };
}

/** Split an SDF into molblocks. */
export function splitSDF(text: string): string[] {
  return text
    .replace(/\r/g, "")
    .split(/^\$\$\$\$\s*$/m)
    .map((s) => s.replace(/^\n+/, ""))
    .filter((s) => /M {2}END/.test(s))
    .map((s) => s.slice(0, s.indexOf("M  END") + 6));
}
