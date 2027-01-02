// What Check drawing reports besides errors: the molecule can exist, but the drawing can be misread.
import type { Atom, Bond } from "./types";
import type { Index } from "./doc";
import { condensed, turnedRound } from "../chem/condensed";
import { isElement } from "./elements";
import { isMetal, wedgeOnFlat } from "./sense";

export interface Note { atoms: number[]; message: string }

const DEG = 180 / Math.PI;
const skip = (a: Atom) => !!a.noCheck || a.el === "*" || !!a.stub;
const drawn = (b: Bond) => b.style !== "hbond" && b.style !== "dative" && b.style !== "dashed" && b.order !== 0;
/** Direction from one atom to another, 0 to 360. */
const way = (a: Atom, b: Atom) => (Math.atan2(b.y - a.y, b.x - a.x) * DEG + 360) % 360;
const between = (p: number, q: number) => { const d = Math.abs(p - q) % 360; return Math.min(d, 360 - d); };

/** Wedges on one centre that contradict each other or look like another geometry (IUPAC 2006, ST-1.1 and ST-1.2). */
function wedges(idx: Index, a: Atom): string | null {
  const bonds = (idx.adj.get(a.id) ?? []).filter(drawn);
  if (isMetal(a.el) || bonds.length < 3 || bonds.length > 4 || bonds.some((b) => b.order !== 1)) return null;
  const list = bonds.map((b) => ({ at: way(a, idx.other(b, a.id)), up: b.a === a.id ? (b.style === "wedge" ? 1 : b.style === "hash" ? -1 : 0) : 0 })).sort((x, y) => x.at - y.at);
  const up = list.filter((x) => x.up > 0).length, down = list.filter((x) => x.up < 0).length;
  if (!up && !down) return null;
  const n = list.length;
  if (up === n || down === n || up === 3 || down === 3) return "has too many wedges of the same kind, which can't all point the same way. Use one wedge, or one wedge and one hash.";
  if (n === 4) {
    if (up === 2 && down === 2) return "has two wedges and two hashes, which reads as square planar. Use one wedge and one hash.";
    for (const i of [0, 1]) {
      if (list[i].up * list[i + 2].up < 0) return "has a wedge and a hash on opposite sides, so its configuration can't be read. Put them next to each other.";
    }
    return null;
  }
  const plain = list.filter((x) => !x.up), w = list.find((x) => x.up)!;
  if (plain.length !== 2) return null;
  const gap = between(plain[0].at, plain[1].at);
  if (gap > 175) return "is drawn T-shaped, so its wedge doesn't show a configuration. Bend the two plain bonds away from the wedge.";
  if (Math.abs(between(plain[0].at, w.at) + between(plain[1].at, w.at) - gap) < 1) return "has its wedge in the narrow side between the two plain bonds, which can be read either way. Move the wedge to the other side.";
  return null;
}

/** An angle that says something else about the atom than its bonds do. */
function angle(idx: Index, a: Atom): string | null {
  const bonds = (idx.adj.get(a.id) ?? []).filter((b) => b.style !== "hbond");
  if (!["C", "N"].includes(a.el) || bonds.length !== 2 || !bonds.every(drawn)) return null;
  const [p, q] = bonds.map((b) => idx.other(b, a.id));
  if (isMetal(p.el) || isMetal(q.el) || bonds.some((b) => idx.smallestRing(b, 12))) return null;
  const t = between(way(a, p), way(a, q)), orders = bonds.map((b) => b.order).sort().join();
  const sp = orders === "1,3" || orders === "2,2";
  if (sp && t < 165) return `is linear (${orders === "1,3" ? "triple bond" : "two double bonds"}), but its bonds are drawn bent.`;
  if (!sp && t > 172 && (orders === "1,1" || orders === "1,2")) return `has its two bonds in a straight line, so it looks like ${a.el === "C" && orders === "1,1" ? "one long bond" : "a linear atom"}. Draw them at about 120°.`;
  return null;
}

/** Sodium or potassium joined by a covalent line to an atom that should carry the − charge. */
function saltBond(idx: Index, a: Atom): string | null {
  if (!["Na", "K", "Rb", "Cs"].includes(a.el) || a.charge) return null;
  const o = idx.neighbors(a.id).find((n) => ["O", "N", "S", "F", "Cl", "Br", "I"].includes(n.el) && !n.charge && idx.bondBetween(a.id, n.id)!.style === "plain");
  return o ? `is joined to ${o.el} by a covalent bond. The salt is ionic: draw ${a.el}+ and ${o.el}− apart.` : null;
}

/** Looks like a formula but isn't one mechdraw knows, so it counts as plain text. */
const LIKE_FORMULA = /^(?=.*(?:\d|[a-z]{2}))(?:[A-Z][a-z]?|[()\d]|me|et|ph|bu)+[+-]?$/;

