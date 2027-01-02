// Condensed formulas typed as labels (COOCH3, N(CH3)2, OCH2CH3, SO2NH2) read as real groups, attached by
// their first atom. Only formulas whose valences close exactly are read; anything else stays plain text.

/** Groups usable inside a formula, by name, as SMILES starting at their attachment atom. */
export const UNITS: Record<string, string> = {
  Me: "C", Et: "CC", Pr: "CCC", iPr: "C(C)C", nBu: "CCCC", Bu: "CCCC", tBu: "C(C)(C)C", Ph: "c1ccccc1", C6H5: "c1ccccc1", Bn: "Cc1ccccc1",
  Bz: "C(=O)c1ccccc1", Ac: "C(C)=O", Ts: "S(=O)(=O)c1ccc(C)cc1", Ms: "S(C)(=O)=O", Tf: "S(=O)(=O)C(F)(F)F", Boc: "C(=O)OC(C)(C)C",
  Cbz: "C(=O)OCc1ccccc1", Fmoc: "C(=O)OCC1c2ccccc2-c2ccccc12", TMS: "[Si](C)(C)C", TBS: "[Si](C)(C)C(C)(C)C",
};
const NAMES = Object.keys(UNITS).sort((a, b) => b.length - a.length);
const VALENCES: Record<string, number[]> = { C: [4], N: [3, 5], O: [2], S: [2, 4, 6], P: [3, 5], F: [1], Cl: [1], Br: [1], I: [1], Si: [4], B: [3], Se: [2, 4, 6] };

type Token =
  | { kind: "atom"; el: string; h: number; n: number }
  | { kind: "unit"; name: string; smiles: string; n: number }
  | { kind: "h"; n: number }
  | { kind: "group"; body: Token[]; n: number };
export interface Condensed {
  smiles: string;
  /** How it reads hanging off the left of its bond: COOCH3 → H3COOC. */
  rev: string;
}

/** `back`: the formula is written from the far end, so an H belongs to the atom after it. */
function tokenise(s: string, back = false): Token[] | null {
  let i = 0;
  const digits = () => { const m = /^\d*/.exec(s.slice(i))![0]; i += m.length; return m ? Number(m) : 1; };
  const read = (inside: boolean): Token[] | null => {
    const out: Token[] = [];
    while (i < s.length) {
      if (s[i] === ")") return inside ? out : null;
      if (s[i] === "(") {
        i++;
        const body = read(true);
        if (!body?.length || s[i] !== ")") return null;
        i++;
        out.push({ kind: "group", body, n: digits() });
        continue;
      }
      // an alkyl chain written out, CnH2n+1
      const alkyl = /^C(\d+)H(\d+)/.exec(s.slice(i));
      if (alkyl && +alkyl[2] === 2 * +alkyl[1] + 1 && +alkyl[1] > 1 && +alkyl[1] <= 30) {
        i += alkyl[0].length;
        out.push({ kind: "unit", name: alkyl[0], smiles: "C".repeat(+alkyl[1]), n: 1 });
        continue;
      }
      const name = NAMES.find((k) => s.startsWith(k, i));
      if (name) { i += name.length; out.push({ kind: "unit", name, smiles: UNITS[name], n: digits() }); continue; }
      if (s[i] === "H") { i++; out.push({ kind: "h", n: digits() }); continue; }
      const el = ["Cl", "Br", "Si", "Se", "C", "N", "O", "S", "P", "F", "I", "B"].find((e) => s.startsWith(e, i));
      if (!el) return null;
      i += el.length;
      if (!back && s[i] === "H") { i++; out.push({ kind: "atom", el, h: digits(), n: 1 }); }
      else out.push({ kind: "atom", el, h: 0, n: digits() });
    }
    return inside ? null : out;
  };
  const t = read(false);
  return t?.every((x) => x.n >= 1 && x.n <= 30) ? t : null;
}

const write = (t: Token, back: boolean): string => {
  const n = t.n > 1 ? String(t.n) : "";
  if (t.kind === "h") return "H" + n;
  if (t.kind === "unit") return t.name + n;
  if (t.kind === "group") return `(${(back ? [...t.body].reverse() : t.body).map((x) => write(x, back)).join("")})${n}`;
  const h = t.h ? "H" + (t.h > 1 ? t.h : "") : "";
  return back ? h + t.el + n : t.el + h + n;
};

/** A node to place: an atom, a named group, or a branch in brackets. */
type Item = { el: string; h: number; unit?: string; branch?: Item[] };
interface Node { el: string; h: number; unit?: string; free: number; charge: number; bonds: { to: number; order: number }[]; parent: number }

/** Brackets around a linker such as (CH2)3 continue the chain; others branch off. */
const linker = (body: Token[]) => body.every((t) => t.kind === "atom" && t.n === 1 && VALENCES[t.el][0] - t.h === 2);

