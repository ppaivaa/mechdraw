// Draws a parsed mechanism script into a document. Each species is laid out by RDKit, then turned
// (and moved, fragment by fragment) to match the species before it through the atom-map numbers, so
// atoms stay where they were from step to step. Curved arrows land on the real atoms and bonds and
// stay editable; the scheme is a row of reaction arrows or a catalytic cycle.

import type { Anchor, Atom, Doc, TextBox } from "../model/types";
import { HALO_COLOURS } from "../model/types";
import { Index, addAtom, emptyDoc, newId } from "../model/doc";
import { freeDirection, type Pt } from "../model/geometry";
import { fromMolblock } from "../chem/molfile";
import { rdkit } from "../chem/rdkit";
import { lookupName } from "../names/dictionary";
import { defaultBend, routeCurves } from "../render/curves";
import { renderDoc } from "../render/svg";
import { arcBranches } from "../render/branches";
import { hits, layoutCycle, type Box } from "./cycle";
import { checkMechanism, pairKey, parseScript, type Problem, type Script, type SpeciesGraph } from "./script";

/** Length of a bond to a drawn hydrogen. */
export const H_BOND = 1.15;

interface Built {
  doc: Doc;
  /** map number -> atom id in `doc` */
  maps: Map<number, number>;
  graph: SpeciesGraph;
}

/** Atom-map numbers, elements, bond orders (aromatic kept as 1.5) and charge from a V2000 block. */
export function graphOf(block: string): SpeciesGraph {
  const lines = block.replace(/\r/g, "").split("\n");
  const ci = lines.findIndex((l) => /V2000\s*$/.test(l));
  const nA = parseInt(lines[ci].slice(0, 3), 10), nB = parseInt(lines[ci].slice(3, 6), 10);
  const aam: number[] = [];
  const els = new Map<number, string>();
  let ccc = 0;
  for (let i = 0; i < nA; i++) {
    const l = lines[ci + 1 + i];
    const k = parseInt(l.slice(60, 63), 10) || 0;
    aam.push(k);
    const el = l.slice(31, 34).trim();
    if (k) els.set(k, el === "R" ? "*" : el);
    const c = parseInt(l.slice(36, 39), 10) || 0;
    if (c) ccc += [0, 3, 2, 1, 0, -1, -2, -3][c] ?? 0;
  }
  const bonds = new Map<string, number>();
  for (let i = 0; i < nB; i++) {
    const l = lines[ci + 1 + nA + i];
    const a = aam[parseInt(l.slice(0, 3), 10) - 1], b = aam[parseInt(l.slice(3, 6), 10) - 1], t = parseInt(l.slice(6, 9), 10);
    if (a && b) bonds.set(pairKey(a, b), t === 4 ? 1.5 : t === 2 ? 2 : t === 3 ? 3 : 1);
  }
  let charge = 0, chg = false;
  for (const l of lines.slice(ci + 1 + nA + nB)) {
    const m = /^M {2}CHG\s*\d+(.*)$/.exec(l);
    if (!m) continue;
    chg = true;
    const v = m[1].trim().split(/\s+/).map(Number);
    for (let k = 1; k < v.length; k += 2) charge += v[k];
  }
  return { els, bonds, charge: chg ? charge : ccc };
}

