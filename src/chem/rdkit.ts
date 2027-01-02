import type { MainModule, Mol } from "@rdkit/rdkit";
import type { Doc } from "../model/types";
import { Index, addAtom, addBond, clone } from "../model/doc";
import { fromMolblock, toMolblock, splitSDF, ANGSTROM } from "./molfile";
import { ABBREVIATIONS } from "./abbreviations";
import { atomInfo } from "../model/valence";
import { angleOf } from "../model/geometry";

// RDKit (WebAssembly, bundled with the app) does the chemistry: parsing SMILES and molfiles,
// 2D layout, sanitisation checks, canonical SMILES and InChI. It loads lazily on first use.

let mod: Promise<MainModule> | null = null;

export function rdkit(): Promise<MainModule> {
  if (!mod) {
    mod = (async () => {
      const init = (await import("@rdkit/rdkit")).default as unknown as (o?: unknown) => Promise<MainModule>;
      let locateFile: ((f: string) => string) | undefined;
      if (typeof window !== "undefined" && !(globalThis as any).process?.versions?.node) {
        locateFile = () => `${import.meta.env.BASE_URL}RDKit_minimal.wasm`;
      }
      const m = await init(locateFile ? { locateFile } : undefined);
      m.prefer_coordgen(true);
      return m;
    })();
  }
  return mod;
}

function withMol<T>(m: MainModule, input: string, fn: (mol: Mol) => T, details?: object): T {
  const mol = details ? m.get_mol(input, JSON.stringify(details)) : m.get_mol(input);
  if (!mol || !mol.is_valid()) {
    mol?.delete();
    throw new Error("RDKit could not read this structure.");
  }
  try {
    return fn(mol);
  } finally {
    mol.delete();
  }
}

/** Any text RDKit understands (SMILES, molfile V2000/V3000, InChI) -> V2000 molblocks with 2D coordinates. */
export async function toMolblocks(text: string): Promise<string[]> {
  const m = await rdkit();
  const t = text.trim();
  const inputs = /M {2}END/.test(t) ? splitSDF(t) : t.split(/\n+/).map((s) => s.trim().split(/\s+/)[0]).filter(Boolean);
  return inputs.map((inp) =>
    withMol(m, inp, (mol) => {
      if (!mol.has_coords()) mol.set_new_coords(true);
      // kekulé form reads the way chemists draw it
      return mol.get_molblock(JSON.stringify({ kekulize: true }));
    }),
  );
}

/** Insert structures from SMILES / MOL / SDF text into the document, placed to the right of what is there. */
export async function insertText(doc: Doc, text: string): Promise<number[]> {
  const blocks = await toMolblocks(text);
  const all: number[] = [];
  let x = doc.atoms.length ? Math.max(...doc.atoms.map((a) => a.x)) + 2 : 0;
  for (const b of blocks) {
    const { atomIds } = fromMolblock(b, doc);
    const set = new Set(atomIds);
    const mine = doc.atoms.filter((a) => set.has(a.id));
    const minX = Math.min(...mine.map((a) => a.x)), maxX = Math.max(...mine.map((a) => a.x));
    const cy = mine.reduce((s, a) => s + a.y, 0) / mine.length;
    for (const a of mine) {
      a.x += x - minX;
      a.y -= cy;
    }
    x += maxX - minX + 2;
    all.push(...atomIds);
  }
  return all;
}

/** A copy of the document (or the given atoms) with every group abbreviation expanded into atoms. */
export async function expandForExport(doc: Doc, atomIds?: Set<number>): Promise<{ doc: Doc; atomIds: Set<number> }> {
  const out = clone(doc);
  const ids = new Set(atomIds ?? out.atoms.map((a) => a.id));
  for (const a of [...out.atoms]) {
    if (!ids.has(a.id) || !a.label || !ABBREVIATIONS[a.label]) continue;
    for (const id of await expandAbbreviation(out, a.id)) ids.add(id);
  }
  return { doc: out, atomIds: ids };
}