function items(tokens: Token[]): { list: Item[]; loose: number } | null {
  const list: Item[] = [];
  let loose = 0;
  for (const t of tokens) {
    if (t.kind === "h") loose += t.n;
    else for (let k = 0; k < t.n; k++) {
      if (t.kind === "atom") list.push({ el: t.el, h: t.h });
      else if (t.kind === "unit") list.push({ el: "", h: 0, unit: t.smiles });
      else {
        const inner = items(t.body);
        if (!inner || !inner.list.length) return null;
        // hydrogens written apart inside brackets, as in (H3C)2, were turned round before
        if (inner.loose) return null;
        if (linker(t.body)) list.push(...inner.list);
        else list.push({ el: "", h: 0, branch: inner.list });
      }
      if (list.length > 60) return null;
    }
  }
  return { list, loose };
}

/** Join the atoms in writing order so that every valence is used; the first keeps one for the attachment. */
function build(list: Item[], loose: number, charge: number): Node[] | null {
  const flat: (Item & { first?: boolean })[] = [];
  // a branch is laid out right after the atom before it, and has to be complete on its own
  const closes: { from: number; to: number }[] = [];
  const lay = (x: Item[]) => {
    for (const it of x) {
      if (!it.branch) { flat.push(it); continue; }
      const from = flat.length;
      lay(it.branch);
      closes.push({ from, to: flat.length });
    }
  };
  lay(list);
  if (!flat.length || flat[0].unit) return null;
  // oxygens written after S or P without an H are double bonds to it (SOCH3 is a sulfoxide)
  const variable = flat.map((a, i) => {
    if (a.unit) return [1];
    const all = VALENCES[a.el];
    if (a.el !== "S" && a.el !== "P") return all;
    let oxo = 0;
    while (flat[i + 1 + oxo]?.el === "O" && !flat[i + 1 + oxo].h) oxo++;
    const least = Math.min(all[0] + 2 * oxo, all[all.length - 1]);
    return all.filter((v) => v >= least);
  });
  let budget = 20000;
  const nodes: Node[] = [];
  const solve = (i: number, val: number[]): boolean => {
    if (--budget < 0) return false;
    // a finished branch leaves nothing open
    for (const c of closes) if (c.to === i) for (let k = c.from; k < c.to; k++) if (nodes[k].free) {
      // hydrogens and charges written apart can still fill it
      if (!loose && !charge) return false;
    }
    if (i === flat.length) {
      let open = 0;
      for (const n of nodes) open += n.free;
      if (charge < 0) return open === loose - charge && nodes.filter((n) => n.el === "O" || n.el === "S").reduce((s, n) => s + n.free, 0) >= -charge;
      return open === loose;
    }
    const a = flat[i], open = val[i] - (a.unit ? 0 : a.h) - (i === 0 ? 1 : 0);
    if (open < (i === 0 ? 0 : 1)) return false;
    if (i === 0) {
      nodes.push({ el: a.el, h: a.h, unit: a.unit, free: open, charge: 0, bonds: [], parent: -1 });
      if (solve(1, val)) return true;
      nodes.pop();
      return false;
    }
    const inBranch = closes.find((c) => c.from === i);
    for (let p = i - 1; p >= 0; p--) {
      // nothing outside a branch joins its inside
      if (closes.some((c) => p >= c.from && p < c.to && !(i >= c.from && i < c.to))) continue;
      const max = Math.min(3, nodes[p].free, open, a.el === "O" || a.el === "S" ? 2 : 3);
      for (let order = inBranch && open > 2 ? 1 : max; order >= 1; order--) {
        nodes[p].free -= order;
        nodes.push({ el: a.el, h: a.h, unit: a.unit, free: open - order, charge: 0, bonds: [], parent: p });
        nodes[i].bonds.push({ to: p, order });
        if (solve(i + 1, val)) return true;
        nodes.pop();
        nodes[p].free += order;
      }
    }
    return false;
  };
  // smallest valences first: S is 2 before 4 or 6
  let combos: number[][] = [[]];
  for (const v of variable) {
    combos = combos.flatMap((c) => v.map((x) => [...c, x]));
    if (combos.length > 256) return null;
  }
  combos.sort((p, q) => p.reduce((s, x) => s + x, 0) - q.reduce((s, x) => s + x, 0));
  for (const val of combos) {
    // cheap test first: in a tree, what is left after H, the attachment and charges is twice the bond orders
    const open = val.reduce((s, v, i) => s + v - (flat[i].unit ? 0 : flat[i].h), 0) - 1 - loose + Math.min(charge, 0) + (charge > 0 ? 1 : 0);
    if (open % 2 || open < 2 * (flat.length - 1)) continue;
    if (charge > 0) {
      // the charge sits on a nitrogen, which then takes four bonds
      for (let k = 0; k < flat.length; k++) {
        if (flat[k].el !== "N" || val[k] !== 3) continue;
        nodes.length = 0; budget = 20000;
        if (solve(0, val.map((x, j) => (j === k ? 4 : x)))) { nodes[k].charge = 1; return nodes; }
      }
      continue;
    }
    nodes.length = 0; budget = 20000;
    if (!solve(0, val)) continue;
    // five-bonded N only as a nitro group, written N+ and O−
    let ok = true;
    flat.forEach((a, k) => {
      if (a.el !== "N" || val[k] !== 5) return;
      const oxo = nodes.map((n, j) => ({ n, j })).filter(({ n, j }) => n.el === "O" && !n.free && n.bonds.some((b) => b.order === 2 && (j === k ? false : b.to === k)));
      if (oxo.length !== 2) { ok = false; return; }
      oxo[0].n.bonds[0].order = 1;
      oxo[0].n.charge = -1;
      nodes[k].charge = 1;
    });
    if (ok) return nodes;
  }
  return null;
}