export function drawingNotes(idx: Index, only?: Set<number>): Note[] {
  const out: Note[] = [], atoms = idx.doc.atoms.filter((a) => !only || only.has(a.id));
  for (const a of atoms) {
    if (a.el === "*" && a.label && !a.stub && idx.adj.get(a.id)?.length && LIKE_FORMULA.test(a.label) && a.label.match(/[A-Z][a-z]?/g)!.every(isElement))
      out.push({ atoms: [a.id], message: condensed(a.label) || turnedRound(a.label) ? `“${a.label}” is still plain text. Type it again to make it a real group.` : `“${a.label}” is not a group mechdraw knows, so it counts as text: the formula and mass leave it out.` });
    if (skip(a) || a.label) continue;
    const flat = wedgeOnFlat(idx, a);
    if (flat) out.push({ atoms: [a.id], message: flat });
    const m = wedges(idx, a) ?? angle(idx, a) ?? saltBond(idx, a);
    if (m) out.push({ atoms: [a.id], message: `${a.el} ${m}` });
  }
  const frag = new Map<number, number>();
  idx.fragments().forEach((f, i) => { for (const id of f) frag.set(id, i); });
  const solid = idx.doc.bonds.filter((b) => b.style !== "hbond" && idx.atom.get(b.a) && idx.atom.get(b.b) && !idx.atom.get(b.a)!.stub && !idx.atom.get(b.b)!.stub && (!only || (only.has(b.a) && only.has(b.b))));
  // cages and clusters (morphine, Fe4S4) are drawn with their own ring atoms close to each other
  const ringed = new Set<number>();
  for (const b of solid) if (idx.smallestRing(b, 8)) ringed.add(b.a).add(b.b);
  const cage = (...ids: number[]) => ids.every((id) => ringed.has(id) && frag.get(id) === frag.get(ids[0]));
  // an atom on a bond it doesn't belong to, or on another atom, looks bonded to it
  const real = atoms.filter((a) => a.el !== "*" && !a.noCheck), said = new Set<number>();
  for (let i = 0; i < real.length; i++) for (let j = i + 1; j < real.length; j++) {
    const a = real[i], b = real[j];
    if (Math.abs(a.x - b.x) > 0.3 || Math.abs(a.y - b.y) > 0.3 || idx.bondBetween(a.id, b.id) || cage(a.id, b.id)) continue;
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    if (d < 0.3 && !(Math.abs(a.x - b.x) < 0.15 && Math.abs(a.y - b.y) < 0.15)) { said.add(a.id).add(b.id); out.push({ atoms: [a.id, b.id], message: `${a.el} and ${b.el} nearly touch without a bond between them. Move them apart or join them.` }); }
  }
  for (const a of real) {
    if (said.has(a.id)) continue;
    const b = solid.find((x) => {
      if (x.a === a.id || x.b === a.id || cage(a.id, x.a, x.b)) return false;
      const p = idx.atom.get(x.a)!, q = idx.atom.get(x.b)!, L = Math.hypot(q.x - p.x, q.y - p.y) || 1;
      const t = ((a.x - p.x) * (q.x - p.x) + (a.y - p.y) * (q.y - p.y)) / L, h = Math.abs((a.x - p.x) * (q.y - p.y) - (a.y - p.y) * (q.x - p.x)) / L;
      return h < 0.12 && t > 0.2 && t < L - 0.2;
    });
    if (b) out.push({ atoms: [a.id, b.a, b.b], message: `${a.el} sits on a bond it isn't part of, so it looks bonded there. Move it away.` });
  }
  // bonds of two molecules that cross; inside one molecule that is how bridged rings are drawn
  const pairs = new Set<string>();
  const side = (p: Atom, q: Atom, r: Atom) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  for (let i = 0; i < solid.length; i++) for (let j = i + 1; j < solid.length; j++) {
    const f = frag.get(solid[i].a)!, g = frag.get(solid[j].a)!, key = `${Math.min(f, g)} ${Math.max(f, g)}`;
    if (f === g || pairs.has(key)) continue;
    const [p, q, r, s] = [solid[i].a, solid[i].b, solid[j].a, solid[j].b].map((id) => idx.atom.get(id)!);
    if (side(p, q, r) * side(p, q, s) < 0 && side(r, s, p) * side(r, s, q) < 0) { pairs.add(key); out.push({ atoms: [p.id, q.id, r.id, s.id], message: "Two molecules are drawn across each other. Move one of them." }); }
  }
  return out;
}

/** One wedge on a tetrahedral carbon that is no stereocentre; `centres` are the atoms RDKit finds. */
export function idleWedges(idx: Index, centres: Set<number>, only?: Set<number>): Note[] {
  const out: Note[] = [];
  for (const f of idx.fragments()) {
    // what "R" stands for decides whether its neighbour is a stereocentre
    if (f.some((id) => { const a = idx.atom.get(id)!; return a.label || a.el === "*" || a.noCheck; })) continue;
    for (const id of f) {
      const bonds = (idx.adj.get(id) ?? []).filter((b) => b.style !== "hbond");
      const w = bonds.filter((b) => b.a === id && (b.style === "wedge" || b.style === "hash"));
      // a wedge with a hash is a tetrahedron drawn on purpose
      if (idx.atom.get(id)!.el !== "C" || w.length !== 1 || bonds.length < 2 || bonds.some((b) => b.order !== 1) || centres.has(id) || (only && !only.has(id))) continue;
      if (idx.neighbors(id).some((n) => isMetal(n.el))) continue;
      out.push({ atoms: [id], message: "C has a wedge but isn't a stereocentre, because two of its groups are the same. The wedge says nothing there." });
    }
  }
  return out;
}