/** Replace an abbreviation atom by its full structure, laid out by RDKit and pointing away from the bond. */
export async function expandAbbreviation(doc: Doc, atomId: number): Promise<number[]> {
  const a = doc.atoms.find((x) => x.id === atomId);
  if (!a?.label || !ABBREVIATIONS[a.label]) return [];
  const m = await rdkit();
  const block = withMol(m, ABBREVIATIONS[a.label].smiles, (mol) => {
    mol.set_new_coords(true);
    return mol.get_molblock(JSON.stringify({ kekulize: true }));
  });
  const tmp = fromMolblock(block).doc;
  const tidx = new Index(tmp);
  const star = tmp.atoms.find((x) => x.label === "R" || x.el === "*")!;
  const first = tidx.neighbors(star.id)[0];
  const idx = new Index(doc);
  const nb = idx.neighbors(a.id)[0];
  // rotate so star->first points along nb->a
  const want = nb ? angleOf(nb, a) : 0;
  const have = angleOf(star, first);
  const rot = want - have;
  const cos = Math.cos(rot), sin = Math.sin(rot);
  const map = new Map<number, number>();
  for (const t of tmp.atoms) {
    if (t === star) continue;
    const dx = t.x - first.x, dy = t.y - first.y;
    const x = a.x + dx * cos - dy * sin, y = a.y + dx * sin + dy * cos;
    if (t === first) {
      Object.assign(a, { el: t.el, label: undefined, charge: t.charge, noCheck: undefined });
      map.set(t.id, a.id);
    } else {
      map.set(t.id, addAtom(doc, x, y, t.el, t.charge ? { charge: t.charge } : {}).id);
    }
  }
  for (const b of tmp.bonds) {
    if (b.a === star.id || b.b === star.id) continue;
    addBond(doc, map.get(b.a)!, map.get(b.b)!, b.order, b.style);
  }
  return [...map.values()];
}

export interface Identity {
  smiles: string;
  inchi: string;
  inchikey: string;
  formula: string;
  mw: number;
}

export async function identify(doc: Doc, atomIds?: Set<number>): Promise<Identity> {
  const m = await rdkit();
  const ex = await expandForExport(doc, atomIds);
  const block = toMolblock(ex.doc, { atomIds: ex.atomIds });
  const formula = formulaOf(ex.doc, ex.atomIds);
  return withMol(m, block, (mol) => {
    const inchi = safe(() => mol.get_inchi());
    const desc = JSON.parse(mol.get_descriptors());
    return {
      smiles: mol.get_smiles(),
      inchi,
      inchikey: inchi ? safe(() => m.get_inchikey_for_inchi(inchi)) : "",
      formula,
      mw: desc.amw ?? 0,
    };
  });
}

function safe(f: () => string): string {
  try {
    return f();
  } catch {
    return "";
  }
}

/** Hill-order formula with charge, e.g. C8H9NO2 or C3H7NO2·, from the drawn atoms and implicit hydrogens. */
export function formulaOf(doc: Doc, atomIds: Set<number>): string {
  const idx = new Index(doc);
  const n = new Map<string, number>();
  let charge = 0;
  for (const a of doc.atoms) {
    if (!atomIds.has(a.id) || a.el === "*") continue;
    n.set(a.el, (n.get(a.el) ?? 0) + 1);
    const h = atomInfo(idx, a).h;
    if (h) n.set("H", (n.get("H") ?? 0) + h);
    charge += a.charge ?? 0;
  }
  const keys = [...n.keys()].sort((x, y) => {
    const rank = (k: string) => (n.has("C") ? (k === "C" ? 0 : k === "H" ? 1 : 2) : 2);
    return rank(x) - rank(y) || x.localeCompare(y);
  });
  const f = keys.map((k) => k + (n.get(k)! > 1 ? n.get(k) : "")).join("");
  return charge ? `${f}${Math.abs(charge) > 1 ? Math.abs(charge) : ""}${charge > 0 ? "+" : "−"}` : f;
}

/** SMILES for each molecule in the document (or the selection), dot-separated. */
export async function smilesOf(doc: Doc, atomIds?: Set<number>): Promise<string> {
  const m = await rdkit();
  const ex = await expandForExport(doc, atomIds);
  const block = toMolblock(ex.doc, { atomIds: ex.atomIds });
  try {
    return withMol(m, block, (mol) => mol.get_smiles());
  } catch {
    // structures that break valence rules still get a (non-canonical) SMILES
    return withMol(m, block, (mol) => mol.get_smiles(), { sanitize: false, removeHs: false });
  }
}