function toSmiles(nodes: Node[], loose: number, charge: number): string {
  let h = loose, minus = -Math.min(charge, 0);
  for (const n of nodes) {
    if (n.el === "O" || n.el === "S") while (n.free && minus) { n.free--; n.charge--; minus--; }
    const k = Math.min(n.free, h);
    n.h += k; n.free -= k; h -= k;
  }
  const emit = (i: number): string => {
    const n = nodes[i];
    const own = n.unit ?? `[${n.el}${n.h ? "H" + (n.h > 1 ? n.h : "") : ""}${n.charge > 0 ? "+" : n.charge < 0 ? "-" : ""}]`;
    const kids = nodes.map((c, j) => ({ c, j })).filter(({ c }) => c.parent === i).map(({ c, j }) => (["", "", "=", "#"][c.bonds[0].order]) + emit(j));
    return own + kids.map((k, j) => (j < kids.length - 1 ? `(${k})` : k)).join("");
  };
  return "*" + emit(0);
}

const cache = new Map<string, Condensed | null>();

/** The group a condensed formula stands for, or null when it isn't one. */
export function condensed(label: string): Condensed | null {
  let hit = cache.get(label);
  if (hit !== undefined) return hit;
  hit = read(label);
  if (cache.size > 2000) cache.clear();
  cache.set(label, hit);
  return hit;
}

const CHARGE = /(?:\^\{?([+\-−])\}?|([+\-−]))$/;

function read(label: string): Condensed | null {
  const q = CHARGE.exec(label), charge = q ? ((q[1] ?? q[2]) === "+" ? 1 : -1) : 0;
  const body = q ? label.slice(0, q.index) : label;
  // letters alone (PO, NBS, OPP) are more often names than formulas
  if (body.length > 60 || !(/[\dH(]|Cl|Br|^(NCO|NCS|OCN|SCN)$/.test(body) || NAMES.some((k) => body.includes(k)))) return null;
  const t = tokenise(body);
  if (!t || (t.length < 2 && t[0]?.kind !== "group")) return null;
  // hydrogens written apart come last (CO2H); in front of their atom the formula is written from the far end
  if (t.some((y, i) => y.kind === "h" && t.slice(i).some((z) => z.kind !== "h"))) return null;
  const x = items(t);
  if (!x) return null;
  const nodes = build(x.list, x.loose, charge);
  if (!nodes) return null;
  return { smiles: toSmiles(nodes, x.loose, charge), rev: (charge ? (charge > 0 ? "+" : "−") : "") + [...t].reverse().map((y) => write(y, true)).join("") };
}

const turn = (list: Token[]): Token[] => [...list].reverse().map((x) => (x.kind === "group" ? { ...x, body: turn(x.body) } : x));

/** "H3" + "C" read backwards is C, H3: give each such H back to its atom. */
const joinH = (list: Token[]): Token[] => {
  const out: Token[] = [];
  for (let i = 0; i < list.length; i++) {
    let x = list[i];
    const next = list[i + 1];
    if (x.kind === "group") x = { ...x, body: joinH(x.body) };
    if (x.kind === "atom" && !x.h && x.n === 1 && next?.kind === "h") { x = { kind: "atom", el: x.el, h: next.n, n: x.n }; i++; }
    out.push(x);
  }
  return out;
};

/** A formula typed from its far end (H3CO, CH3O, HOOC): the same group written forwards, or null. */
export function turnedRound(label: string): string | null {
  const q = /^([+\-−])/.exec(label), body = q ? label.slice(1) : label;
  // H after its atom (CH3O) or before it (H3CO)
  for (const back of /^\(*H/.test(body) ? [true, false] : [false, true]) {
    const t = tokenise(body, back);
    if (!t) continue;
    const turned = back ? joinH(turn(t)) : turn(t);
    const fwd = turned.map((x) => write(x, false)).join("") + (q?.[1] ?? "");
    if (condensed(fwd)) return fwd;
  }
  return null;
}