async function buildSpecies(smilesOrName: string, line: number, problems: Problem[]): Promise<Built | null> {
  const m = await rdkit();
  let smiles = smilesOrName;
  const named = lookupName(smiles);
  if (named && !/[[\]:=#()]/.test(smiles)) smiles = named.smiles;
  let mol = m.get_mol(smiles, JSON.stringify({ removeHs: false }));
  if (!mol || !mol.is_valid()) {
    mol?.delete();
    // break the valence rules on purpose (transition states, hypervalent drawings) but still draw it
    mol = m.get_mol(smiles, JSON.stringify({ removeHs: false, sanitize: false }));
    if (!mol || !mol.is_valid()) {
      mol?.delete();
      problems.push({ level: "error", line, message: `Could not read “${smilesOrName}” as SMILES or a known name` });
      return null;
    }
    problems.push({ level: "warning", line, message: "This species breaks valence rules (drawn anyway)" });
  }
  let kek: string, aro: string;
  try {
    mol.set_new_coords(true);
    try { kek = mol.get_molblock(JSON.stringify({ kekulize: true })); } catch { kek = mol.get_molblock(); }
    try { aro = mol.get_molblock(JSON.stringify({ kekulize: false })); } catch { aro = kek; }
  } finally {
    mol.delete();
  }
  const { doc, maps } = fromMolblock(kek);
  for (const a of doc.atoms) {
    if (a.el === "*" && a.label === "R") Object.assign(a, { stub: true, noCheck: true, label: undefined });
  }
  // explicit hydrogens come out of the layout on short bonds; give them a long one so the bond shows between the two labels
  const idx = new Index(doc);
  for (const a of doc.atoms) {
    const nb = idx.neighbors(a.id);
    if (a.el !== "H" || nb.length !== 1) continue;
    const L = Math.hypot(a.x - nb[0].x, a.y - nb[0].y) || 1;
    a.x = nb[0].x + ((a.x - nb[0].x) / L) * H_BOND;
    a.y = nb[0].y + ((a.y - nb[0].y) / L) * H_BOND;
  }
  return { doc, maps, graph: graphOf(aro) };
}

/** Weighted rotation (and optional mirror) + translation that best lays points `from` onto `to`. */
export function fitTransform(from: Pt[], to: Pt[], allowMirror: boolean, w: number[] = from.map(() => 1)): (p: Pt) => Pt {
  const n = from.length;
  const W = w.reduce((s, x) => s + x, 0);
  const cf = { x: from.reduce((s, p, i) => s + p.x * w[i], 0) / W, y: from.reduce((s, p, i) => s + p.y * w[i], 0) / W };
  const ct = { x: to.reduce((s, p, i) => s + p.x * w[i], 0) / W, y: to.reduce((s, p, i) => s + p.y * w[i], 0) / W };
  if (n === 1) return (p) => ({ x: p.x - cf.x + ct.x, y: p.y - cf.y + ct.y });
  const solve = (my: number) => {
    let sxx = 0, sxy = 0;
    for (let i = 0; i < n; i++) {
      const qx = from[i].x - cf.x, qy = (from[i].y - cf.y) * my, px = to[i].x - ct.x, py = to[i].y - ct.y;
      sxx += w[i] * (qx * px + qy * py);
      sxy += w[i] * (qx * py - qy * px);
    }
    const t = Math.atan2(sxy, sxx), c = Math.cos(t), s = Math.sin(t);
    const f = (p: Pt) => {
      const qx = p.x - cf.x, qy = (p.y - cf.y) * my;
      return { x: qx * c - qy * s + ct.x, y: qx * s + qy * c + ct.y };
    };
    const err = from.reduce((e, p, i) => { const q = f(p); return e + w[i] * ((q.x - to[i].x) ** 2 + (q.y - to[i].y) ** 2); }, 0);
    return { f, err };
  };
  const a = solve(1);
  if (!allowMirror) return a.f;
  const b = solve(-1);
  return b.err < a.err * 0.98 ? b.f : a.f;
}

/** Numbered atoms whose bonds change between two species: they move, so they count less in the fit. */
function changedAtoms(g1: SpeciesGraph, g2: SpeciesGraph): Set<number> {
  const out = new Set<number>();
  for (const k of new Set([...g1.bonds.keys(), ...g2.bonds.keys()])) {
    if ((g1.bonds.get(k) ?? 0) !== (g2.bonds.get(k) ?? 0)) k.split("-").forEach((x) => out.add(+x));
  }
  return out;
}

const hasWedges = (doc: Doc, ids: Set<number>) => doc.bonds.some((b) => ids.has(b.a) && (b.style === "wedge" || b.style === "hash"));

/**
 * Draw each long unnumbered alkyl chain (4 or more saturated carbons hanging off the rest by one bond)
 * as a single labelled atom, C15H31, so a fatty acyl group doesn't dwarf the chemistry.
 */
export function abbreviateChains(b: Built): void {
  const idx = new Index(b.doc);
  const mapped = new Set(b.maps.values());
  const alkyl = (id: number) => {
    const a = idx.atom.get(id)!;
    if (a.el !== "C" || mapped.has(id) || a.charge || a.label || a.radical || a.stub) return false;
    return (idx.adj.get(id) ?? []).every((bd) => bd.order === 1 && bd.style !== "hbond" && !idx.smallestRing(bd, 8));
  };
  const seen = new Set<number>();
  for (const a of [...b.doc.atoms]) {
    if (seen.has(a.id) || !alkyl(a.id)) continue;
    const comp: number[] = [];
    const exits: { from: number; to: number }[] = [];
    const stack = [a.id];
    seen.add(a.id);
    while (stack.length) {
      const id = stack.pop()!;
      comp.push(id);
      for (const n of idx.neighbors(id)) {
        if (alkyl(n.id)) {
          if (!seen.has(n.id)) { seen.add(n.id); stack.push(n.id); }
        } else exits.push({ from: id, to: n.id });
      }
    }
    // only straight chains, so the label (n-alkyl) is exact and exports back to the full structure
    const straight = comp.every((id) => idx.neighbors(id).filter((n) => comp.includes(n.id)).length <= 2);
    if (comp.length < 4 || comp.length > 24 || exits.length !== 1 || !straight) continue;
    const head = exits[0].from;
    const drop = new Set(comp.filter((id) => id !== head));
    b.doc.atoms = b.doc.atoms.filter((x) => !drop.has(x.id));
    b.doc.bonds = b.doc.bonds.filter((x) => !drop.has(x.a) && !drop.has(x.b));
    Object.assign(idx.atom.get(head)!, { label: `C${comp.length}H${2 * comp.length + 1}`, noCheck: true });
  }
}

/** Push fragments of one species apart until no two atoms of different fragments are too close. */
export function separate(doc: Doc): void {
  // room a label needs around its atom, in bond lengths: residue names sit beyond their stub
  const em = (0.6 * doc.style.fontSize) / doc.style.bondLength;
  const extent = (a: Atom) => (a.stub && a.label ? 0.5 + a.label.length * em : a.label ? (a.label.replace(/[_^{}]/g, "").length * em) / 2 : 0);
  for (let iter = 0; iter < 60; iter++) {
    const idx = new Index(doc);
    const frags = idx.fragments().map((f) => f.map((id) => idx.atom.get(id)!));
    if (frags.length < 2) return;
    let moved = false;
    for (let i = 0; i < frags.length; i++) {
      for (let j = i + 1; j < frags.length; j++) {
        let d = Infinity, need = 0;
        for (const p of frags[i]) for (const q of frags[j]) {
          const dd = Math.hypot(p.x - q.x, p.y - q.y);
          const want = 1.35 + extent(p) + extent(q) + (p.stub && !p.label ? 0.3 : 0) + (q.stub && !q.label ? 0.3 : 0);
          if (want - dd > need - d || d === Infinity) { d = dd; need = want; }
        }
        if (d >= need) continue;
        // move the smaller fragment away from the larger one
        const [big, small] = frags[i].length >= frags[j].length ? [frags[i], frags[j]] : [frags[j], frags[i]];
        const c = (f: Atom[]) => ({ x: f.reduce((s, a) => s + a.x, 0) / f.length, y: f.reduce((s, a) => s + a.y, 0) / f.length });
        const cb = c(big), cs = c(small);
        let vx = cs.x - cb.x, vy = cs.y - cb.y;
        const L = Math.hypot(vx, vy) || 1;
        if (L < 1e-6) { vx = 1; vy = 0; } else { vx /= L; vy /= L; }
        const step = need - d + 0.15;
        for (const a of small) { a.x += vx * step; a.y += vy * step; }
        moved = true;
      }
    }
    if (!moved) return;
  }
}

/** Break text into lines of about `width` characters. */
export function wrapText(s: string, width = 26): string[] {
  const out: string[] = [];
  let cur = "";
  for (const w of s.split(/\s+/).filter(Boolean)) {
    if (cur && (cur + " " + w).length > width) { out.push(cur); cur = w; }
    else cur = cur ? cur + " " + w : w;
  }
  if (cur) out.push(cur);
  return out;
}

/**
 * Arrange the fragments of one species: fragments that share numbered atoms with the previous
 * species go where those atoms were; a fragment attacked across an arrow is brought up to its partner,
 * facing it; anything else goes to the right.
 */
function arrange(b: Built, prev: Map<number, Pt> | null, arrows: { from: number[]; to: number[]; dist?: number }[], moving = new Set<number>()): void {
  const idx = new Index(b.doc);
  const frags = idx.fragments();
  const fragOf = new Map<number, number>();
  frags.forEach((f, i) => f.forEach((id) => fragOf.set(id, i)));
  const placed = new Set<number>();
  const mapOf = new Map([...b.maps].map(([k, id]) => [id, k]));
  const move = (fi: number, f: (p: Pt) => Pt) => {
    for (const id of frags[fi]) {
      const a = idx.atom.get(id)!;
      const q = f(a);
      a.x = q.x;
      a.y = q.y;
    }
  };
  if (prev) {
    frags.forEach((f, fi) => {
      const pairs = f.filter((id) => mapOf.has(id) && prev.has(mapOf.get(id)!));
      if (!pairs.length) return;
      move(fi, fitTransform(pairs.map((id) => idx.atom.get(id)!), pairs.map((id) => prev.get(mapOf.get(id)!)!), !hasWedges(b.doc, new Set(f)), pairs.map((id) => (moving.has(mapOf.get(id)!) ? 0.15 : 1))));
      placed.add(fi);
    });
  }
  if (!placed.size) placed.add(frags.reduce((best, f, i) => (f.length > frags[best].length ? i : best), 0));
  const clash = (fi: number) => {
    let d = Infinity;
    for (const id of frags[fi]) {
      const a = idx.atom.get(id)!;
      for (const pj of placed) for (const jd of frags[pj]) { const c = idx.atom.get(jd)!; d = Math.min(d, Math.hypot(a.x - c.x, a.y - c.y)); }
    }
    return d;
  };
  // bring attacked / attacking fragments next to their partner
  for (let progress = true; progress; ) {
    progress = false;
    for (const ar of arrows) {
      const ends = [...ar.from, ...ar.to].map((k) => b.maps.get(k)).filter((x): x is number => x !== undefined);
      const fixed = ends.find((id) => placed.has(fragOf.get(id)!));
      const loose = ends.find((id) => !placed.has(fragOf.get(id)!));
      if (fixed === undefined || loose === undefined) continue;
      const fi = fragOf.get(loose)!;
      const F = idx.atom.get(fixed)!, L = idx.atom.get(loose)!;
      // a hydrogen points straight on from its bond (O–H···N in line); other atoms use their widest gap
      const facing = (a: Atom) => {
        const nb = idx.neighbors(a.id);
        return a.el === "H" && nb.length === 1 ? Math.atan2(a.y - nb[0].y, a.x - nb[0].x) : freeDirection(idx, a);
      };
      const base = facing(F);
      const gap = ar.dist ?? 2.2;
      let best: { f: (p: Pt) => Pt; d: number } | null = null;
      for (const off of [0, 0.5, -0.5, 1, -1, 1.6, -1.6, Math.PI]) {
        const dir = base + off;
        const target = { x: F.x + Math.cos(dir) * gap, y: F.y + Math.sin(dir) * gap };
        // turn the loose fragment so its own free side faces the partner
        const rot = dir + Math.PI - facing(L);
        const c = Math.cos(rot), s = Math.sin(rot), lx = L.x, ly = L.y;
        const f = (p: Pt) => ({ x: (p.x - lx) * c - (p.y - ly) * s + target.x, y: (p.x - lx) * s + (p.y - ly) * c + target.y });
        const saved = frags[fi].map((id) => ({ ...idx.atom.get(id)! }));
        move(fi, f);
        const d = clash(fi);
        frags[fi].forEach((id, k) => Object.assign(idx.atom.get(id)!, { x: saved[k].x, y: saved[k].y }));
        if (!best || d > best.d) best = { f, d };
        if (d >= 1.2) break;
      }
      move(fi, best!.f);
      placed.add(fi);
      progress = true;
    }
  }
  // the rest in a row to the right
  frags.forEach((f, fi) => {
    if (placed.has(fi)) return;
    const all = [...placed].flatMap((pi) => frags[pi]).map((id) => idx.atom.get(id)!);
    const mine = f.map((id) => idx.atom.get(id)!);
    const dx = Math.max(...all.map((a) => a.x)) + 1.6 - Math.min(...mine.map((a) => a.x));
    const dy = (Math.min(...all.map((a) => a.y)) + Math.max(...all.map((a) => a.y))) / 2 - (Math.min(...mine.map((a) => a.y)) + Math.max(...mine.map((a) => a.y))) / 2;
    move(fi, (p) => ({ x: p.x + dx, y: p.y + dy }));
    placed.add(fi);
  });
}

/** Subscript the counts in formula-like words: H2O -> H_2O, CO2 -> CO_2 (names such as “pH 7” are left alone). */
export function formula(s: string): string {
  return s.replace(/\b(?=[A-Z])[A-Za-z0-9()]*[A-Za-z)][0-9][A-Za-z0-9()+\-]*/g, (w) => (/[a-z]{3}/.test(w) ? w : w.replace(/([A-Za-z)])(\d+)/g, "$1_{$2}")));
}