/** Molfile for the whole document or a selection, abbreviations expanded. */
export async function molfileOf(doc: Doc, atomIds?: Set<number>): Promise<string> {
  const ex = await expandForExport(doc, atomIds);
  return toMolblock(ex.doc, { atomIds: ex.atomIds, title: "" }) + "\n";
}

/** SDF with one record per molecule. */
export async function sdfOf(doc: Doc, atomIds?: Set<number>): Promise<string> {
  const ex = await expandForExport(doc, atomIds);
  const idx = new Index(ex.doc);
  const out: string[] = [];
  let i = 1;
  for (const frag of idx.fragments()) {
    const set = new Set(frag.filter((id) => ex.atomIds.has(id)));
    if (!set.size) continue;
    const chemical = [...set].some((id) => idx.atom.get(id)!.el !== "*");
    if (!chemical) continue;
    out.push(toMolblock(ex.doc, { atomIds: set, title: `molecule ${i++}` }) + "\n$$$$\n");
  }
  return out.join("");
}

export interface CheckIssue {
  fragment: number;
  message: string;
}

/** Run RDKit sanitisation on each molecule and collect every message. */
export async function checkStructure(doc: Doc, atomIds?: Set<number>): Promise<CheckIssue[]> {
  const m = await rdkit();
  const ex = await expandForExport(doc, atomIds);
  const idx = new Index(ex.doc);
  const issues: CheckIssue[] = [];
  const log = m.set_log_capture("rdApp.*");
  try {
    idx.fragments().forEach((frag, i) => {
      const atoms = frag.filter((id) => ex.atomIds.has(id));
      if (!atoms.length || atoms.every((id) => idx.atom.get(id)!.noCheck)) return;
      log?.clear_buffer();
      const block = toMolblock(ex.doc, { atomIds: new Set(atoms) });
      const mol = m.get_mol(block);
      const text = log?.get_buffer() ?? "";
      const msgs = text.split("\n").map((s) => s.replace(/^\[[^\]]*\]\s*/, "").trim()).filter((s) => s && !/^Warning: molecule is tagged as 3D/.test(s));
      if (!mol || !mol.is_valid()) issues.push({ fragment: i + 1, message: friendly(msgs.join(" ")) || "RDKit could not sanitise this molecule." });
      else msgs.forEach((s) => issues.push({ fragment: i + 1, message: s }));
      mol?.delete();
    });
  } finally {
    log?.delete();
  }
  return issues;
}

/** Explain an RDKit sanitisation message in plain words. */
function friendly(msg: string): string {
  if (/kekulize/i.test(msg)) return "These hybrid (aromatic) bonds can't be written as alternating single and double bonds. Check the ring size, charges and hydrogens: a five-membered all-carbon ring, for example, needs a − charge (cyclopentadienyl anion).";
  const v = /Explicit valence for atom # ?\d+ (\w+),? (\d+)/i.exec(msg);
  if (v) return `${v[1]} has valence ${v[2]}, more than it allows.`;
  return msg;
}

/** Draw the hybrid bonds of these rings as alternating single and double bonds; single where that can't be done. */
export function localiseRings(doc: Doc, rings: number[][]): void {
  const idx = new Index(doc), own = new Set<number>();
  for (const r of rings) r.forEach((a, i) => { const b = idx.bondBetween(a, r[(i + 1) % r.length]); if (b?.order === 1.5) own.add(b.id); });
  // other hybrid rings stay as they are and take no part
  const { doubles, unmatched } = kekulise({ ...doc, bonds: doc.bonds.map((b) => (b.order === 1.5 && !own.has(b.id) ? { ...b, order: 1 } : b)) });
  for (const b of doc.bonds) if (own.has(b.id)) b.order = !unmatched.length && doubles.has(b.id) ? 2 : 1;
}

/**
 * Turn hybrid (1.5) bonds into alternating single and double bonds where possible.
 * Returns the bonds to make double and the atoms that could not get one. Atoms that need a
 * double bond: neutral C, two-connected N, N+ and O+; carbanions/cations, NH, O and S don't.
 */
export function kekulise(doc: Doc, idx = new Index(doc)): { doubles: Set<number>; unmatched: number[] } {
  const hyb = doc.bonds.filter((b) => b.order === 1.5);
  const atoms = new Set(hyb.flatMap((b) => [b.a, b.b]));
  const degree = (id: number) => (idx.adj.get(id) ?? []).filter((b) => b.style !== "hbond" && b.order !== 0).length;
  const needs = (id: number) => {
    const a = idx.atom.get(id)!;
    if (a.label || a.radical) return false;
    const q = a.charge ?? 0;
    if (a.el === "C") return q === 0;
    // neutral two-connected N (pyridine-like), or N+ that a double bond brings to four bonds (pyridinium, imidazolium N+–H)
    if (a.el === "N" || a.el === "P") return (q === 0 && degree(id) === 2 && !a.hCount) || (q === 1 && (!a.hCount || degree(id) + a.hCount === 3));
    if (a.el === "O" || a.el === "S" || a.el === "Se") return q === 1;
    return false;
  };
  const need = [...atoms].filter(needs);
  const needSet = new Set(need);
  const nb = new Map<number, { atom: number; bond: number }[]>();
  for (const b of hyb) {
    if (!needSet.has(b.a) || !needSet.has(b.b)) continue;
    nb.set(b.a, [...(nb.get(b.a) ?? []), { atom: b.b, bond: b.id }]);
    nb.set(b.b, [...(nb.get(b.b) ?? []), { atom: b.a, bond: b.id }]);
  }
  const mate = new Map<number, number>();
  const doubles = new Set<number>();
  const unmatched: number[] = [];
  // solve each connected π system on its own, so one impossible ring doesn't flag the others
  const seen = new Set<number>();
  for (const root of need) {
    if (seen.has(root)) continue;
    const comp: number[] = [];
    const stack = [root];
    seen.add(root);
    while (stack.length) {
      const x = stack.pop()!;
      comp.push(x);
      for (const { atom } of nb.get(x) ?? []) if (!seen.has(atom)) { seen.add(atom); stack.push(atom); }
    }
    let budget = 200000;
    // most constrained atoms first
    const order = [...comp].sort((x, y) => (nb.get(x)?.length ?? 0) - (nb.get(y)?.length ?? 0));
    const solve = (i: number): boolean => {
      if (--budget < 0) return false;
      while (i < order.length && mate.has(order[i])) i++;
      if (i >= order.length) return true;
      const a = order[i];
      for (const { atom, bond } of nb.get(a) ?? []) {
        if (mate.has(atom)) continue;
        mate.set(a, atom); mate.set(atom, a); doubles.add(bond);
        if (solve(i + 1)) return true;
        mate.delete(a); mate.delete(atom); doubles.delete(bond);
      }
      return false;
    };
    if (solve(0) || budget < 0) continue;
    // the whole π system is wrong, not one atom of it
    unmatched.push(...comp);
  }
  return { doubles, unmatched };
}

/**
 * Atoms RDKit rejects, with a reason: the checks a valence count alone misses, such as
 * aromatic rings that can't be kekulised. Runs on the drawing as is (labels become dummy atoms).
 */
export async function chemProblems(doc: Doc): Promise<Map<number, string>> {
  const m = await rdkit();
  const idx = new Index(doc);
  const out = new Map<number, string>();
  const log = m.set_log_capture("rdApp.*");
  try {
    for (const frag of idx.fragments()) {
      const atoms = doc.atoms.filter((a) => frag.includes(a.id));
      if (atoms.length < 2 || atoms.every((a) => a.noCheck || a.el === "*" || a.label)) continue;
      if (atoms.some((a) => a.noCheck)) continue;
      // hybrid bonds: find a Kekulé structure ourselves (RDKit can't place H on charged ring atoms from a molfile)
      let check = doc;
      if (doc.bonds.some((b) => b.order === 1.5 && frag.includes(b.a))) {
        const k = kekulise(doc, idx);
        const bad = k.unmatched.filter((id) => frag.includes(id));
        if (bad.length) {
          for (const id of bad) out.set(id, friendly("Can't kekulize"));
          continue;
        }
        check = clone(doc);
        for (const b of check.bonds) if (b.order === 1.5 && frag.includes(b.a)) b.order = k.doubles.has(b.id) ? 2 : 1;
      }
      log?.clear_buffer();
      const mol = m.get_mol(toMolblock(check, { atomIds: new Set(frag) }));
      const ok = mol && mol.is_valid();
      mol?.delete();
      if (ok) continue;
      const text = (log?.get_buffer() ?? "").split("\n").map((s) => s.replace(/^\[[^\]]*\]\s*/, "").trim()).filter(Boolean).join(" ");
      const msg = friendly(text || "RDKit could not interpret this molecule.");
      const kek = /Unkekulized atoms:\s*([\d ]+)/.exec(text);
      const val = /Explicit valence for atom # ?(\d+)/.exec(text);
      const which = kek ? kek[1].trim().split(/\s+/).map(Number) : val ? [Number(val[1])] : atoms.map((_, i) => i);
      for (const i of which) if (atoms[i]) out.set(atoms[i].id, msg);
    }
  } finally {
    log?.delete();
  }
  return out;
}