function bbox(atoms: Atom[]) {
  const xs = atoms.map((a) => a.x), ys = atoms.map((a) => a.y);
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
}

export interface DrawResult {
  problems: Problem[];
  atomIds: number[];
  script: Script;
}

/** Parse, check and draw a mechanism script into `doc` (below anything already there). */
export async function drawMechanism(doc: Doc, text: string): Promise<DrawResult> {
  const { script, problems } = parseScript(text);
  const out = emptyDoc(doc.style);
  const st = doc.style;
  const textW = (s: string) => (s.replace(/[_^{}*]/g, "").length * 0.55 * st.captionSize) / st.bondLength;
  const lineH = (1.25 * st.captionSize) / st.bondLength;
  /** Texts that may slide (direction) to get clear of structures and other text. */
  const movable = new Map<number, { dx: number; dy: number }>();

  // 1. build and align every species in its own frame
  const built: (Built | null)[] = [];
  let prev: Map<number, Pt> | null = null;
  let prevGraph: SpeciesGraph | null = null;
  for (const sp of script.species) {
    const b = await buildSpecies(sp.smiles, sp.line, problems);
    built.push(b);
    if (!b) continue;
    for (const ar of sp.arrows) {
      for (const k of [...ar.from.atoms, ...ar.to.atoms]) {
        if (!b.maps.has(k)) problems.push({ level: "error", line: ar.line, message: `Atom ${k} is not numbered in this species (write it as e.g. [C:${k}])` });
      }
    }
    if (script.abbreviate) abbreviateChains(b);
    const links = [...sp.hbonds.map((h) => ({ from: [h.a], to: [h.b], dist: 1.9 })), ...sp.arrows.map((a) => ({ from: a.from.atoms, to: a.to.atoms }))];
    for (const h of sp.hbonds) for (const k of [h.a, h.b]) if (!b.maps.has(k)) problems.push({ level: "error", line: h.line, message: `Atom ${k} is not numbered in this species (write it as e.g. [N:${k}])` });
    arrange(b, prev, links, prevGraph ? changedAtoms(prevGraph, b.graph) : undefined);
    separate(b.doc);
    nameAtoms(b, sp);
    prevGraph = b.graph;
    prev = new Map([...b.maps].map(([k, id]) => { const a = b.doc.atoms.find((x) => x.id === id)!; return [k, { x: a.x, y: a.y }]; }));
  }
  problems.push(...checkMechanism(script, built.map((b) => b?.graph as SpeciesGraph)));

  // 2. copy each species into the output at its place in the scheme
  const placedMaps: (Map<number, number> | null)[] = [];
  const centres: Pt[] = [];
  const addSpecies = (i: number, cx: number, cy: number): Box => {
    const b = built[i]!;
    const bb = bbox(b.doc.atoms);
    const dx = cx - (bb.x0 + bb.x1) / 2, dy = cy - (bb.y0 + bb.y1) / 2;
    const ids = new Map<number, number>();
    for (const a of b.doc.atoms) {
      const { id: _id, x: ax, y: ay, el, ...rest } = a;
      ids.set(a.id, addAtom(out, ax + dx, ay + dy, el, rest).id);
    }
    for (const bd of b.doc.bonds) out.bonds.push({ ...bd, id: newId(out), a: ids.get(bd.a)!, b: ids.get(bd.b)! });
    const maps = new Map([...b.maps].map(([k, id]) => [k, ids.get(id)!]));
    placedMaps[i] = maps;
    centres[i] = { x: cx, y: cy };
    const sp = script.species[i], e = extents[i]!;
    if (sp.label) out.texts.push({ id: newId(out), x: cx + (e.x0 + e.x1) / 2, y: cy + e.y1 - 0.25, text: sp.label, align: "center" });
    return { x0: cx + e.x0, y0: cy + e.y0, x1: cx + e.x1, y1: cy + e.y1 };
  };
  /** Space a species takes around the middle of its atoms: every label, residue name and the caption below. */
  const extents = built.map((b, i): Box | null => {
    if (!b) return null;
    const bb = bbox(b.doc.atoms), cx = (bb.x0 + bb.x1) / 2, cy = (bb.y0 + bb.y1) / 2;
    const r = renderDoc(b.doc).bbox, L = st.bondLength;
    const e = { x0: r.x0 / L - cx, y0: r.y0 / L - cy, x1: r.x1 / L - cx, y1: r.y1 / L - cy };
    const label = script.species[i].label;
    if (!label) return e;
    const mid = (e.x0 + e.x1) / 2, half = textW(label) / 2;
    return { x0: Math.min(e.x0, mid - half), y0: e.y0, x1: Math.max(e.x1, mid + half), y1: e.y1 + lineH + 0.35 };
  });
  const size = (i: number) => { const e = extents[i]; return e ? { w: e.x1 - e.x0, h: e.y1 - e.y0 } : { w: 0, h: 0 }; };
  /** Where the species ended up, for keeping texts and arrows off them. */
  const taken: Box[] = [];
  const okIdx = script.species.map((_, i) => i).filter((i) => built[i]);
  const caption = (lines: string[]) => lines.join("\n");
  const ins = (i: number) => script.steps[i].ins.map((s) => "+ " + formula(s));
  const outs = (i: number) => script.steps[i].outs.map((s) => "− " + formula(s));

  let finish = () => {};
  if (script.layout === "cycle" && okIdx.length >= 2) {
    const n = okIdx.length;
    const staged = okIdx.some((i) => script.species[i].stage);
    const lay = layoutCycle(okIdx.map(size), {
      minArc: 4 + (script.steps.some((t) => t.ins.length && t.outs.length) ? 2 : 0),
      core: staged ? 4.5 : script.title ? Math.max(2, textW(script.title) / 2) : 2,
    });
    const r = lay.r;
    okIdx.forEach((i, k) => {
      const e = extents[i]!, t = lay.angles[k];
      // the middle of everything the species shows sits on the circle, not the middle of its atoms
      taken.push(addSpecies(i, r * Math.cos(t) - (e.x0 + e.x1) / 2, r * Math.sin(t) - (e.y0 + e.y1) / 2));
    });
    for (const a of lay.arcs) out.arcs.push({ x: 0, y: 0, r, ...a, head: true, id: newId(out), color: "#808080" });
    const mids = lay.arcs.map((a) => (a.a0 + a.a1) / 2);
    const clash = (b: Box) => taken.reduce((n, q) => n + (hits(q, b, 0.2) ? 1 : 0), 0);
    /** Text centred on a point, with the space it takes. */
    const label = (lines: string[], c: Pt) => {
      const w = Math.max(...lines.map(textW)), h = lineH * lines.length;
      return { x: c.x, y: c.y - h / 2 + lineH * 0.8, w, h, box: { x0: c.x - w / 2 - 0.1, x1: c.x + w / 2 + 0.1, y0: c.y - h / 2 - 0.05, y1: c.y + h / 2 + 0.05 } };
    };
    /** The same text pushed from `p` along `n` until it only just clears the point. */
    const beyond = (lines: string[], p: Pt, n: Pt, gap: number) => {
      const w = Math.max(...lines.map(textW)), h = lineH * lines.length;
      const reach = Math.min(Math.abs(n.x) > 1e-6 ? w / 2 / Math.abs(n.x) : Infinity, Math.abs(n.y) > 1e-6 ? h / 2 / Math.abs(n.y) : Infinity) + gap;
      return label(lines, { x: p.x + n.x * reach, y: p.y + n.y * reach });
    };
    const put = (l: ReturnType<typeof label>, lines: string[]) => {
      out.texts.push({ id: newId(out), x: l.x, y: l.y, text: caption(lines), align: "center" });
      taken.push(l.box);
    };
    // reagents come in and by-products leave on branches of the arc, on whichever faces have room
    okIdx.forEach((i, k) => {
      const s = script.steps[i], arc = out.arcs[k];
      if (!s.ins.length && !s.outs.length) return;
      arc.side = s.ins.length && s.outs.length ? "both" : s.ins.length ? "in" : "out";
      const options = [false, true].map((flip) => {
        const at = arcBranches({ ...arc, sideFlip: flip }).map((b) => {
          const lines = wrapText((b.kind === "in" ? s.ins : s.outs).map(formula).join(", "), 16);
          // carry on in the direction the branch ends
          const d = { x: b.far.x - b.ctrl.x, y: b.far.y - b.ctrl.y }, k = Math.hypot(d.x, d.y) || 1;
          return { lines, l: beyond(lines, b.far, { x: d.x / k, y: d.y / k }, 0.25), b };
        });
        const cost = at.reduce((n, { l, b }) => n + clash(l.box) + clash({ x0: Math.min(b.on.x, b.far.x), x1: Math.max(b.on.x, b.far.x), y0: Math.min(b.on.y, b.far.y), y1: Math.max(b.on.y, b.far.y) }), 0);
        return { flip, at, cost };
      });
      const best = options[1].cost < options[0].cost ? options[1] : options[0];
      if (best.flip) arc.sideFlip = true;
      for (const { lines, l, b } of best.at) {
        put(l, lines);
        for (let u = 0; u <= 1; u += 0.25) { const x = b.on.x + (b.far.x - b.on.x) * u, y = b.on.y + (b.far.y - b.on.y) * u; taken.push({ x0: x, y0: y, x1: x, y1: y }); }
      }
    });
    // the name of each step goes beside its arc, inside the circle when there is room
    okIdx.forEach((i, k) => {
      const lines = script.steps[i].text.flatMap((t) => wrapText(formula(t), 20));
      if (!lines.length) return;
      const { a0, a1 } = lay.arcs[k];
      let best: { cost: number; l: ReturnType<typeof label> } | null = null;
      for (const f of [0.5, 0.35, 0.65, 0.2, 0.8]) for (const face of [-1, 1]) for (const gap of [0.7, 1.4, 2.2, 3.2]) {
        const t = a0 + (a1 - a0) * f, n = { x: Math.cos(t) * face, y: Math.sin(t) * face };
        const l = beyond(lines, { x: r * Math.cos(t), y: r * Math.sin(t) }, n, gap);
        // long texts beside a slanted arc can still touch it further along
        let onArc = 0;
        for (let u = 0; u <= 1; u += 0.05) { const q = a0 + (a1 - a0) * u, x = r * Math.cos(q), y = r * Math.sin(q); if (hits(l.box, { x0: x, y0: y, x1: x, y1: y }, 0.35)) { onArc = 1; break; } }
        const cost = (clash(l.box) + onArc) * 10 + (face > 0 ? 1 : 0) + gap * 0.8 + Math.abs(f - 0.5) * 3;
        if (!best || cost < best.cost) best = { cost, l };
      }
      put(best!.l, lines);
    });
    // stages: a name in each sector and dashed dividers between them
    const starts = okIdx.map((i, k) => (script.species[i].stage ? k : -1)).filter((k) => k >= 0);
    const dividers: { b: number; id: number }[] = [];
    if (starts.length) {
      const bounds = starts[0] === 0 ? starts : [0, ...starts];
      bounds.forEach((k0, si) => {
        const k1 = si + 1 < bounds.length ? bounds[si + 1] : n + bounds[0];
        const name = script.species[okIdx[k0]].stage ?? "";
        // from the arc before the stage's first species to the arc after its last one
        const before = (k: number) => mids[(k - 1 + n) % n] - (k % n === 0 ? 2 * Math.PI : 0) + (k >= n ? 2 * Math.PI : 0);
        const midAng = (before(k0) + before(k1)) / 2;
        const words = wrapText(name, 16), w = Math.max(0, ...words.map(textW)) * 1.3, h = lineH * 1.3 * words.length;
        if (name) {
          // as far from the centre as the species allow, up to 0.42 of the radius
          let rr = r * 0.42;
          const box = () => ({ x0: rr * Math.cos(midAng) - w / 2, x1: rr * Math.cos(midAng) + w / 2, y0: rr * Math.sin(midAng) - h / 2, y1: rr * Math.sin(midAng) + h / 2 });
          while (rr > 1.5 && taken.some((b) => hits(b, box(), 0.6))) rr -= 0.25;
          const bx = box();
          out.texts.push({ id: newId(out), x: (bx.x0 + bx.x1) / 2, y: bx.y0 + lineH, text: words.join("\n"), align: "center", bold: true, color: "#808080", size: st.captionSize * 1.3 });
        }
        if (bounds.length > 1) {
          const b = before(k0), id = newId(out);
          out.arrows.push({ id, x1: 0.1 * r * Math.cos(b), y1: 0.1 * r * Math.sin(b), x2: (r - 0.8) * Math.cos(b), y2: (r - 0.8) * Math.sin(b), kind: "line", dash: true, color: "#A0A0A0" });
          dividers.push({ b, id });
        }
      });
    }
    if (script.title) {
      const top = Math.min(...taken.map((b) => b.y0)) + 0.4;
      out.texts.push(starts.length ? { id: newId(out), x: 0, y: top - 1.6, text: script.title, align: "center", bold: true } : { id: newId(out), x: 0, y: 0, text: script.title, align: "center", bold: true });
    }
    finish = () => {
      // a stage divider stops short of the step text it runs into
      const texts = out.texts.map((t) => textBox(t, lineH, textW));
      for (const { b, id } of dividers) {
        const ar = out.arrows.find((a) => a.id === id)!;
        let to = 0.1 * r;
        const clear = (d: number) => { const x = d * Math.cos(b), y = d * Math.sin(b); return ![...texts, ...taken].some((q) => hits(q, { x0: x, y0: y, x1: x, y1: y }, 0.35)); };
        while (to < r - 0.8 && clear(to + 0.1)) to += 0.1;
        if (to < 0.1 * r + 1.2) out.arrows = out.arrows.filter((a) => a !== ar);
        else Object.assign(ar, { x2: to * Math.cos(b), y2: to * Math.sin(b) });
      }
    };
  } else {
    const maxRow = 44;
    let x = 0, rowY = 0, rowH = 0;
    okIdx.forEach((i, k) => {
      const { w } = size(i), e = extents[i]!;
      const up = -e.y0, down = e.y1;
      if (k > 0) {
        const j = okIdx[k - 1];
        const above = [...script.steps[j].text.flatMap((t) => wrapText(formula(t), 22)), ...ins(j)], below = outs(j);
        const La = Math.min(7, Math.max(2.4, ...[...above, ...below].map((s) => textW(s) + 0.6)));
        if (x > 0 && x + La + 2 + w > maxRow) {
          rowY += rowH + 2 + up;
          x = 0;
          rowH = 0;
        }
        out.arrows.push({ id: newId(out), x1: x + 0.9, y1: rowY, x2: x + 0.9 + La, y2: rowY, kind: "reaction" });
        const mx = x + 0.9 + La / 2;
        if (above.length) { const tid = newId(out); out.texts.push({ id: tid, x: mx, y: rowY - 0.45 - lineH * (above.length - 1), text: caption(above), align: "center" }); movable.set(tid, { dx: 0, dy: -1 }); }
        if (below.length) { const tid = newId(out); out.texts.push({ id: tid, x: mx, y: rowY + 0.45 + lineH * 0.75, text: caption(below), align: "center" }); movable.set(tid, { dx: 0, dy: 1 }); }
        x += La + 1.8;
      }
      taken.push(addSpecies(i, x - e.x0, rowY));
      if (script.species[i].stage) out.texts.push({ id: newId(out), x: x, y: rowY - up - 0.6, text: script.species[i].stage!, align: "left", bold: true, color: "#808080" });
      x += w;
      rowH = Math.max(rowH, down);
    });
    if (script.title && okIdx.length) {
      const top = Math.min(...taken.map((b) => b.y0)) - (script.species.some((q) => q.stage) ? 1.2 : 0) + 0.6;
      out.texts.push({ id: newId(out), x: 0, y: top - 1.6, text: script.title, align: "left", bold: true });
    }
  }

  // 3. curved arrows and highlights on the placed atoms
  const oidx = new Index(out);
  script.species.forEach((sp, i) => {
    const maps = placedMaps[i];
    if (!maps) return;
    const anchor = (atoms: number[], isTarget: boolean, line: number): Anchor | null => {
      const ids = atoms.map((k) => maps.get(k));
      if (ids.some((x) => x === undefined)) return null;
      if (ids.length === 1) return { kind: "atom", id: ids[0]! };
      const bd = oidx.bondBetween(ids[0]!, ids[1]!);
      if (bd && (isTarget || bd.style !== "hbond")) return { kind: "bond", id: bd.id };
      if (!isTarget) {
        problems.push({ level: "error", line, message: `There is no bond ${atoms[0]}–${atoms[1]} to take electrons from` });
        return null;
      }
      return { kind: "gap", a: ids[0]!, b: ids[1]! };
    };
    for (const ar of sp.arrows) {
      const from = anchor(ar.from.atoms, false, ar.line);
      let to = anchor(ar.to.atoms, true, ar.line);
      if (!from || !to) continue;
      // "lp" says it is the lone pair: don't start on the H of an OH
      if (ar.from.lonePair && from.kind === "atom") from.h = false;
      // a lone pair "onto" the next atom makes the bond between them: point at that bond, not at the atom
      if (from.kind === "atom" && to.kind === "atom") {
        const bd = oidx.bondBetween(from.id, to.id);
        if (bd && bd.style !== "hbond") to = { kind: "bond", id: bd.id };
      }
      const pt = (a: Anchor): Pt => {
        if (a.kind === "point") return a;
        if (a.kind === "atom") return oidx.atom.get(a.id)!;
        const bd = a.kind === "gap" ? a : oidx.bond.get(a.id)!, p = oidx.atom.get(bd.a)!, q = oidx.atom.get(bd.b)!;
        return { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
      };
      const P = pt(from), Q = pt(to);
      let bend = defaultBend(P, Q);
      // short hops (a bond's electrons onto its own atom) need a clear hook, or they read as a double tip
      const hop = Math.hypot(Q.x - P.x, Q.y - P.y), mag = Math.hypot(bend.cx, bend.cy) || 1;
      if (hop < 1.3) bend = { cx: (bend.cx / mag) * 0.85, cy: (bend.cy / mag) * 0.85 };
      // bulge toward open space: away from the atoms around the arrow
      const c = centres[i], m = { x: (P.x + Q.x) / 2, y: (P.y + Q.y) / 2 };
      const local = out.atoms.filter((a) => Math.hypot(a.x - m.x, a.y - m.y) < 2);
      const near = local.length ? { x: local.reduce((s, a) => s + a.x, 0) / local.length, y: local.reduce((s, a) => s + a.y, 0) / local.length } : c;
      const away = Math.hypot(m.x + bend.cx - near.x, m.y + bend.cy - near.y) >= Math.hypot(m.x - bend.cx - near.x, m.y - bend.cy - near.y);
      if (!away) bend = { cx: -bend.cx, cy: -bend.cy };
      if (ar.flip) bend = { cx: -bend.cx, cy: -bend.cy };
      out.curves.push({ id: newId(out), from, to, ...bend, head: ar.half ? "half" : "full", color: ar.color });
      if (ar.from.lonePair && from.kind === "atom") {
        const a = oidx.atom.get(from.id)!;
        if (!a.lonePairs) a.lonePairs = 1;
      }
    }
    for (const h of sp.highlights) {
      const ids = h.atoms.map((k) => maps.get(k)).filter((x): x is number => x !== undefined);
      const set = new Set(ids);
      out.highlights!.push({ id: newId(out), atoms: ids, bonds: out.bonds.filter((b) => set.has(b.a) && set.has(b.b)).map((b) => b.id), color: h.color ?? HALO_COLOURS[0] });
    }
  });

  // 4. slide step texts and in/out labels clear of structures and of each other
  declutter(out, movable, taken, lineH, textW);
  finish();
  // electron-pushing arrows: bend each one clear of bonds, labels and the other arrows
  routeCurves(out, new Index(out));

  // 5. merge below whatever is already drawn
  const atomIds = merge(doc, out);
  return { problems, atomIds, script };
}

/** Hydrogen bonds, residue names and atom tags, put on before the space a species needs is measured. */
function nameAtoms(b: Built, sp: Script["species"][number]): void {
  const at = (k: number) => b.doc.atoms.find((a) => a.id === b.maps.get(k));
  const idx = new Index(b.doc);
  for (const [k, name] of sp.names) {
    const a = at(k);
    if (!a) continue;
    if (a.stub && idx.neighbors(a.id).length) a.label = name;
    else Object.assign(a, { label: name, noCheck: true, stub: undefined });
  }
  for (const [k, tag] of sp.tags) { const a = at(k); if (a) a.tag = tag; }
  for (const h of sp.hbonds) {
    const p = b.maps.get(h.a), q = b.maps.get(h.b);
    if (p !== undefined && q !== undefined && !new Index(b.doc).bondBetween(p, q)) b.doc.bonds.push({ id: newId(b.doc), a: p, b: q, order: 1, style: "hbond" });
  }
}

/** Space a caption takes, in bond units. */
function textBox(t: TextBox, lineH: number, textW: (s: string) => number): Box {
  const lines = t.text.split("\n");
  const k = (t.size ?? 0) ? 1.3 : 1;
  const w = Math.max(...lines.map(textW)) * k;
  const x0 = t.align === "left" ? t.x : t.align === "right" ? t.x - w : t.x - w / 2;
  return { x0: x0 - 0.1, y0: t.y - lineH * 0.85 * k, x1: x0 + w + 0.1, y1: t.y + lineH * (lines.length - 1) * k + 0.25 };
}

/** Slide the movable texts, each in its own direction, until they are clear of species and other text. */
function declutter(doc: Doc, movable: Map<number, { dx: number; dy: number }>, taken: Box[], lineH: number, textW: (s: string) => number): void {
  const boxes = [...taken];
  const box = (t: TextBox) => textBox(t, lineH, textW);
  for (const t of doc.texts.filter((x) => !movable.has(x.id))) boxes.push(box(t));
  for (const t of doc.texts.filter((x) => movable.has(x.id))) {
    const m = movable.get(t.id)!;
    const L = Math.hypot(m.dx, m.dy) || 1;
    const ux = m.dx / L, uy = m.dy / L;
    let moved = 0;
    while (moved < 12 && boxes.some((b) => hits(b, box(t)))) {
      t.x += ux * 0.25;
      t.y += uy * 0.25;
      moved += 0.25;
    }
    boxes.push(box(t));
  }
}

/** Copy `src` into `dst` with fresh ids, below the existing drawing; returns the new atom ids. */
function merge(dst: Doc, src: Doc): number[] {
  if (!src.atoms.length && !src.texts.length) return [];
  const pts: Pt[] = [...src.atoms, ...src.texts];
  let dx = 0, dy = 0;
  if (dst.atoms.length || dst.texts.length) {
    const old: Pt[] = [...dst.atoms, ...dst.texts];
    dx = Math.min(...old.map((p) => p.x)) - Math.min(...pts.map((p) => p.x));
    dy = Math.max(...old.map((p) => p.y)) + 4 - Math.min(...pts.map((p) => p.y));
  }
  const id = new Map<number, number>();
  const fresh = (old: number) => { const n = newId(dst); id.set(old, n); return n; };
  for (const a of src.atoms) dst.atoms.push({ ...a, id: fresh(a.id), x: a.x + dx, y: a.y + dy });
  for (const b of src.bonds) dst.bonds.push({ ...b, id: fresh(b.id), a: id.get(b.a)!, b: id.get(b.b)! });
  for (const t of src.texts) dst.texts.push({ ...(t as TextBox), id: newId(dst), x: t.x + dx, y: t.y + dy });
  for (const a of src.arrows) dst.arrows.push({ ...a, id: newId(dst), x1: a.x1 + dx, y1: a.y1 + dy, x2: a.x2 + dx, y2: a.y2 + dy });
  for (const a of src.arcs) dst.arcs.push({ ...a, id: newId(dst), x: a.x + dx, y: a.y + dy });
  const anchor = (a: Anchor): Anchor => (a.kind === "point" ? { kind: "point", x: a.x + dx, y: a.y + dy } : a.kind === "gap" ? { kind: "gap", a: id.get(a.a)!, b: id.get(a.b)! } : { kind: a.kind, id: id.get(a.id)! });
  for (const c of src.curves) dst.curves.push({ ...c, id: newId(dst), from: anchor(c.from), to: anchor(c.to) });
  dst.highlights ??= [];
  for (const h of src.highlights ?? []) dst.highlights.push({ ...h, id: newId(dst), atoms: h.atoms.map((x) => id.get(x)!), bonds: h.bonds.map((x) => id.get(x)!) });
  return src.atoms.map((a) => id.get(a.id)!);
}