/** New 2D coordinates for the given atoms' molecules, keeping their position and the style's bond length. */
export async function cleanUp(doc: Doc, atomIds: Set<number>): Promise<void> {
  const m = await rdkit();
  const idx = new Index(doc);
  for (const frag of idx.fragments()) {
    if (!frag.some((id) => atomIds.has(id)) || frag.length < 2) continue;
    const set = new Set(frag);
    const atoms = doc.atoms.filter((a) => set.has(a.id));
    const block = toMolblock(doc, { atomIds: set });
    const stereo = doc.bonds.some((b) => set.has(b.a) && (b.style === "wedge" || b.style === "hash"));
    const layout = (mol: Mol) => {
      mol.set_new_coords(true);
      return mol.get_molblock();
    };
    let newBlock: string;
    try {
      // sanitised, so RDKit knows the stereocentres and re-wedges them for the new layout
      newBlock = withMol(m, block, layout, { removeHs: false });
    } catch {
      newBlock = withMol(m, block, layout, { sanitize: false, removeHs: false });
    }
    const lines = newBlock.split("\n");
    const ci = lines.findIndex((l) => /V2000\s*$/.test(l));
    const cx0 = atoms.reduce((s, a) => s + a.x, 0) / atoms.length, cy0 = atoms.reduce((s, a) => s + a.y, 0) / atoms.length;
    const raw = atoms.map((_, i) => {
      const l = lines[ci + 1 + i];
      return { x: parseFloat(l.slice(0, 10)), y: -parseFloat(l.slice(10, 20)) };
    });
    // RDKit's layout bond length depends on the engine; rescale to the median drawn bond = 1
    const pos = new Map(atoms.map((a, i) => [a.id, raw[i]]));
    const lens = doc.bonds
      .filter((b) => pos.has(b.a) && pos.has(b.b))
      .map((b) => Math.hypot(pos.get(b.a)!.x - pos.get(b.b)!.x, pos.get(b.a)!.y - pos.get(b.b)!.y))
      .sort((p, q) => p - q);
    const k = lens.length ? 1 / lens[lens.length >> 1] : 1 / ANGSTROM;
    const pts = raw.map((p) => ({ x: p.x * k, y: p.y * k }));
    const cx1 = pts.reduce((s, p) => s + p.x, 0) / pts.length, cy1 = pts.reduce((s, p) => s + p.y, 0) / pts.length;
    const fitted = alignTo(atoms.map((a) => ({ x: a.x - cx0, y: a.y - cy0 })), pts.map((q) => ({ x: q.x - cx1, y: q.y - cy1 })), !stereo);
    if (stereo) {
      // take RDKit's wedges for the new layout (same bond order as toMolblock wrote them)
      const nA = parseInt(lines[ci].slice(0, 3), 10), nB = parseInt(lines[ci].slice(3, 6), 10);
      const num = new Map(atoms.map((a, i) => [a.id, i + 1]));
      const written = doc.bonds.filter((b) => num.has(b.a) && num.has(b.b) && b.style !== "hbond" && b.order !== 0);
      for (const b of written) if (b.style === "wedge" || b.style === "hash") b.style = "plain";
      for (let i = 0; i < nB && i < written.length; i++) {
        const l = lines[ci + 1 + nA + i];
        const a1 = parseInt(l.slice(0, 3), 10), st = parseInt(l.slice(9, 12), 10) || 0;
        const b = written.find((x) => (num.get(x.a) === a1 || num.get(x.b) === a1) && (num.get(x.a) === parseInt(l.slice(3, 6), 10) || num.get(x.b) === parseInt(l.slice(3, 6), 10)));
        if (!b || (st !== 1 && st !== 6)) continue;
        b.style = st === 1 ? "wedge" : "hash";
        // the narrow end of a wedge sits on the molfile's first atom
        if (num.get(b.a) !== a1) [b.a, b.b] = [b.b, b.a];
      }
    }
    atoms.forEach((a, i) => {
      a.x = fitted[i].x + cx0;
      a.y = fitted[i].y + cy0;
    });
  }
}

/**
 * Turn (and if it fits better, mirror) centred points `q` to lie as close as possible to centred `p`,
 * so a cleaned-up molecule keeps the orientation it was drawn in. Mirroring is only allowed when the
 * molecule has no wedges, because mirroring a drawing with wedges would draw the other enantiomer.
 */
export function alignTo(p: { x: number; y: number }[], q: { x: number; y: number }[], allowMirror = true): { x: number; y: number }[] {
  const fit = (qq: { x: number; y: number }[]) => {
    let sxx = 0, sxy = 0;
    for (let i = 0; i < p.length; i++) {
      sxx += qq[i].x * p[i].x + qq[i].y * p[i].y;
      sxy += qq[i].x * p[i].y - qq[i].y * p[i].x;
    }
    const t = Math.atan2(sxy, sxx), c = Math.cos(t), s = Math.sin(t);
    const out = qq.map((v) => ({ x: v.x * c - v.y * s, y: v.x * s + v.y * c }));
    const err = out.reduce((e, v, i) => e + (v.x - p[i].x) ** 2 + (v.y - p[i].y) ** 2, 0);
    return { out, err };
  };
  const a = fit(q);
  if (!allowMirror) return a.out;
  const b = fit(q.map((v) => ({ x: v.x, y: -v.y })));
  return b.err < a.err * 0.98 ? b.out : a.out;
}

export interface Match {
  atoms: number[];
  bonds: number[];
}

/**
 * Where a SMARTS pattern occurs in the drawing (or the given atoms). Group abbreviations are
 * expanded first, and a hit inside one (the ester in CO2Me) is reported on the label atom.
 */
export async function matchPattern(doc: Doc, smarts: string, atomIds?: Set<number>): Promise<Match[]> {
  const m = await rdkit();
  const work = clone(doc);
  const ids = new Set(atomIds ?? work.atoms.map((a) => a.id));
  const owner = new Map<number, number>();
  for (const a of [...work.atoms]) {
    if (!ids.has(a.id) || !a.label || !ABBREVIATIONS[a.label]) continue;
    for (const id of await expandAbbreviation(work, a.id)) {
      ids.add(id);
      owner.set(id, a.id);
    }
  }
  const atoms = work.atoms.filter((a) => ids.has(a.id));
  if (!atoms.length) return [];
  const block = toMolblock(work, { atomIds: ids });
  const q = m.get_qmol(smarts);
  if (!q || !q.is_valid()) {
    q?.delete();
    throw new Error("That SMARTS pattern could not be read.");
  }
  try {
    const raw = withMol(m, block, (mol) => JSON.parse(mol.get_substruct_matches(q)) as { atoms: number[] }[] | Record<string, never>);
    const list = Array.isArray(raw) ? raw : [];
    const idx = new Index(doc);
    const out: Match[] = [];
    const seen = new Set<string>();
    for (const hit of list) {
      const mine = [...new Set(hit.atoms.filter((i) => i < atoms.length).map((i) => owner.get(atoms[i].id) ?? atoms[i].id))].filter((id) => idx.atom.has(id));
      const key = [...mine].sort((a, b) => a - b).join(",");
      if (!mine.length || seen.has(key)) continue;
      seen.add(key);
      const set = new Set(mine);
      out.push({ atoms: mine, bonds: doc.bonds.filter((b) => set.has(b.a) && set.has(b.b) && b.style !== "hbond").map((b) => b.id) });
    }
    return out;
  } finally {
    q.delete();
  }
}
