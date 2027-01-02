import { renumber } from "../model/compounds";
import { conditionBoxes } from "../render/conditions";
import { arcCaption } from "../render/arctext";
import { forkPaths } from "../render/branches";
import { outlineDistance, outlineOf, setOutline } from "../render/pocket";
import { SHAPE, shapeSVG } from "../render/shapes";
import { fontFamily } from "../render/text";
import { mul, project, rotX, rotY } from "../render/model3d";
import type { Anchor, Arc, Arrow, Atom, Bond, BondOrder, BondStyle, CurvedArrow, Doc, Model3D, TextBox } from "../model/types";
import { anchorPoint, arcDistance, arcPoint, curveDistance, curveGeom, curveMid, defaultBend, endsOnH, gapNear, inBonds, repairArc, type LabelBox } from "../render/curves";
import { insertResidue, type Residue } from "../chem/residues";
import { mergeInto } from "../model/merge";
import { contentsOf, isEmpty, slotBoxes, type SlotBox } from "../mechanism/slots";
import { Index, addAtom, addBond, clone, emptyDoc, mergeAtoms, removeAtoms, removeBonds, newId, medianBondLength } from "../model/doc";
import { validate } from "../model/valence";
import { renderDoc, stubLabelBounds, textBoxBounds, type Box } from "../render/svg";
import { angleOf, centroid, dist, freeDirection, polar, ringAt, ringOnEdge, segDist, snapAngle, zigzag, pointInPolygon, type Pt } from "../model/geometry";
import { interpretLabel } from "../chem/labels";
import { History } from "./history";
import { IS_MAC } from "../platform";

/** Size of the blank page, in bond lengths: A4 landscape at the ACS bond length (14.4 pt). */
const PAGE_W = 58, PAGE_H = 41;

export type Tool =
  | { kind: "select"; lasso?: boolean }
  /** Tilt the selected drawing in 3D: drag sideways to turn it about the vertical axis, up/down about the horizontal. */
  | { kind: "tilt3d" }
  | { kind: "bond"; order: BondOrder; style: BondStyle }
  | { kind: "chain" }
  | { kind: "ring"; n: number; aromatic: boolean; mark?: "circle" | "dashed" }
  | { kind: "text" }
  | { kind: "atom"; el: string }
  | { kind: "erase" }
  | { kind: "charge"; d: 1 | -1 }
  | { kind: "lonepair" }
  | { kind: "radical" }
  | { kind: "arrow"; type: Arrow["kind"]; shape?: string; side?: Arrow["side"] }
  | { kind: "curved"; head: "full" | "half" }
  | { kind: "residue"; r: Residue }
  /** A fixed drawing (e.g. a cyclohexane chair): atom offsets from its centre, in bond units. */
  | { kind: "template"; name: string; pts: [number, number][]; bonds: [number, number][] }
  /** A functional group label (CH3, OMe, CO2H…): replaces an end atom or grows from an atom. */
  | { kind: "group"; label: string };

const otherEnd = (b: Bond, id: number) => (b.a === id ? b.b : b.a);

export type Hit =
  /** h: on the H of its label; only curved arrows ask */
  | { kind: "atom"; id: number; h?: true }
  | { kind: "bond"; id: number }
  | { kind: "text"; id: number }
  | { kind: "arrow"; id: number; end?: 1 | 2 }
  | { kind: "curve"; id: number; part?: "cp" | 1 | 2 }
  | { kind: "arc"; id: number }
  | { kind: "handle"; h: "nw" | "ne" | "sw" | "se" | "rot" }
  | null;

interface Selection {
  atoms: Set<number>;
  bonds: Set<number>;
  texts: Set<number>;
  arrows: Set<number>;
  curves: Set<number>;
  arcs: Set<number>;
}

type Drag =
  | { kind: "bond"; from: number | null; start: Pt; cur: Pt; moved: boolean }
  | { kind: "bondclick"; bond: number; start: Pt; moved: boolean }
  | { kind: "chain"; from: number | null; start: Pt; cur: Pt }
  | { kind: "ring"; hit: Hit; start: Pt; cur: Pt; moved: boolean }
  | { kind: "arrow"; start: Pt; cur: Pt; moved: boolean }
  | { kind: "box"; start: Pt; cur: Pt; lasso: Pt[] | null; additive: boolean }
  | { kind: "move"; start: Pt; moved: boolean; orig: Doc; clickHit: Hit; shift: boolean }
  | { kind: "arrowEnd"; id: number; end: 1 | 2; orig: Doc }
  | { kind: "tilt"; id: number; sx: number; sy: number; rot: number[]; orig: Doc; moved: boolean }
  | { kind: "scale"; anchor: Pt; start: Pt; orig: Doc }
  | { kind: "rotate"; centre: Pt; start: Pt; orig: Doc }
  | { kind: "tilt3d"; centre: Pt; sx: number; sy: number; orig: Doc }
  | { kind: "erase" }
  | { kind: "pan"; sx: number; sy: number; vx: number; vy: number }
  | { kind: "curve"; from: Anchor; start: Pt; cur: Pt; moved: boolean }
  | { kind: "curveCp"; id: number; orig: Doc }
  | { kind: "curveEnd"; id: number; end: 1 | 2; orig: Doc }
  | { kind: "residue"; start: Pt; cur: Pt; moved: boolean };

/** Middle of an arrow's path: a point of it, or halfway along a straight one. */
const midOf = (path: Pt[]): Pt => (path.length === 2 ? { x: (path[0].x + path[1].x) / 2, y: (path[0].y + path[1].y) / 2 } : path[path.length >> 1]);

const PREFS_KEY = "mechdraw.prefs";

/**
 * The drawing editor: owns the document, selection, tools and undo, and draws into an <svg>.
 * DOM panels (toolbar, menus, dialogs) live in ui.ts and talk to it through its public methods.
 */
export class Editor {
  doc: Doc = emptyDoc();
  idx = new Index(this.doc);
  problems = new Map<number, string>();
  /** problems found by RDKit (set asynchronously after each change) */
  chemIssues = new Map<number, string>();
  sel: Selection = { atoms: new Set(), bonds: new Set(), texts: new Set(), arrows: new Set(), curves: new Set(), arcs: new Set() };
  tool: Tool = { kind: "bond", order: 1, style: "plain" };
  hover: Hit = null;
  drag: Drag | null = null;
  history = new History();
  dirty = false;
  /** screen pixels per point */
  zoom = 2.5;
  /** models being animated between 2D (0) and 3D (1) */
  morph = new Map<number, number>();
  /** the paper sheet behind the drawing, in document units; grows with the drawing */
  page: { x0: number; y0: number; x1: number; y1: number } | null = null;
  /** top-left of the view, in points */
  vx = -80;
  vy = -60;
  /** When resizing a selection, scale line widths and text too ("as a picture"). */
  scaleAsPicture = false;
  /** Colour for new reaction and curved arrows (undefined = black). */
  arrowColor: string | undefined = undefined;
  /** Called after every change of document, selection or view. */
  onChange: (what: "doc" | "sel" | "view" | "tool" | "check") => void = () => {};
  onContextMenu: (hit: Hit, e: MouseEvent) => void = () => {};
  onEditLabel: (atom: Atom) => void = () => {};
  onEditText: (t: TextBox, isNew: boolean) => void = () => {};
  /** An arrow was double-clicked: type its conditions. */
  onEditArrow: (id: number) => void = () => {};
  onEditArc: (id: number) => void = () => {};
  /** A space of a catalytic cycle was clicked, to draw in it. */
  onSlot: (arcId: number) => void = () => {};
  /** Steps that don't add up, marked on their arrows; `n` is the number shown. */
  stepMarks: { n: number; path: Pt[]; title: string }[] = [];
  onStepMark: (i: number, at: { x: number; y: number }) => void = () => {};
  /** While drawing in a space: its size, shown as a frame around the origin. */
  frame: { w: number; h: number } | null = null;
  status: (msg: string) => void = () => {};
  private slots: (SlotBox & { empty: boolean })[] = [];
  private hoverSlot = -1;
  private clipboard: Doc | null = null;
  private pasteCount = 0;
  private spaceDown = false;
  private lastPointer: Pt = { x: 0, y: 0 };
  private lastDown = { t: 0, x: 0, y: 0 };

  constructor(public svg: SVGSVGElement) {
    try {
      const p = JSON.parse(localStorage.getItem(PREFS_KEY) || "{}");
      if (typeof p.scaleAsPicture === "boolean") this.scaleAsPicture = p.scaleAsPicture;
      if (typeof p.arrowColor === "string") this.arrowColor = p.arrowColor;
    } catch { /* defaults */ }
    this.attach();
    this.layout();
    this.render();
  }

  get L() {
    return this.doc.style.bondLength;
  }

  // ---------- document changes ----------

  /** Run a mutation as one undo step. */
  change(fn: (doc: Doc) => void): void {
    this.before = this.idx;
    this.history.push(this.doc);
    fn(this.doc);
    this.afterDocChange();
  }

  /** The drawing before the change in progress, to tell which molecule a deleted atom belonged to. */
  private before: Index | null = null;

  /** A number whose atom was deleted holds on to what is left of its molecule. */
  private reattachNumbers(): void {
    const old = this.before;
    this.before = null;
    if (!old) return;
    const now = new Set(this.doc.atoms.map((a) => a.id));
    for (const { cpd } of this.doc.texts) {
      if (cpd?.atom === undefined || now.has(cpd.atom) || !old.atom.has(cpd.atom)) continue;
      cpd.atom = old.fragmentOf(cpd.atom).find((id) => now.has(id)) ?? cpd.atom;
    }
  }

  private mergeProblems(): void {
    this.problems = validate(this.idx);
    for (const [id, m] of this.chemIssues) if (this.idx.atom.has(id) && !this.problems.has(id)) this.problems.set(id, m);
  }

  /** Show problems found by the chemistry check (RDKit), next to the valence ones. */
  setChemIssues(m: Map<number, string>): void {
    this.chemIssues = m;
    this.mergeProblems();
    this.render();
    this.onChange("check");
  }

  afterDocChange(): void {
    this.doc.curves ??= [];
    this.doc.arcs ??= [];
    this.dropOrphanCurves(this.doc);
    this.reattachNumbers();
    renumber(this.doc);
    this.idx = new Index(this.doc);
    if (this.doc.models?.length) {
      for (const m of this.doc.models) m.atoms = m.atoms.filter((id) => this.idx.atom.has(id));
      this.doc.models = this.doc.models.filter((m) => m.atoms.length);
    }
    this.slots = slotBoxes(this.doc).map((b) => ({ ...b, empty: isEmpty(contentsOf(this.doc, this.idx, b)) }));
    this.mergeProblems();
    this.pruneSelection();
    this.dirty = true;
    this.render();
    this.onChange("doc");
  }

  /** Called when another document replaces this one (new, open, script), before it does. */
  onReplace: () => void = () => {};

  setDoc(doc: Doc, keepHistory = false): void {
    this.onReplace();
    this.frame = null;
    this.stepMarks = [];
    if (!keepHistory) this.page = null;
    if (keepHistory) this.history.push(this.doc);
    else this.history.clear();
    this.doc = doc;
    doc.arcs?.forEach(repairArc);
    this.clearSelection(false);
    this.afterDocChange();
    this.dirty = keepHistory;
  }

  undo(): void {
    const d = this.history.undo(this.doc);
    if (d) {
      this.doc = d;
      this.afterDocChange();
    }
  }
  redo(): void {
    const d = this.history.redo(this.doc);
    if (d) {
      this.doc = d;
      this.afterDocChange();
    }
  }

  setTool(t: Tool): void {
    this.tool = t;
    this.drag = null;
    this.render();
    this.onChange("tool");
  }

  savePrefs(): void {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ scaleAsPicture: this.scaleAsPicture, arrowColor: this.arrowColor }));
  }

  // ---------- selection ----------

  clearSelection(notify = true): void {
    this.sel = { atoms: new Set(), bonds: new Set(), texts: new Set(), arrows: new Set(), curves: new Set(), arcs: new Set() };
    if (notify) {
      this.render();
      this.onChange("sel");
    }
  }

  private pruneSelection(): void {
    const s = this.sel;
    for (const id of s.atoms) if (!this.idx.atom.has(id)) s.atoms.delete(id);
    for (const id of s.bonds) if (!this.idx.bond.has(id)) s.bonds.delete(id);
    const t = new Set(this.doc.texts.map((x) => x.id)), a = new Set(this.doc.arrows.map((x) => x.id));
    for (const id of s.texts) if (!t.has(id)) s.texts.delete(id);
    for (const id of s.arrows) if (!a.has(id)) s.arrows.delete(id);
    const cv = new Set(this.doc.curves.map((x) => x.id)), ac = new Set(this.doc.arcs.map((x) => x.id));
    for (const id of s.curves) if (!cv.has(id)) s.curves.delete(id);
    for (const id of s.arcs) if (!ac.has(id)) s.arcs.delete(id);
  }

  get hasSelection(): boolean {
    const s = this.sel;
    return s.atoms.size + s.bonds.size + s.texts.size + s.arrows.size + s.curves.size + s.arcs.size > 0;
  }

  /** Atoms in the selection, including the ends of selected bonds. */
  selectedAtomIds(): Set<number> {
    const out = new Set(this.sel.atoms);
    for (const id of this.sel.bonds) {
      const b = this.idx.bond.get(id);
      if (b) { out.add(b.a); out.add(b.b); }
    }
    return out;
  }

  selectAll(): void {
    this.sel = {
      atoms: new Set(this.doc.atoms.map((a) => a.id)),
      bonds: new Set(this.doc.bonds.map((b) => b.id)),
      texts: new Set(this.doc.texts.map((t) => t.id)),
      arrows: new Set(this.doc.arrows.map((a) => a.id)),
      curves: new Set(this.doc.curves.map((a) => a.id)),
      arcs: new Set(this.doc.arcs.map((a) => a.id)),
    };
    this.render();
    this.onChange("sel");
  }

  selectFragment(atomId: number, add = false): void {
    if (!add) this.clearSelection(false);
    const frag = new Set(this.idx.fragmentOf(atomId));
    for (const id of frag) this.sel.atoms.add(id);
    for (const b of this.doc.bonds) if (frag.has(b.a) && frag.has(b.b)) this.sel.bonds.add(b.id);
    this.render();
    this.onChange("sel");
  }

  private selectBondsBetweenSelectedAtoms(): void {
    for (const b of this.doc.bonds) if (this.sel.atoms.has(b.a) && this.sel.atoms.has(b.b)) this.sel.bonds.add(b.id);
  }

  /** Bounds of the selection in bond units. */
  selectionBounds(): Box | null {
    const pts: Pt[] = [];
    for (const id of this.selectedAtomIds()) {
      const a = this.idx.atom.get(id);
      if (a) pts.push(a);
    }
    for (const t of this.doc.texts) if (this.sel.texts.has(t.id)) {
      const b = textBoxBounds(this.doc, t);
      pts.push({ x: b.x0 / this.L, y: b.y0 / this.L }, { x: b.x1 / this.L, y: b.y1 / this.L });
    }
    for (const a of this.doc.arrows) if (this.sel.arrows.has(a.id)) pts.push({ x: a.x1, y: a.y1 }, { x: a.x2, y: a.y2 });
    for (const k of this.doc.curves) if (this.sel.curves.has(k.id)) {
      const g = this.curve(k);
      if (g) pts.push(g.p0, g.p3, curveMid(g));
    }
    for (const a of this.doc.arcs) if (this.sel.arcs.has(a.id)) pts.push(arcPoint(a, a.a0), arcPoint(a, a.a1), arcPoint(a, (a.a0 + a.a1) / 2));
    if (pts.length < 2) return null;
    const pad = 0.35;
    return {
      x0: Math.min(...pts.map((p) => p.x)) - pad, y0: Math.min(...pts.map((p) => p.y)) - pad,
      x1: Math.max(...pts.map((p) => p.x)) + pad, y1: Math.max(...pts.map((p) => p.y)) + pad,
    };
  }

  deleteSelection(): void {
    if (!this.hasSelection) return;
    const atoms = new Set(this.sel.atoms), bonds = new Set(this.sel.bonds), texts = new Set(this.sel.texts), arrows = new Set(this.sel.arrows);
    const curves = new Set(this.sel.curves), arcs = new Set(this.sel.arcs);
    this.change((d) => {
      removeBonds(d, bonds, false);
      removeAtoms(d, atoms);
      d.texts = d.texts.filter((t) => !texts.has(t.id));
      d.arrows = d.arrows.filter((a) => !arrows.has(a.id));
      d.curves = d.curves.filter((a) => !curves.has(a.id));
      d.arcs = d.arcs.filter((a) => !arcs.has(a.id));
      this.dropOrphanCurves(d);
    });
    this.clearSelection();
  }

  /** A document holding only the selection (for exporting part of a drawing). */
  selectionDoc(): Doc {
    const ids = this.selectedAtomIds();
    const all = (xs: number[]) => xs.length > 0 && xs.every((x) => ids.has(x));
    const d = this.doc;
    return {
      ...clone(d),
      atoms: clone(d.atoms.filter((a) => ids.has(a.id))),
      bonds: clone(d.bonds.filter((b) => ids.has(b.a) && ids.has(b.b))),
      texts: clone(d.texts.filter((t) => this.sel.texts.has(t.id) || (t.cpd?.atom !== undefined && ids.has(t.cpd.atom)))),
      arrows: clone(d.arrows.filter((a) => this.sel.arrows.has(a.id))),
      curves: clone(d.curves.filter((k) => this.sel.curves.has(k.id) || (this.anchorIn(k.from, ids) && this.anchorIn(k.to, ids)))).map((k) => ({
        ...k,
        from: this.anchorIn(k.from, ids) ? k.from : this.toPoint(k.from),
        to: this.anchorIn(k.to, ids) ? k.to : this.toPoint(k.to),
      })),
      arcs: clone(d.arcs.filter((a) => this.sel.arcs.has(a.id))),
      fills: d.fills && clone(d.fills.filter((f) => all(f.atoms))),
      rings: d.rings && clone(d.rings.filter((r) => all(r.atoms))),
      highlights: d.highlights && clone(d.highlights.filter((h) => all(h.atoms))).map((h) => ({ ...h, bonds: h.bonds.filter((b) => this.sel.bonds.has(b) || (() => { const x = this.idx.bond.get(b); return !!x && ids.has(x.a) && ids.has(x.b); })()) })),
      models: d.models && clone(d.models.filter((m) => all(m.atoms))),
      stereo: d.stereo && { atoms: d.stereo.atoms.filter(([id]) => ids.has(id)), bonds: d.stereo.bonds.filter(([id]) => { const b = this.idx.bond.get(id); return !!b && ids.has(b.a) && ids.has(b.b); }) },
    };
  }

  /** Remember the selection for pasting, with its shading, ring marks and highlights. */
  copy(): void {
    this.clipboard = this.selectionDoc();
    this.pasteCount = 0;
  }

  /** Paste what was copied, offset so it doesn't sit on the original. */
  paste(): boolean {
    const c = this.clipboard;
    if (!c || !(c.atoms.length + c.texts.length + c.arrows.length + c.curves.length + c.arcs.length)) return false;
    const off = 1 + this.pasteCount++ * 0.5;
    this.insertDoc(c, off, off);
    return true;
  }

  /** Add a copy of another drawing, moved by (dx, dy), and select it. One undo step; `also` can add to it. */
  insertDoc(src: Doc, dx = 0, dy = 0, also?: (d: Doc) => void): void {
    this.change((d) => {
      this.clearSelection(false);
      mergeInto(d, src, dx, dy, this.sel);
      also?.(d);
    });
    this.onChange("sel");
  }

  /** Select atoms just added (after an import) so they can be moved straight away. */
  selectAtoms(ids: Iterable<number>): void {
    this.clearSelection(false);
    for (const id of ids) this.sel.atoms.add(id);
    this.selectBondsBetweenSelectedAtoms();
    this.render();
    this.onChange("sel");
  }

  /** Select one caption (e.g. after typing it) so the side panel shows its text settings. */
  selectText(id: number): void {
    this.clearSelection(false);
    this.sel.texts.add(id);
    this.render();
    this.onChange("sel");
  }

  nudge(dx: number, dy: number): void {
    if (!this.hasSelection) return;
    this.change(() => this.translateSelection(dx, dy));
  }

  /** Captions that move with the selection: the chosen ones, and the numbers of chosen molecules. */
  private movingTexts(): TextBox[] {
    const ids = this.selectedAtomIds();
    return this.doc.texts.filter((t) => this.sel.texts.has(t.id) || (t.cpd?.atom !== undefined && ids.has(t.cpd.atom)));
  }

  private translateSelection(dx: number, dy: number): void {
    for (const id of this.selectedAtomIds()) {
      const a = this.idx.atom.get(id)!;
      a.x += dx; a.y += dy;
    }
    for (const t of this.movingTexts()) { t.x += dx; t.y += dy; }
    for (const a of this.doc.arrows) if (this.sel.arrows.has(a.id)) { a.x1 += dx; a.y1 += dy; a.x2 += dx; a.y2 += dy; }
    for (const k of this.doc.curves) if (this.sel.curves.has(k.id)) {
      for (const e of [k.from, k.to]) if (e.kind === "point") { e.x += dx; e.y += dy; }
    }
    for (const a of this.doc.arcs) if (this.sel.arcs.has(a.id)) { a.x += dx; a.y += dy; }
  }

  private anchorIn(a: Anchor, atomIds: Set<number>): boolean {
    if (a.kind === "atom") return atomIds.has(a.id);
    if (a.kind === "gap") return atomIds.has(a.a) && atomIds.has(a.b);
    if (a.kind === "bond") {
      const b = this.idx.bond.get(a.id);
      return !!b && atomIds.has(b.a) && atomIds.has(b.b);
    }
    return false;
  }
  private toPoint(a: Anchor): Anchor {
    const p = anchorPoint(this.idx, a) ?? { x: 0, y: 0 };
    return { kind: "point", x: p.x, y: p.y };
  }
  /** Curved arrows whose atom or bond was deleted are removed with it. */
  private dropOrphanCurves(d: Doc): void {
    const atoms = new Set(d.atoms.map((a) => a.id)), bonds = new Set(d.bonds.map((b) => b.id));
    const ok = (a: Anchor) => a.kind === "point" || (a.kind === "gap" ? atoms.has(a.a) && atoms.has(a.b) : a.kind === "atom" ? atoms.has(a.id) : bonds.has(a.id));
    d.curves = d.curves.filter((k) => ok(k.from) && ok(k.to));
    // ring shading goes when any ring atom does; highlights just lose the deleted parts
    d.fills = (d.fills ?? []).filter((f) => f.atoms.every((id) => atoms.has(id)));
    // a delocalisation mark goes too once one of its bonds is set to single, double or triple
    const lx = d.rings?.length ? new Index(d) : null;
    const whole = (r: { atoms: number[]; span?: number[] }) => {
      const p = r.span ?? r.atoms;
      return p.every((id, i) => { const b = !r.span || i < p.length - 1 ? lx!.bondBetween(id, p[(i + 1) % p.length]) : null; return !b || b.style !== "plain" || b.order === 1.5; });
    };
    d.rings = (d.rings ?? []).filter((r) => {
      if (!r.atoms.every((id) => atoms.has(id))) return false;
      if (whole(r)) return true;
      const a = r.chargeAtom != null ? d.atoms.find((x) => x.id === r.chargeAtom) : null;
      if (a) delete a.hideCharge; // the charge shows on its atom again
      return false;
    });
    d.highlights = (d.highlights ?? [])
      .map((h) => ({ ...h, atoms: h.atoms.filter((id) => atoms.has(id)), bonds: h.bonds.filter((id) => bonds.has(id)) }))
      .filter((h) => h.atoms.length || h.bonds.length);
  }

  /** Flip the selection horizontally or vertically about its centre. */
  flip(axis: "h" | "v"): void {
    const b = this.selectionBounds();
    if (!b) return;
    const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
    this.change(() => {
      const fx = (x: number) => (axis === "h" ? 2 * cx - x : x), fy = (y: number) => (axis === "v" ? 2 * cy - y : y);
      for (const id of this.selectedAtomIds()) { const a = this.idx.atom.get(id)!; a.x = fx(a.x); a.y = fy(a.y); }
      for (const t of this.movingTexts()) { t.x = fx(t.x); t.y = axis === "v" && t.cpd ? t.y : fy(t.y); }
      for (const a of this.doc.arrows) if (this.sel.arrows.has(a.id)) { a.x1 = fx(a.x1); a.y1 = fy(a.y1); a.x2 = fx(a.x2); a.y2 = fy(a.y2); }
      const ids = this.selectedAtomIds();
      for (const k of this.doc.curves) if (this.sel.curves.has(k.id) || (this.anchorIn(k.from, ids) && this.anchorIn(k.to, ids))) {
        for (const e of [k.from, k.to]) if (e.kind === "point") { e.x = fx(e.x); e.y = fy(e.y); }
        if (axis === "h") k.cx = -k.cx; else k.cy = -k.cy;
      }
      for (const a of this.doc.arcs) if (this.sel.arcs.has(a.id)) {
        a.x = fx(a.x); a.y = fy(a.y);
        // mirrored arcs run the other way round
        const [a0, a1] = axis === "h" ? [Math.PI - a.a1, Math.PI - a.a0] : [-a.a1, -a.a0];
        // the space before the arc stays where it is, now after the other end
        if (a.slot) a.slot.back = -(a.a1 - a.a0) - a.slot.back;
        a.a0 = a0; a.a1 = a1;
      }
    });
  }

  /** Rescale the selected molecules so their median bond equals the style's bond length. */
  normaliseBondLength(): void {
    const ids = this.hasSelection ? this.selectedAtomIds() : new Set(this.doc.atoms.map((a) => a.id));
    const m = medianBondLength(this.doc, ids);
    if (!ids.size || Math.abs(m - 1) < 1e-3) return;
    const atoms = this.doc.atoms.filter((a) => ids.has(a.id));
    const cx = atoms.reduce((s, a) => s + a.x, 0) / atoms.length, cy = atoms.reduce((s, a) => s + a.y, 0) / atoms.length;
    this.change(() => {
      for (const a of atoms) { a.x = cx + (a.x - cx) / m; a.y = cy + (a.y - cy) / m; }
    });
  }

  // ---------- view ----------

  layout(): void {
    const r = this.svg.getBoundingClientRect();
    const w = Math.max(1, r.width), h = Math.max(1, r.height);
    this.svg.setAttribute("viewBox", `${this.vx} ${this.vy} ${w / this.zoom} ${h / this.zoom}`);
    // dot grid as a CSS background (one dot per bond length): far cheaper than an SVG pattern
    const step = this.L * this.zoom;
    const st = this.svg.style;
    st.backgroundSize = `${step}px ${step}px`;
    st.backgroundPosition = `${-this.vx * this.zoom - step / 2}px ${-this.vy * this.zoom - step / 2}px`;
  }

  setZoom(z: number, about?: { sx: number; sy: number }): void {
    z = Math.min(20, Math.max(0.25, z));
    const r = this.svg.getBoundingClientRect();
    const sx = about?.sx ?? r.width / 2, sy = about?.sy ?? r.height / 2;
    const px = this.vx + sx / this.zoom, py = this.vy + sy / this.zoom;
    this.zoom = z;
    this.vx = px - sx / z;
    this.vy = py - sy / z;
    this.layout();
    this.onChange("view");
  }

  fitView(): void {
    const r = { ...renderDoc(this.doc, this.idx).bbox };
    this.coverSlots(r);
    const box = this.svg.getBoundingClientRect();
    if (!this.frame && !this.doc.atoms.length && !this.doc.texts.length && !this.doc.arrows.length && !this.doc.curves.length && !this.doc.arcs.length) {
      // show the whole blank page
      const L = this.L;
      this.zoom = Math.min(2.5, Math.max(0.4, Math.min(box.width / (PAGE_W * L + 60), box.height / (PAGE_H * L + 60))));
      this.vx = -box.width / 2 / this.zoom;
      this.vy = -box.height / 2 / this.zoom;
    } else {
      const w = r.x1 - r.x0 + 40, h = r.y1 - r.y0 + 40;
      this.zoom = Math.min(6, Math.max(0.4, Math.min(box.width / w, box.height / h)));
      this.vx = (r.x0 + r.x1) / 2 - box.width / 2 / this.zoom;
      this.vy = (r.y0 + r.y1) / 2 - box.height / 2 / this.zoom;
    }
    this.layout();
    this.onChange("view");
  }

  /** Extend a box (in points) over the empty spaces of cycles, or the frame of the space being drawn in. */
  private coverSlots(b: { x0: number; y0: number; x1: number; y1: number }): void {
    const L = this.L, f = this.frame;
    const more = f ? [{ x0: -f.w / 2, y0: -f.h / 2, x1: f.w / 2, y1: f.h / 2 }] : this.slots.filter((s) => s.empty);
    for (const s of more) { b.x0 = Math.min(b.x0, s.x0 * L); b.y0 = Math.min(b.y0, s.y0 * L); b.x1 = Math.max(b.x1, s.x1 * L); b.y1 = Math.max(b.y1, s.y1 * L); }
  }

  /** The space of a cycle at a point: an empty one anywhere inside, a filled one only on its Edit button. */
  slotAt(p: Pt, anywhere = false): SlotBox | null {
    const s = this.slots.find((b) => p.x >= b.x0 && p.x <= b.x1 && p.y >= b.y0 && p.y <= b.y1);
    if (!s) return null;
    const k = 1 / (this.zoom * this.L);
    return anywhere || s.empty || (p.x > s.x1 - 46 * k && p.y < s.y0 + 22 * k) ? s : null;
  }

  emptySlot(doc: Doc, b: SlotBox): boolean {
    return isEmpty(contentsOf(doc, doc === this.doc ? this.idx : new Index(doc), b));
  }

  /** Where a step mark is on screen, scrolling to it first when it is out of view. */
  stepMarkPoint(i: number): { x: number; y: number } {
    const p = midOf(this.stepMarks[i].path), r = this.svg.getBoundingClientRect(), q = this.toClient(p);
    if (q.x < r.left + 20 || q.x > r.right - 20 || q.y < r.top + 20 || q.y > r.bottom - 20) {
      this.vx = p.x * this.L - r.width / 2 / this.zoom;
      this.vy = p.y * this.L - r.height / 2 / this.zoom;
      this.layout();
      this.onChange("view");
    }
    return this.toClient(p);
  }

  private stepMarkAt(p: Pt): number {
    const r = 13 / (this.zoom * this.L);
    return this.stepMarks.findIndex((m) => { const q = midOf(m.path); return Math.hypot(q.x - p.x, q.y - p.y) < r; });
  }

  /** Mouse event -> document coordinates (bond units). */
  toDoc(e: { clientX: number; clientY: number }): Pt {
    const r = this.svg.getBoundingClientRect();
    const px = this.vx + (e.clientX - r.left) / this.zoom, py = this.vy + (e.clientY - r.top) / this.zoom;
    return { x: px / this.L, y: py / this.L };
  }

  /** Document point -> client (screen) coordinates. */
  toClient(p: Pt): { x: number; y: number } {
    const r = this.svg.getBoundingClientRect();
    return { x: r.left + (p.x * this.L - this.vx) * this.zoom, y: r.top + (p.y * this.L - this.vy) * this.zoom };
  }

  // ---------- hit testing ----------

  /** Tolerance in bond units for roughly 7 screen pixels, never tighter than a quarter bond. */
  private tol(px = 7): number {
    return Math.max(0.12, px / (this.zoom * this.L));
  }

  hitTest(p: Pt, opts: { skipAtoms?: Set<number>; handles?: boolean; letters?: boolean } = {}): Hit {
    if (opts.handles && this.tool.kind === "select") {
      const b = this.selectionBounds();
      if (b && this.selectedAtomIds().size + this.sel.texts.size + this.sel.arrows.size + this.sel.curves.size + this.sel.arcs.size > 1) {
        const r = this.tol(6);
        const hs: [Exclude<Hit, null> & { kind: "handle" }, Pt][] = [
          [{ kind: "handle", h: "nw" }, { x: b.x0, y: b.y0 }], [{ kind: "handle", h: "ne" }, { x: b.x1, y: b.y0 }],
          [{ kind: "handle", h: "sw" }, { x: b.x0, y: b.y1 }], [{ kind: "handle", h: "se" }, { x: b.x1, y: b.y1 }],
          [{ kind: "handle", h: "rot" }, { x: (b.x0 + b.x1) / 2, y: b.y0 - this.tol(26) }],
        ];
        for (const [h, q] of hs) if (dist(p, q) < r) return h;
      }
    }
    // the H of a label such as OH is a place of its own for curved arrows
    if (opts.letters) for (const [id, box] of this.labelBoxes) {
      const h = opts.skipAtoms?.has(id) ? undefined : inBonds(box, this.L)!.h;
      if (h && p.x >= h.x0 && p.x <= h.x1 && p.y >= h.y0 - 0.05 && p.y <= h.y1 + 0.05) return { kind: "atom", id, h: true };
    }
    let best: Hit = null, bd = Infinity;
    const tA = this.tol(9);
    for (const a of this.doc.atoms) {
      if (opts.skipAtoms?.has(a.id)) continue;
      const d = dist(p, a);
      if (d < tA && d < bd) { bd = d; best = { kind: "atom", id: a.id }; }
    }
    if (best) return best;
    // a residue name drawn beyond its backbone stub picks the stub atom
    const lp = { x: p.x * this.L, y: p.y * this.L };
    for (const a of this.doc.atoms) {
      if (!a.stub || !a.label || opts.skipAtoms?.has(a.id)) continue;
      const b = stubLabelBounds(this.doc, this.idx, a);
      if (b && lp.x >= b.x0 - 2 && lp.x <= b.x1 + 2 && lp.y >= b.y0 - 2 && lp.y <= b.y1 + 2) return { kind: "atom", id: a.id };
    }
    const tB = this.tol(6);
    for (const b of this.doc.bonds) {
      const A = this.idx.atom.get(b.a), B = this.idx.atom.get(b.b);
      if (!A || !B) continue;
      if (opts.skipAtoms && (opts.skipAtoms.has(b.a) || opts.skipAtoms.has(b.b))) continue;
      const d = segDist(p, A, B);
      if (d < tB && d < bd) { bd = d; best = { kind: "bond", id: b.id }; }
    }
    if (best) return best;
    for (const a of this.doc.arrows) {
      const tE = this.tol(8);
      if (a.shape === "image" && !(this.sel.arrows.has(a.id) && this.sel.arrows.size === 1)) continue;
      if (dist(p, { x: a.x1, y: a.y1 }) < tE) return { kind: "arrow", id: a.id, end: 1 };
      if (dist(p, { x: a.x2, y: a.y2 }) < tE) return { kind: "arrow", id: a.id, end: 2 };
      if (a.shape === "image") continue; // behind everything: see below
      if (a.shape === "pocket") { if (outlineDistance(a, p) < this.tol(6)) return { kind: "arrow", id: a.id }; continue; }
      if (a.kind === "fork" && forkPaths(a).some((g) => curveDistance({ p0: g.split, c1: g.c1, c2: g.c2, p3: g.p3 } as Parameters<typeof curveDistance>[0], p) < this.tol(6))) return { kind: "arrow", id: a.id };
      if (conditionBoxes(this.doc.style, a).some((b) => lp.x >= b.x0 - 2 && lp.x <= b.x1 + 2 && lp.y >= b.y0 - 2 && lp.y <= b.y1 + 2)) return { kind: "arrow", id: a.id };
      if (a.kind === "shape") {
        const t = this.tol(5);
        if (p.x >= Math.min(a.x1, a.x2) - t && p.x <= Math.max(a.x1, a.x2) + t && p.y >= Math.min(a.y1, a.y2) - t && p.y <= Math.max(a.y1, a.y2) + t) return { kind: "arrow", id: a.id };
        continue;
      }
      if (segDist(p, { x: a.x1, y: a.y1 }, { x: a.x2, y: a.y2 }) < this.tol(6)) return { kind: "arrow", id: a.id };
    }
    for (const k of this.doc.curves) {
      const g = this.curve(k);
      if (!g) continue;
      if (this.sel.curves.has(k.id)) {
        if (dist(p, curveMid(g)) < this.tol(8)) return { kind: "curve", id: k.id, part: "cp" };
        if (dist(p, g.p0) < this.tol(7)) return { kind: "curve", id: k.id, part: 1 };
        if (dist(p, g.p3) < this.tol(7)) return { kind: "curve", id: k.id, part: 2 };
      }
      if (curveDistance(g, p) < this.tol(6)) return { kind: "curve", id: k.id };
    }
    for (const t of this.doc.texts) {
      const b = textBoxBounds(this.doc, t);
      const x = p.x * this.L, y = p.y * this.L;
      if (x >= b.x0 - 2 && x <= b.x1 + 2 && y >= b.y0 - 2 && y <= b.y1 + 2) return { kind: "text", id: t.id };
    }
    for (const a of this.doc.arcs) {
      const w = (a.w ?? this.doc.style.arrowWidth * 5) / this.L;
      const t = arcCaption(this.doc, a), tb = t && textBoxBounds(this.doc, t), x = p.x * this.L, y = p.y * this.L;
      if (tb && x >= tb.x0 - 3 && x <= tb.x1 + 3 && y >= tb.y0 - 3 && y <= tb.y1 + 3) return { kind: "arc", id: a.id };
      if (arcDistance(a, p) < Math.max(this.tol(6), w)) return { kind: "arc", id: a.id };
    }
    // pictures lie under the drawing, and only the select and erase tools take hold of them
    if (this.tool.kind === "select" || this.tool.kind === "erase") for (const a of [...this.doc.arrows].reverse()) {
      if (a.shape !== "image" || a.lock) continue;
      if (p.x >= Math.min(a.x1, a.x2) && p.x <= Math.max(a.x1, a.x2) && p.y >= Math.min(a.y1, a.y2) && p.y <= Math.max(a.y1, a.y2)) return { kind: "arrow", id: a.id };
    }
    return null;
  }

  // ---------- drawing operations ----------

  /**
   * A group label on an atom: an end atom (or a bare one) becomes the group; on an atom with
   * two or more bonds, or a stub, the group grows on a new bond. On empty space it stands alone.
   */
  placeGroup(h: Hit, p: Pt, label: string): void {
    const patch = interpretLabel(label);
    this.change((d) => {
      const grow = (from: Atom) => {
        const id = otherEnd(this.growBond(d, from), from.id);
        Object.assign(d.atoms.find((x) => x.id === id)!, patch);
      };
      if (h?.kind === "atom") {
        const a = d.atoms.find((x) => x.id === h.id)!;
        if (new Index(d).neighbors(a.id).length <= 1 && !a.stub) Object.assign(a, patch);
        else grow(a);
      } else if (h?.kind === "bond") {
        const b = d.bonds.find((x) => x.id === h.id)!;
        grow(d.atoms.find((x) => x.id === b.a)!);
      } else addAtom(d, p.x, p.y, "C", patch);
    });
  }

  /** Add a bond from an atom in its best free direction (or along `angle`), reusing an atom already there. */
  private growBond(d: Doc, from: Atom, angle?: number, order: BondOrder = 1, style: BondStyle = "plain"): Bond {
    const idx = new Index(d);
    const ang = angle ?? freeDirection(idx, from);
    const end = polar(from, ang, 1);
    const near = d.atoms.find((a) => a.id !== from.id && dist(a, end) < 0.2);
    const to = near ?? addAtom(d, end.x, end.y);
    const existing = idx.bondBetween(from.id, to.id);
    if (existing) {
      existing.order = order;
      existing.style = style;
      return existing;
    }
    return addBond(d, from.id, to.id, order, style);
  }

  private applyBondTool(b: Bond): void {
    const t = this.tool;
    if (t.kind !== "bond") return;
    this.change(() => {
      if (t.style === "plain") {
        if (t.order === 1) {
          if (b.style !== "plain") { b.style = "plain"; b.order = 1; }
          else b.order = b.order === 1 ? 2 : b.order === 2 ? 3 : 1;
        } else if (t.order === 2 && b.order === 2 && b.style === "plain") {
          const cycle: NonNullable<Bond["dbl"]>[] = ["auto", "left", "right", "center"];
          b.dbl = cycle[(cycle.indexOf(b.dbl ?? "auto") + 1) % cycle.length];
        } else {
          b.order = t.order;
          b.style = "plain";
        }
      } else if (b.style === t.style) {
        if (t.style === "wedge" || t.style === "hash" || t.style === "dative") [b.a, b.b] = [b.b, b.a];
        else b.style = "plain";
      } else {
        b.style = t.style;
        if (t.style === "wedge" || t.style === "hash" || t.style === "wavy" || t.style === "dative" || t.style === "hbond") b.order = 1;
      }
    });
  }

  setBond(id: number, patch: Partial<Bond>): void {
    this.change(() => Object.assign(this.idx.bond.get(id)!, patch));
  }
  setAtom(id: number, patch: Partial<Atom>): void {
    this.change(() => {
      const a = this.idx.atom.get(id)!;
      Object.assign(a, patch);
      for (const k of Object.keys(patch) as (keyof Atom)[]) if (patch[k] === undefined) delete a[k];
    });
  }
  /** Apply a typed label to an atom (element, H count, charge, abbreviation or free text). */
  applyLabel(id: number, text: string): void {
    const a = this.idx.atom.get(id);
    // a backbone stub keeps being a stub: only its residue name changes
    if (a?.stub) return this.setAtom(id, { label: text.trim() || undefined });
    this.setAtom(id, interpretLabel(text));
  }

  /** Change the element of the hovered atom (keyboard shortcut). */
  setElement(id: number, el: string): void {
    this.setAtom(id, { el, label: undefined, hCount: undefined });
  }

  /**
   * Where a ring goes: on a bond (fused), on an atom (spiro, or the first atom of a new ring) or
   * centred on a point. While the mouse is held, `cur` turns it: around the atom, around the
   * centre, or across to the other side of the bond.
   */
  ringPoints(p: Pt, hit: Hit, n: number, cur: Pt | null, free = false): { pts: Pt[]; fixed: (number | null)[] } {
    const idx = this.idx;
    const snap = (a: number) => (free ? a : snapAngle(a, 15));
    if (hit?.kind === "bond") {
      const b = idx.bond.get(hit.id)!;
      const A = idx.atom.get(b.a)!, B = idx.atom.get(b.b)!;
      const nx = -(B.y - A.y), ny = B.x - A.x;
      let s = 0;
      if (cur) s = (cur.x - A.x) * nx + (cur.y - A.y) * ny > 0 ? -1 : 1;
      else {
        // build on the emptier side of the bond
        for (const end of [A, B]) for (const o of idx.neighbors(end.id)) if (o.id !== A.id && o.id !== B.id) s += Math.sign((o.x - A.x) * nx + (o.y - A.y) * ny);
        if (s === 0) s = (p.x - A.x) * nx + (p.y - A.y) * ny > 0 ? -1 : 1;
      }
      return { pts: ringOnEdge(A, B, n, s > 0 ? 1 : -1), fixed: [A.id, B.id] };
    }
    if (hit?.kind === "atom") {
      const A = idx.atom.get(hit.id)!;
      const dir = cur ? snap(angleOf(A, cur)) : idx.neighbors(A.id).length ? freeDirection(idx, A) : -Math.PI / 2;
      const R = 1 / (2 * Math.sin(Math.PI / n));
      const c = polar(A, dir, R);
      const a0 = angleOf(c, A);
      return { pts: Array.from({ length: n }, (_, i) => polar(c, a0 + (i * 2 * Math.PI) / n, R)), fixed: [A.id] };
    }
    const base = n % 2 ? 0 : Math.PI / n;
    // dragging from the centre turns the ring so that a corner follows the mouse
    const rot = cur ? snap(angleOf(p, cur)) - (Math.PI / 2 + Math.PI / n) : base;
    return { pts: ringAt(p, n, 1, cur ? rot : base), fixed: [] };
  }

  private placeRing(p: Pt, hit: Hit, n: number, aromatic: boolean, cur: Pt | null = null, free = false, mark?: "circle" | "dashed"): void {
    const { pts, fixed } = this.ringPoints(p, hit, n, cur, free);
    this.change((d) => {
      const ids: number[] = pts.map((q, i) => {
        if (fixed[i] != null) return fixed[i]!;
        const near = d.atoms.find((a) => dist(a, q) < 0.2);
        return near ? near.id : addAtom(d, q.x, q.y).id;
      });
      const newBonds: Bond[] = [];
      for (let i = 0; i < n; i++) {
        const a = ids[i], b = ids[(i + 1) % n];
        const ex = new Index(d).bondBetween(a, b);
        newBonds.push(ex ?? addBond(d, a, b));
      }
      if (mark) {
        // the circle stands for the delocalised π system: the ring bonds are hybrid (aromatic) bonds
        for (const b of newBonds) if (b.order === 1 && b.style === "plain") b.order = 1.5;
        (d.rings ??= []).push({ id: newId(d), atoms: ids, dashed: mark === "dashed" || undefined });
      }
      if (aromatic) {
        const idx2 = new Index(d);
        const hasDouble = (id: number) => (idx2.adj.get(id) ?? []).some((x) => x.order === 2);
        // start where an existing double bond leaves the right phase
        for (let pass = 0; pass < 2; pass++) {
          for (let i = 0; i < n; i++) {
            const b = newBonds[(i + pass) % n];
            if (b.order === 1 && b.style === "plain" && !hasDouble(b.a) && !hasDouble(b.b)) b.order = 2;
          }
        }
      }
    });
  }

  private placeChain(from: number | null, start: Pt, cur: Pt): void {
    const pts = zigzag(start, cur);
    if (pts.length < 2) return;
    this.change((d) => {
      let prev = from ?? addAtom(d, start.x, start.y).id;
      for (let i = 1; i < pts.length; i++) {
        const near = d.atoms.find((a) => a.id !== prev && dist(a, pts[i]) < 0.2);
        const id = near ? near.id : addAtom(d, pts[i].x, pts[i].y).id;
        if (!new Index(d).bondBetween(prev, id)) addBond(d, prev, id);
        prev = id;
      }
    });
  }

  private bondEnd(from: Pt, cur: Pt, fromId: number | null, free: boolean): { p: Pt; atom: number | null } {
    const skip = new Set<number>(fromId != null ? [fromId] : []);
    const h = this.hitTest(cur, { skipAtoms: skip });
    if (h?.kind === "atom") {
      const a = this.idx.atom.get(h.id)!;
      return { p: a, atom: a.id };
    }
    const ang = free ? angleOf(from, cur) : snapAngle(angleOf(from, cur), 15);
    const p = polar(from, ang, 1);
    const near = this.doc.atoms.find((a) => a.id !== fromId && dist(a, p) < 0.2);
    return near ? { p: near, atom: near.id } : { p, atom: null };
  }

  private eraseHit(h: Hit): void {
    if (!h) return;
    this.change((d) => {
      if (h.kind === "atom") removeAtoms(d, new Set([h.id]));
      else if (h.kind === "bond") removeBonds(d, new Set([h.id]));
      else if (h.kind === "text") d.texts = d.texts.filter((t) => t.id !== h.id);
      else if (h.kind === "arrow") d.arrows = d.arrows.filter((a) => a.id !== h.id);
      else if (h.kind === "curve") d.curves = d.curves.filter((a) => a.id !== h.id);
      else if (h.kind === "arc") d.arcs = d.arcs.filter((a) => a.id !== h.id);
    });
  }

  // ---------- pointer handling ----------

  private attach(): void {
    const svg = this.svg;
    svg.addEventListener("pointerdown", (e) => this.down(e));
    svg.addEventListener("pointermove", (e) => this.move(e));
    svg.addEventListener("pointerup", (e) => this.up(e));
    svg.addEventListener("pointerleave", () => {
      if (!this.drag) { this.hover = null; this.render(); }
    });
    svg.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      const p = this.toDoc(e);
      const h = this.hitTest(p);
      this.drag = null;
      this.onContextMenu(h, e);
    });
    svg.addEventListener("wheel", (e) => {
      e.preventDefault();
      const r = svg.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) {
        this.setZoom(this.zoom * Math.exp(-e.deltaY * 0.01), { sx: e.clientX - r.left, sy: e.clientY - r.top });
      } else {
        this.vx += e.deltaX / this.zoom;
        this.vy += e.deltaY / this.zoom;
        this.layout();
        this.onChange("view");
      }
    }, { passive: false });
    new ResizeObserver(() => this.layout()).observe(svg);
    window.addEventListener("keydown", (e) => { if (e.code === "Space" && !isTyping(e)) this.spaceDown = true; });
    window.addEventListener("keyup", (e) => { if (e.code === "Space") this.spaceDown = false; });
  }

  private down(e: PointerEvent): void {
    if (e.button === 2) return;
    // keep focus where it is (inline editors opened by this click must not lose it)
    e.preventDefault();
    this.svg.setPointerCapture(e.pointerId);
    const p = this.toDoc(e);
    if (e.button === 1 || this.spaceDown) {
      this.drag = { kind: "pan", sx: e.clientX, sy: e.clientY, vx: this.vx, vy: this.vy };
      return;
    }
    // our own double-click detection (pointerdown's default is prevented, which stops dblclick)
    const now = performance.now();
    if (this.tool.kind === "select" && now - this.lastDown.t < 400 && Math.hypot(e.clientX - this.lastDown.x, e.clientY - this.lastDown.y) < 6) {
      this.lastDown = { t: 0, x: 0, y: 0 };
      this.dbl(e);
      return;
    }
    this.lastDown = { t: now, x: e.clientX, y: e.clientY };
    const h = this.hitTest(p, { handles: true });
    const t = this.tool;
    const mark = this.stepMarkAt(p);
    if (mark >= 0) {
      const m = this.stepMarks[mark];
      this.onStepMark(mark, this.toClient(midOf(m.path)));
      return;
    }
    // drawing in a space of a cycle opens it; with the select tool a click does, a drag still selects
    const slot = h ? null : this.slotAt(p);
    if (slot && !["erase", "arrow", "curved", "tilt3d", "select"].includes(t.kind)) {
      this.onSlot(slot.arc);
      return;
    }
    switch (t.kind) {
      case "select":
        this.downSelect(p, h, e);
        break;
      case "tilt3d": {
        // tilt what is selected; with nothing selected, the molecule under the pointer, else everything
        if (!this.selectedAtomIds().size) {
          if (h?.kind === "atom" || h?.kind === "bond") {
            const id = h.kind === "atom" ? h.id : this.idx.bond.get(h.id)!.a;
            this.selectAtoms(this.idx.fragmentOf(id));
          } else this.selectAll();
        }
        const b = this.selectionBounds();
        if (!b) break;
        this.drag = { kind: "tilt3d", centre: { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 }, sx: e.clientX, sy: e.clientY, orig: clone(this.doc) };
        break;
      }
      case "bond":
        if (h?.kind === "bond") this.drag = { kind: "bondclick", bond: h.id, start: p, moved: false };
        else this.drag = { kind: "bond", from: h?.kind === "atom" ? h.id : null, start: h?.kind === "atom" ? { ...this.idx.atom.get(h.id)! } : p, cur: p, moved: false };
        break;
      case "chain":
        this.drag = { kind: "chain", from: h?.kind === "atom" ? h.id : null, start: h?.kind === "atom" ? { ...this.idx.atom.get(h.id)! } : p, cur: p };
        break;
      case "ring":
        this.drag = { kind: "ring", hit: h?.kind === "atom" || h?.kind === "bond" ? h : null, start: h?.kind === "atom" ? { ...this.idx.atom.get(h.id)! } : p, cur: p, moved: false };
        break;
      case "text":
        if (h?.kind === "atom") this.onEditLabel(this.idx.atom.get(h.id)!);
        else if (h?.kind === "text") this.onEditText(this.doc.texts.find((x) => x.id === h.id)!, false);
        else this.onEditText({ id: -1, x: p.x, y: p.y, text: "" }, true);
        break;
      case "atom":
        if (h?.kind === "atom") this.setElement(h.id, t.el);
        else if (!h) this.change((d) => addAtom(d, p.x, p.y, t.el));
        break;
      case "charge":
        if (h?.kind === "atom") {
          const a = this.idx.atom.get(h.id)!;
          this.setAtom(h.id, { charge: (a.charge ?? 0) + t.d || undefined });
        }
        break;
      case "template": {
        const tp = t;
        // on an atom, the template's first atom lands on it (spiro); elsewhere it is centred on the click
        const on = h?.kind === "atom" ? this.idx.atom.get(h.id)! : null;
        const at = on ? { x: on.x - tp.pts[0][0], y: on.y - tp.pts[0][1] } : p;
        this.change((d) => {
          const ids = tp.pts.map(([x, y]) => addAtom(d, at.x + x, at.y + y).id);
          for (const [i, j] of tp.bonds) addBond(d, ids[i], ids[j]);
          if (on) mergeAtoms(d, ids[0], on.id);
        });
        break;
      }
      case "group":
        this.placeGroup(h, p, t.label);
        break;
      case "lonepair":
        if (h?.kind === "atom") {
          const a = this.idx.atom.get(h.id)!;
          this.setAtom(h.id, { lonePairs: ((a.lonePairs ?? 0) + 1) % 4 || undefined });
        }
        break;
      case "radical":
        if (h?.kind === "atom") {
          const a = this.idx.atom.get(h.id)!;
          this.setAtom(h.id, { radical: ((a.radical ?? 0) + 1) % 3 || undefined });
        }
        break;
      case "erase":
        this.eraseHit(h);
        this.drag = { kind: "erase" };
        break;
      case "arrow":
        if (h?.kind === "arrow" && h.end) this.drag = { kind: "arrowEnd", id: h.id, end: h.end, orig: clone(this.doc) };
        else this.drag = { kind: "arrow", start: p, cur: p, moved: false };
        break;
      case "curved": {
        const from = this.anchorAt(p, this.hitTest(p, { letters: true }));
        this.drag = { kind: "curve", from, start: anchorPoint(this.idx, from) ?? p, cur: p, moved: false };
        break;
      }
      case "residue":
        this.drag = { kind: "residue", start: p, cur: p, moved: false };
        break;
    }
    this.render();
  }

  /** The 3D model that shows this atom or bond, if any. */
  modelAt(h: Hit): Model3D | undefined {
    if (!h || (h.kind !== "atom" && h.kind !== "bond")) return undefined;
    const ids = h.kind === "atom" ? [h.id] : (() => { const b = this.idx.bond.get(h.id); return b ? [b.a, b.b] : []; })();
    return (this.doc.models ?? []).find((m) => ids.every((id) => m.atoms.includes(id)));
  }

  /** Atoms hidden behind 3D models. */
  hiddenAtoms(): Set<number> {
    const s = new Set<number>();
    for (const m of this.doc.models ?? []) for (const id of m.atoms) s.add(id);
    return s;
  }

  /** Animate a model between its 2D drawing (0) and 3D (1). */
  animateModel(id: number, from: number, to: number, ms = 750): Promise<void> {
    return new Promise((resolve) => {
      const t0 = performance.now();
      const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
      const step = (now: number) => {
        const k = Math.min(1, (now - t0) / ms);
        this.morph.set(id, from + (to - from) * ease(k));
        this.render();
        if (k < 1) requestAnimationFrame(step);
        else { this.morph.delete(id); resolve(); }
      };
      requestAnimationFrame(step);
    });
  }

  private downSelect(p: Pt, h: Hit, e: PointerEvent): void {
    // dragging a 3D model tilts it (Cmd/Ctrl-drag moves it instead)
    const m = this.modelAt(h);
    if (m && !(e.metaKey || e.ctrlKey) && !e.shiftKey) {
      const frag = this.idx.fragmentOf(m.atoms[0]);
      this.selectAtoms(frag);
      this.drag = { kind: "tilt", id: m.id, sx: e.clientX, sy: e.clientY, rot: [...m.rot], orig: clone(this.doc), moved: false };
      return;
    }
    if (h?.kind === "handle") {
      const b = this.selectionBounds()!;
      const orig = clone(this.doc);
      if (h.h === "rot") this.drag = { kind: "rotate", centre: { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 }, start: p, orig };
      else {
        const anchor = { x: h.h.includes("w") ? b.x1 : b.x0, y: h.h.includes("n") ? b.y1 : b.y0 };
        this.drag = { kind: "scale", anchor, start: p, orig };
      }
      return;
    }
    if (h?.kind === "curve" && h.part && this.sel.curves.has(h.id)) {
      this.drag = h.part === "cp" ? { kind: "curveCp", id: h.id, orig: clone(this.doc) } : { kind: "curveEnd", id: h.id, end: h.part, orig: clone(this.doc) };
      return;
    }
    if (h?.kind === "arrow" && h.end && this.sel.arrows.has(h.id) && this.sel.arrows.size === 1) {
      this.drag = { kind: "arrowEnd", id: h.id, end: h.end, orig: clone(this.doc) };
      return;
    }
    if (h) {
      const inSel = this.isSelected(h);
      if (!inSel) {
        if (!e.shiftKey) this.clearSelection(false);
        this.addToSelection(h);
      } else if (e.shiftKey) {
        this.removeFromSelection(h);
        this.onChange("sel");
        return;
      }
      this.onChange("sel");
      this.drag = { kind: "move", start: p, moved: false, orig: clone(this.doc), clickHit: inSel ? h : null, shift: e.shiftKey };
      return;
    }
    if (!e.shiftKey) this.clearSelection();
    this.drag = { kind: "box", start: p, cur: p, lasso: e.altKey || (this.tool.kind === "select" && this.tool.lasso) ? [p] : null, additive: e.shiftKey };
  }

  private isSelected(h: Exclude<Hit, null>): boolean {
    if (h.kind === "atom") return this.sel.atoms.has(h.id);
    if (h.kind === "bond") return this.sel.bonds.has(h.id);
    if (h.kind === "text") return this.sel.texts.has(h.id);
    if (h.kind === "arrow") return this.sel.arrows.has(h.id);
    if (h.kind === "curve") return this.sel.curves.has(h.id);
    if (h.kind === "arc") return this.sel.arcs.has(h.id);
    return false;
  }
  private addToSelection(h: Exclude<Hit, null>): void {
    if (h.kind === "atom") this.sel.atoms.add(h.id);
    else if (h.kind === "bond") {
      this.sel.bonds.add(h.id);
      const b = this.idx.bond.get(h.id)!;
      this.sel.atoms.add(b.a);
      this.sel.atoms.add(b.b);
    } else if (h.kind === "text") this.sel.texts.add(h.id);
    else if (h.kind === "arrow") this.sel.arrows.add(h.id);
    else if (h.kind === "curve") this.sel.curves.add(h.id);
    else if (h.kind === "arc") this.sel.arcs.add(h.id);
  }
  private removeFromSelection(h: Exclude<Hit, null>): void {
    if (h.kind === "atom") this.sel.atoms.delete(h.id);
    else if (h.kind === "bond") this.sel.bonds.delete(h.id);
    else if (h.kind === "text") this.sel.texts.delete(h.id);
    else if (h.kind === "arrow") this.sel.arrows.delete(h.id);
    else if (h.kind === "curve") this.sel.curves.delete(h.id);
    else if (h.kind === "arc") this.sel.arcs.delete(h.id);
  }

  /** What a curved arrow end at p attaches to: an atom, a bond, or a free point. */
  private anchorAt(p: Pt, h: Hit): Anchor {
    if (h?.kind === "atom") return { kind: "atom", id: h.id, ...(h.h ? { h: true } : {}) };
    if (h?.kind === "bond") return { kind: "bond", id: h.id };
    return { kind: "point", x: p.x, y: p.y };
  }

  /** Bend a new curved arrow away from the molecule it starts on, like a hand-drawn one. */
  /** Label boxes from the last render, in points: curved-arrow ends leave them. */
  private labelBoxes = new Map<number, LabelBox>();

  private curve(k: CurvedArrow) {
    return curveGeom(this.idx, k, (id) => inBonds(this.labelBoxes.get(id), this.L));
  }

  /** For an arrow that starts on a label with an H: the atom's symbol and whether it starts on the H. */
  startLetter(k: CurvedArrow): { el: string; onH: boolean } | null {
    if (k.from.kind !== "atom") return null;
    const box = inBonds(this.labelBoxes.get(k.from.id), this.L), P = anchorPoint(this.idx, k.from), Q = anchorPoint(this.idx, k.to);
    return box?.h && P && Q ? { el: this.idx.atom.get(k.from.id)!.el, onH: endsOnH(k.from, P, Q, box, true) } : null;
  }

  /** Centre for a w×h symbol next to the atom under `p` (null if no atom there): clear of its bonds and label. */
  /** Like anchorAt, for a head: open space halfway to another atom stands for the bond about to form. */
  private headAt(from: Anchor, p: Pt, h: Hit): Anchor {
    const a = this.anchorAt(p, h);
    return a.kind === "point" ? gapNear(this.idx, from, p) ?? a : a;
  }

  private besideAtom(p: Pt, w: number, h: number): Pt | null {
    const h0 = this.hitTest(p);
    if (h0?.kind !== "atom") return null;
    const a = this.idx.atom.get(h0.id)!;
    const nb = this.idx.neighbors(a.id).map((n) => angleOf(a, n));
    const b = this.labelBoxes.get(a.id);
    const box = b ? { x0: b.x0 / this.L, y0: b.y0 / this.L, x1: b.x1 / this.L, y1: b.y1 / this.L } : { x0: a.x - 0.15, y0: a.y - 0.15, x1: a.x + 0.15, y1: a.y + 0.15 };
    let best: Pt | null = null, bestScore = -Infinity;
    for (let i = 0; i < 16; i++) {
      const ang = -Math.PI / 4 + (i * Math.PI) / 8; // start up-right, where charges usually sit
      const ux = Math.cos(ang), uy = Math.sin(ang);
      // smallest step that puts the symbol's box clear of the label box
      const gap = 0.06;
      const tx = Math.abs(ux) > 1e-6 ? ((ux > 0 ? box.x1 - a.x : a.x - box.x0) + w / 2 + gap) / Math.abs(ux) : Infinity;
      const ty = Math.abs(uy) > 1e-6 ? ((uy > 0 ? box.y1 - a.y : a.y - box.y0) + h / 2 + gap) / Math.abs(uy) : Infinity;
      const r = Math.min(tx, ty);
      const q = { x: a.x + ux * r, y: a.y + uy * r };
      const clear = nb.length ? Math.min(...nb.map((n) => Math.abs(Math.atan2(Math.sin(ang - n), Math.cos(ang - n))))) : Math.PI;
      const crowd = this.doc.atoms.filter((o) => o.id !== a.id && dist(o, q) < 0.45).length;
      const score = Math.min(clear, Math.PI / 2) * 2 - crowd * 3 - i * 0.01 - r * 0.3;
      if (score > bestScore) { bestScore = score; best = q; }
    }
    return best;
  }

  private bendFor(from: Anchor, P: Pt, Q: Pt): { cx: number; cy: number } {
    const b = defaultBend(P, Q);
    const atomId = from.kind === "atom" ? from.id : from.kind === "bond" ? this.idx.bond.get(from.id)?.a : undefined;
    if (atomId == null) return b;
    const frag = this.idx.fragmentOf(atomId);
    if (frag.length < 2) return b;
    const c = centroid(this.doc, frag);
    const mid = { x: (P.x + Q.x) / 2, y: (P.y + Q.y) / 2 };
    const left = dist({ x: mid.x + b.cx, y: mid.y + b.cy }, c), right = dist({ x: mid.x - b.cx, y: mid.y - b.cy }, c);
    return left >= right ? b : { cx: -b.cx, cy: -b.cy };
  }

  private shiftHeld = false;

  private move(e: PointerEvent): void {
    this.shiftHeld = e.shiftKey;
    const p = this.toDoc(e);
    this.lastPointer = p;
    const d = this.drag;
    if (!d) {
      const h = this.hitTest(p, { handles: true, letters: this.tool.kind === "curved" });
      const mark = this.stepMarkAt(p), slot = h ? null : this.slotAt(p, true);
      const over = slot ? this.slots.findIndex((s) => s.arc === slot.arc) : -1;
      if (over !== this.hoverSlot) { this.hoverSlot = over; this.render(); }
      if (mark >= 0 || (slot && this.slotAt(p))) {
        this.svg.style.cursor = "pointer";
        this.status(mark >= 0 ? this.stepMarks[mark].title : "Click to draw the species of this step here");
        this.hover = h;
        return;
      }
      if (!h && this.svg.style.cursor === "pointer") { this.svg.style.cursor = ""; this.status(""); }
      if (JSON.stringify(h) !== JSON.stringify(this.hover)) {
        this.hover = h;
        this.svg.style.cursor = h?.kind === "handle" ? (h.h === "rot" ? "grab" : "nwse-resize") : this.tool.kind === "select" && h ? "move" : "";
        if (h?.kind === "atom" && this.problems.has(h.id)) this.status(this.problems.get(h.id)!);
        else this.status("");
        this.render();
      }
      return;
    }
    switch (d.kind) {
      case "tilt": {
        const m = (this.doc.models ?? []).find((x) => x.id === d.id);
        if (!m) break;
        const k = 0.01;
        m.rot = mul(mul(rotY((e.clientX - d.sx) * k), rotX((e.clientY - d.sy) * k)), d.rot);
        d.moved = true;
        this.render();
        break;
      }
      case "pan":
        this.vx = d.vx - (e.clientX - d.sx) / this.zoom;
        this.vy = d.vy - (e.clientY - d.sy) / this.zoom;
        this.layout();
        return;
      case "bond":
      case "chain":
      case "arrow":
      case "ring":
      case "curve":
      case "residue":
        d.cur = p;
        if ("moved" in d && dist(p, d.start) > this.tol(5)) d.moved = true;
        break;
      case "bondclick":
        if (dist(p, d.start) > this.tol(5)) d.moved = true;
        break;
      case "box":
        d.cur = p;
        d.lasso?.push(p);
        break;
      case "move": {
        if (!d.moved && dist(p, d.start) < this.tol(3)) return;
        d.moved = true;
        this.doc = clone(d.orig);
        this.idx = new Index(this.doc);
        let dx = p.x - d.start.x, dy = p.y - d.start.y;
        if (e.shiftKey) Math.abs(dx) > Math.abs(dy) ? (dy = 0) : (dx = 0);
        this.translateSelection(dx, dy);
        this.idx = new Index(this.doc);
        break;
      }
      case "arrowEnd": {
        this.doc = clone(d.orig);
        const a = this.doc.arrows.find((x) => x.id === d.id)!;
        const o = d.end === 1 ? { x: a.x2, y: a.y2 } : { x: a.x1, y: a.y1 };
        if (a.kind === "shape") {
          const sq = SHAPE.get(a.shape ?? "")?.square || e.shiftKey;
          let q = p;
          if (a.shape === "image" && !e.shiftKey) {
            // a picture keeps its proportions; Shift lets it stretch
            const w = Math.abs(a.x2 - a.x1) || 1, h = Math.abs(a.y2 - a.y1) || 1;
            const k = Math.max(0.05, Math.abs(p.x - o.x) / w, Math.abs(p.y - o.y) / h);
            const own = d.end === 1 ? { x: a.x1, y: a.y1 } : { x: a.x2, y: a.y2 };
            q = { x: o.x + (own.x - o.x) * k, y: o.y + (own.y - o.y) * k };
          } else if (sq) { const m = Math.max(Math.abs(p.x - o.x), Math.abs(p.y - o.y)); q = { x: o.x + Math.sign(p.x - o.x || 1) * m, y: o.y + Math.sign(p.y - o.y || 1) * m }; }
          if (d.end === 1) { a.x1 = q.x; a.y1 = q.y; } else { a.x2 = q.x; a.y2 = q.y; }
          this.idx = new Index(this.doc);
          break;
        }
        const ang = e.shiftKey ? angleOf(o, p) : snapAngle(angleOf(o, p), 15);
        const q = polar(o, ang, dist(o, p));
        if (d.end === 1) { a.x1 = q.x; a.y1 = q.y; } else { a.x2 = q.x; a.y2 = q.y; }
        this.idx = new Index(this.doc);
        break;
      }
      case "curveCp": {
        this.doc = clone(d.orig);
        this.idx = new Index(this.doc);
        const k = this.doc.curves.find((x) => x.id === d.id)!;
        const g = this.curve(k)!;
        const P = anchorPoint(this.idx, k.from)!, Q = anchorPoint(this.idx, k.to)!;
        // put the curve's apex under the mouse
        k.cx = 2 * p.x - (g.p0.x + g.p3.x) / 2 - (P.x + Q.x) / 2;
        k.cy = 2 * p.y - (g.p0.y + g.p3.y) / 2 - (P.y + Q.y) / 2;
        break;
      }
      case "curveEnd": {
        this.doc = clone(d.orig);
        this.idx = new Index(this.doc);
        const k = this.doc.curves.find((x) => x.id === d.id)!;
        if (d.end === 1) k.from = { kind: "point", x: p.x, y: p.y };
        else k.to = { kind: "point", x: p.x, y: p.y };
        break;
      }
      case "scale": {
        this.doc = clone(d.orig);
        this.idx = new Index(this.doc);
        const k0 = dist(d.start, d.anchor), k1 = dist(p, d.anchor);
        const k = Math.max(0.05, k1 / (k0 || 1));
        this.transformSelection((q) => ({ x: d.anchor.x + (q.x - d.anchor.x) * k, y: d.anchor.y + (q.y - d.anchor.y) * k }), k);
        this.status(`Scale ${(k * 100).toFixed(0)}%${this.scaleAsPicture ? " (lines and text too)" : ""}`);
        break;
      }
      case "tilt3d": {
        this.doc = clone(d.orig);
        this.idx = new Index(this.doc);
        // half a degree per pixel; a flat drawing seen edge-on (90°) would vanish, so stop at 80°
        const lim = (80 * Math.PI) / 180;
        const phi = Math.max(-lim, Math.min(lim, ((e.clientX - d.sx) * 0.5 * Math.PI) / 180));
        const th = Math.max(-lim, Math.min(lim, ((e.clientY - d.sy) * 0.5 * Math.PI) / 180));
        const cp = Math.cos(phi), sp = Math.sin(phi), ct = Math.cos(th), st = Math.sin(th);
        // the drawing's plane turned about the vertical axis (phi), then the horizontal one (theta)
        this.transformSelection((q) => {
          const X = q.x - d.centre.x, Y = q.y - d.centre.y;
          return { x: d.centre.x + X * cp, y: d.centre.y + Y * ct + X * sp * st };
        }, 1);
        this.status(`Tilt ${Math.round((phi * 180) / Math.PI)}° × ${Math.round((th * 180) / Math.PI)}°`);
        break;
      }
      case "rotate": {
        this.doc = clone(d.orig);
        this.idx = new Index(this.doc);
        let a = angleOf(d.centre, p) - angleOf(d.centre, d.start);
        if (!e.shiftKey) a = snapAngle(a, 15);
        const c = Math.cos(a), s = Math.sin(a);
        this.transformSelection((q) => ({ x: d.centre.x + (q.x - d.centre.x) * c - (q.y - d.centre.y) * s, y: d.centre.y + (q.x - d.centre.x) * s + (q.y - d.centre.y) * c }), 1);
        this.status(`Rotate ${Math.round((a * 180) / Math.PI)}°`);
        break;
      }
      case "erase": {
        const h = this.hitTest(p);
        if (h) this.eraseHit(h);
        break;
      }
    }
    this.render();
  }

  private transformSelection(f: (p: Pt) => Pt, k: number): void {
    for (const id of this.selectedAtomIds()) {
      const a = this.idx.atom.get(id)!;
      const q = f(a);
      a.x = q.x; a.y = q.y;
      if (this.scaleAsPicture && k !== 1) a.s = (a.s ?? 1) * k;
    }
    if (this.scaleAsPicture && k !== 1) for (const b of this.doc.bonds) if (this.sel.bonds.has(b.id)) b.s = (b.s ?? 1) * k;
    for (const t of this.movingTexts()) {
      const q = f(t);
      t.x = q.x; t.y = q.y;
      if (this.scaleAsPicture && k !== 1) t.size = (t.size ?? this.doc.style.captionSize) * k;
    }
    for (const a of this.doc.arrows) if (this.sel.arrows.has(a.id)) {
      if (a.shape === "pocket") { setOutline(a, outlineOf(a).map(f)); continue; }
      if (a.shape === "image" || a.shape === "profile") {
        // a picture moves and grows with the rest but stays upright
        const c = f({ x: (a.x1 + a.x2) / 2, y: (a.y1 + a.y2) / 2 }), w = ((a.x2 - a.x1) / 2) * k, h = ((a.y2 - a.y1) / 2) * k;
        a.x1 = c.x - w; a.y1 = c.y - h; a.x2 = c.x + w; a.y2 = c.y + h;
        if (a.shape === "profile" && this.scaleAsPicture && k !== 1) a.s = (a.s ?? 1) * k;
        continue;
      }
      const p1 = f({ x: a.x1, y: a.y1 }), p2 = f({ x: a.x2, y: a.y2 });
      a.x1 = p1.x; a.y1 = p1.y; a.x2 = p2.x; a.y2 = p2.y;
      if (this.scaleAsPicture && k !== 1) a.s = (a.s ?? 1) * k;
    }
    // vectors (curve bends) transform without the translation part
    const o = f({ x: 0, y: 0 });
    const vec = (x: number, y: number) => { const q = f({ x, y }); return { x: q.x - o.x, y: q.y - o.y }; };
    const ids = this.selectedAtomIds();
    for (const c of this.doc.curves) if (this.sel.curves.has(c.id) || (this.anchorIn(c.from, ids) && this.anchorIn(c.to, ids))) {
      for (const e of [c.from, c.to]) if (e.kind === "point") { const q = f(e); e.x = q.x; e.y = q.y; }
      const v = vec(c.cx, c.cy);
      c.cx = v.x; c.cy = v.y;
      if (this.scaleAsPicture && k !== 1) c.s = (c.s ?? 1) * k;
    }
    for (const a of this.doc.arcs) if (this.sel.arcs.has(a.id)) {
      const q = f(a);
      const v = vec(1, 0);
      const turn = Math.atan2(v.y, v.x);
      a.x = q.x; a.y = q.y; a.r *= Math.hypot(v.x, v.y); a.a0 += turn; a.a1 += turn;
      if (this.scaleAsPicture && k !== 1 && a.text) a.ts = (a.ts ?? this.doc.style.captionSize) * k;
    }
  }

  private up(e: PointerEvent): void {
    const d = this.drag;
    this.drag = null;
    if (!d) return;
    const p = this.toDoc(e);
    switch (d.kind) {
      case "tilt":
        if (d.moved) { this.history.push(d.orig); this.afterDocChange(); }
        break;
      case "bond": {
        const t = this.tool.kind === "bond" ? this.tool : { order: 1 as BondOrder, style: "plain" as BondStyle };
        if (!d.moved) {
          if (d.from != null) this.change((doc) => this.growBond(doc, this.idx.atom.get(d.from!)!, undefined, t.order, t.style));
          else this.change((doc) => {
            const a = addAtom(doc, p.x, p.y);
            this.growBond(doc, a, -Math.PI / 6, t.order, t.style);
          });
        } else {
          const end = this.bondEnd(d.start, p, d.from, e.altKey);
          this.change((doc) => {
            const from = d.from ?? addAtom(doc, d.start.x, d.start.y).id;
            const to = end.atom ?? addAtom(doc, end.p.x, end.p.y).id;
            if (from === to) return;
            const ex = new Index(doc).bondBetween(from, to);
            if (ex) { ex.order = t.order; ex.style = t.style; }
            else addBond(doc, from, to, t.order, t.style);
          });
        }
        break;
      }
      case "ring": {
        const t = this.tool.kind === "ring" ? this.tool : { n: 6, aromatic: false, mark: undefined };
        this.placeRing(d.start, d.hit, t.n, t.aromatic, d.moved ? p : null, e.altKey, t.mark);
        break;
      }
      case "curve": {
        if (!d.moved) break;
        const skip = new Set<number>(d.from.kind === "atom" ? [d.from.id] : []);
        const to = this.headAt(d.from, p, this.hitTest(p, { skipAtoms: skip, letters: true }));
        if (JSON.stringify(to) === JSON.stringify(d.from)) break;
        const P = d.start, Q = anchorPoint(this.idx, to)!;
        const head = this.tool.kind === "curved" ? this.tool.head : "full";
        const bend = this.bendFor(d.from, P, Q);
        this.change((doc) => doc.curves.push({ id: newId(doc), from: d.from, to, ...bend, head, ...(this.arrowColor ? { color: this.arrowColor } : {}) }));
        break;
      }
      case "curveEnd": {
        const now = this.doc;
        this.doc = d.orig;
        this.idx = new Index(this.doc);
        const h = this.hitTest(p, { letters: true });
        this.change(() => {
          const k = this.doc.curves.find((x) => x.id === d.id)!;
          const nk = now.curves.find((x) => x.id === d.id)!;
          let anchor = h?.kind === "atom" || h?.kind === "bond" ? this.anchorAt(p, h) : d.end === 1 ? nk.from : gapNear(this.idx, k.from, p) ?? nk.to;
          // dropped on the O of an OH, not its H: stay there
          if (h?.kind === "atom" && anchor.kind === "atom" && !anchor.h && this.labelBoxes.get(h.id)?.h) anchor = { ...anchor, h: false };
          if (d.end === 1) k.from = anchor; else k.to = anchor;
        });
        break;
      }
      case "residue": {
        const r = this.tool.kind === "residue" ? this.tool.r : null;
        if (!r) break;
        const ang = d.moved ? (e.altKey ? angleOf(d.start, p) : snapAngle(angleOf(d.start, p), 15)) : -Math.PI / 2;
        this.history.push(this.doc);
        void insertResidue(this.doc, r, d.start, ang).then(() => this.afterDocChange());
        break;
      }
      case "bondclick":
        if (!d.moved) this.applyBondTool(this.idx.bond.get(d.bond)!);
        break;
      case "chain":
        if (dist(d.start, p) > 0.5) this.placeChain(d.from, d.start, p);
        break;
      case "arrow": {
        const t = this.tool.kind === "arrow" ? this.tool.type : "reaction";
        if (t === "shape") {
          const id = this.tool.kind === "arrow" ? this.tool.shape ?? "rect" : "rect";
          const def = SHAPE.get(id);
          let x1: number, y1: number, x2: number, y2: number;
          if (d.moved && dist(d.start, p) > 0.15) {
            x1 = d.start.x; y1 = d.start.y; x2 = p.x; y2 = p.y;
            if (def?.square || e.shiftKey) { const m = Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1)); x2 = x1 + Math.sign(x2 - x1 || 1) * m; y2 = y1 + Math.sign(y2 - y1 || 1) * m; }
          } else {
            const [w, h] = def?.size ?? [1, 1];
            // a charge or δ symbol clicked onto an atom goes beside it, in its most open spot
            const at = id.startsWith("sym-") && !def?.free ? this.besideAtom(d.start, w, h) : null;
            const c = at ?? d.start;
            x1 = c.x - w / 2; y1 = c.y - h / 2; x2 = c.x + w / 2; y2 = c.y + h / 2;
          }
          let nid = 0;
          this.change((doc) => { nid = newId(doc); doc.arrows.push({ id: nid, x1, y1, x2, y2, kind: "shape", shape: id, ...(this.arrowColor ? { color: this.arrowColor } : {}) }); });
          break;
        }
        const end = d.moved ? polar(d.start, e.shiftKey ? angleOf(d.start, p) : snapAngle(angleOf(d.start, p), 15), dist(d.start, p)) : { x: d.start.x + 3, y: d.start.y };
        const side = this.tool.kind === "arrow" ? this.tool.side : undefined;
        this.change((doc) => doc.arrows.push({ id: newId(doc), x1: d.start.x, y1: d.start.y, x2: end.x, y2: end.y, kind: t, ...(side ? { side } : {}), ...(t === "line" ? { dash: true, color: "#808080" } : this.arrowColor ? { color: this.arrowColor } : {}) }));
        break;
      }
      case "box": {
        const slot = this.slotAt(d.start);
        if (slot && !d.additive && Math.hypot(d.cur.x - d.start.x, d.cur.y - d.start.y) * this.L * this.zoom < 5) {
          this.onSlot(slot.arc);
          return;
        }
        const s = this.sel;
        const inBox = (q: Pt) =>
          d.lasso && d.lasso.length > 2
            ? pointInPolygon(q, d.lasso)
            : q.x >= Math.min(d.start.x, d.cur.x) && q.x <= Math.max(d.start.x, d.cur.x) && q.y >= Math.min(d.start.y, d.cur.y) && q.y <= Math.max(d.start.y, d.cur.y);
        for (const a of this.doc.atoms) if (inBox(a)) s.atoms.add(a.id);
        this.selectBondsBetweenSelectedAtoms();
        for (const t of this.doc.texts) if (inBox(t)) s.texts.add(t.id);
        for (const a of this.doc.arrows) if (inBox({ x: a.x1, y: a.y1 }) && inBox({ x: a.x2, y: a.y2 })) s.arrows.add(a.id);
        for (const k of this.doc.curves) {
          const g = this.curve(k);
          if (g && inBox(g.p0) && inBox(g.p3) && inBox(curveMid(g))) s.curves.add(k.id);
        }
        for (const a of this.doc.arcs) if (inBox(arcPoint(a, a.a0)) && inBox(arcPoint(a, a.a1))) s.arcs.add(a.id);
        this.onChange("sel");
        break;
      }
      case "move":
        if (d.moved) {
          // commit as one undo step, merging dropped atoms onto atoms they land on
          const moved = this.doc;
          this.doc = d.orig;
          this.change(() => {
            this.doc.atoms = moved.atoms;
            this.doc.bonds = moved.bonds;
            this.doc.texts = moved.texts;
            this.doc.arrows = moved.arrows;
            this.doc.curves = moved.curves;
            this.doc.arcs = moved.arcs;
            this.idx = new Index(this.doc);
            const selIds = this.selectedAtomIds();
            for (const id of selIds) {
              const a = this.idx.atom.get(id);
              if (!a) continue;
              const target = this.doc.atoms.find((o) => !selIds.has(o.id) && dist(o, a) < 0.15);
              if (target) {
                mergeAtoms(this.doc, target.id, a.id);
                this.idx = new Index(this.doc);
              }
            }
          });
        } else if (d.clickHit && !d.shift) {
          this.clearSelection(false);
          this.addToSelection(d.clickHit as Exclude<Hit, null>);
          this.onChange("sel");
        }
        break;
      case "arrowEnd":
      case "curveCp":
      case "scale":
      case "tilt3d":
      case "rotate": {
        const now = this.doc;
        this.doc = d.orig;
        this.change(() => {
          Object.assign(this.doc, { atoms: now.atoms, bonds: now.bonds, texts: now.texts, arrows: now.arrows, curves: now.curves, arcs: now.arcs });
        });
        this.status("");
        break;
      }
    }
    this.render();
  }

  private dbl(e: MouseEvent): void {
    const h = this.hitTest(this.toDoc(e));
    this.drag = null;
    if (this.tool.kind !== "select") return;
    const ha = h?.kind === "atom" ? this.idx.atom.get(h.id)! : null;
    if (ha && (ha.stub || (ha.el === "*" && ha.label)) && !e.shiftKey) this.onEditLabel(ha);
    else if (h?.kind === "atom") this.selectFragment(h.id, e.shiftKey);
    else if (h?.kind === "bond") this.selectFragment(this.idx.bond.get(h.id)!.a, e.shiftKey);
    else if (h?.kind === "text") this.onEditText(this.doc.texts.find((t) => t.id === h.id)!, false);
    else if (h?.kind === "arrow") this.onEditArrow(h.id);
    else if (h?.kind === "arc") this.onEditArc(h.id);
  }

  // ---------- keyboard (called by ui.ts) ----------

  /** Shortcuts that act on the hovered atom or bond. Returns true if handled. */
  hoverKey(key: string): boolean {
    const h = this.hover;
    if (h?.kind === "atom") {
      const a = this.idx.atom.get(h.id)!;
      const els: Record<string, string> = { c: "C", n: "N", o: "O", s: "S", p: "P", f: "F", i: "I", b: "B", h: "H", l: "Cl", r: "Br", k: "K", m: "Mg" };
      if (els[key]) { this.setElement(a.id, els[key]); return true; }
      if (key === "+" || key === "=") { this.setAtom(a.id, { charge: (a.charge ?? 0) + 1 || undefined }); return true; }
      if (key === "-") { this.setAtom(a.id, { charge: (a.charge ?? 0) - 1 || undefined }); return true; }
      if (key === "Enter" || key === " ") { this.onEditLabel(a); return true; }
      if (key === "Delete" || key === "Backspace") { this.eraseHit(h); this.hover = null; return true; }
      if (key === ".") { this.setAtom(a.id, { radical: a.radical ? undefined : 1 }); return true; }
      if (key === ":") { this.setAtom(a.id, { lonePairs: ((a.lonePairs ?? 0) + 1) % 4 || undefined }); return true; }
      if (/^[1-9]$/.test(key)) {
        // grow a bond of that order from the atom
        const order = Math.min(3, Number(key)) as BondOrder;
        this.change((d) => this.growBond(d, this.idx.atom.get(a.id)!, undefined, order));
        return true;
      }
    }
    if (h?.kind === "bond") {
      const b = this.idx.bond.get(h.id)!;
      const map: Record<string, Partial<Bond>> = {
        "1": { order: 1, style: "plain" }, "2": { order: 2, style: "plain" }, "3": { order: 3, style: "plain" }, "4": { order: 1.5, style: "plain" },
        w: { order: 1, style: b.style === "wedge" ? "plain" : "wedge" }, h: { order: 1, style: b.style === "hash" ? "plain" : "hash" },
        y: { order: 1, style: "wavy" }, b: { style: b.style === "bold" ? "plain" : "bold" }, d: { order: 1, style: "dashed" },
        "0": { order: 1, style: "hbond" },
      };
      if (map[key]) { this.setBond(b.id, map[key]); return true; }
      if (key === "f") { this.setBond(b.id, { a: b.b, b: b.a }); return true; }
      if (key === "Delete" || key === "Backspace") { this.eraseHit(h); this.hover = null; return true; }
    }
    if (h?.kind === "curve") {
      const k = this.doc.curves.find((x) => x.id === h.id)!;
      if (key === "f") { this.change(() => { k.cx = -k.cx; k.cy = -k.cy; }); return true; }
      if (key === "h" || key === "1" || key === "2") { this.change(() => (k.head = key === "1" ? "half" : key === "2" ? "full" : k.head === "half" ? "full" : "half")); return true; }
      if (key === "r") { this.change(() => { [k.from, k.to] = [k.to, k.from]; k.cx = -k.cx; k.cy = -k.cy; }); return true; }
      if (key === "Delete" || key === "Backspace") { this.eraseHit(h); this.hover = null; return true; }
    }
    if (h?.kind === "arc" && (key === "Delete" || key === "Backspace")) { this.eraseHit(h); this.hover = null; return true; }
    if (h?.kind === "text" && (key === "Enter" || key === " ")) {
      this.onEditText(this.doc.texts.find((t) => t.id === h.id)!, false);
      return true;
    }
    return false;
  }

  get pointer(): Pt {
    return this.lastPointer;
  }

  // ---------- rendering ----------

  render(): void {
    const r = renderDoc(this.doc, this.idx, this.morph, true);
    const L = this.L;
    this.labelBoxes = r.labels;
    const ov: string[] = [];
    const sw = 1.5 / this.zoom;
    // the page: a sheet of paper behind the drawing (its export bounds), column-wide when a column guide is set
    const bg: string[] = [];
    {
      // the page grows to hold the drawing but never shrinks or jumps while you draw
      const b = r.bbox;
      const has = isFinite(b.x0) && b.x1 > b.x0;
      const pad = L * 1.5;
      const cover = { ...b };
      if (this.frame || this.slots.some((s) => s.empty)) this.coverSlots(cover);
      const want = has || this.frame ? { x0: cover.x0 - pad, y0: cover.y0 - pad, x1: cover.x1 + pad, y1: cover.y1 + pad } : null;
      if (!this.page) {
        const cx = want ? (want.x0 + want.x1) / 2 : 0, cy = want ? (want.y0 + want.y1) / 2 : 0;
        // a generous sheet (about A4 landscape at the style's bond length) to draw on
        const hw = L * PAGE_W / 2, hh = L * PAGE_H / 2;
        this.page = { x0: cx - hw, y0: cy - hh, x1: cx + hw, y1: cy + hh };
      }
      const pg = this.page;
      if (want) {
        pg.x0 = Math.min(pg.x0, want.x0); pg.y0 = Math.min(pg.y0, want.y0);
        pg.x1 = Math.max(pg.x1, want.x1); pg.y1 = Math.max(pg.y1, want.y1);
      }
      let { x0, x1 } = pg;
      const { y0, y1 } = pg;
      if (this.doc.column > 0) {
        const cx = (x0 + x1) / 2, w = Math.max(this.doc.column, x1 - x0);
        x0 = cx - w / 2;
        x1 = cx + w / 2;
        ov.push(`<text x="${x0}" y="${y0 - 6 / this.zoom}" font-size="${11 / this.zoom}" class="md-guide" font-family="system-ui">column ${(this.doc.column / 72 * 2.54).toFixed(2)} cm${has && b.x1 - b.x0 > this.doc.column + 0.5 ? " (drawing is wider)" : ""}</text>`);
      }
      // a cheap shadow (two offset rects, no SVG filter: filters make zooming and panning stutter in the Mac web view)
      const o = 1.2;
      bg.push(`<rect class="md-shadow" x="${x0}" y="${y0 + o}" width="${x1 - x0}" height="${y1 - y0}" rx="3"/>`);
      bg.push(`<rect class="md-paper" x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}" rx="3"/>`);
    }
    // spaces of catalytic cycles: a placeholder while empty, an Edit button on hover once filled. Never exported.
    const px = (n: number) => n / this.zoom;
    const frame = (b: { x0: number; y0: number; x1: number; y1: number }, cls: string) =>
      `<rect class="${cls}" x="${b.x0 * L}" y="${b.y0 * L}" width="${(b.x1 - b.x0) * L}" height="${(b.y1 - b.y0) * L}" rx="${px(8)}" stroke-width="${px(1.2)}" stroke-dasharray="${px(5)} ${px(4)}"/>`;
    this.slots.forEach((s, i) => {
      const on = this.hoverSlot === i, cx = s.x * L, cy = s.y * L;
      if (s.empty) {
        ov.push(frame(s, on ? "md-slot on" : "md-slot"));
        const small = (s.x1 - s.x0) * L * this.zoom < 110;
        ov.push(`<path class="md-slot-plus" d="M${cx - px(7)} ${cy - px(small ? 0 : 8)}h${px(14)}M${cx} ${cy - px(small ? 7 : 15)}v${px(14)}" stroke-width="${px(1.6)}"/>`);
        if (!small) ov.push(`<text class="md-slot-text" x="${cx}" y="${cy + px(18)}" font-size="${px(12)}" text-anchor="middle">Click to draw</text>`);
      } else if (on && !this.drag) {
        ov.push(frame(s, "md-slot filled"));
        ov.push(`<g class="md-slot-edit"><rect x="${s.x1 * L - px(44)}" y="${s.y0 * L + px(3)}" width="${px(40)}" height="${px(18)}" rx="${px(5)}"/><text x="${s.x1 * L - px(24)}" y="${s.y0 * L + px(16)}" font-size="${px(11)}" text-anchor="middle">Edit</text></g>`);
      }
    });
    if (this.frame) bg.push(frame({ x0: -this.frame.w / 2, y0: -this.frame.h / 2, x1: this.frame.w / 2, y1: this.frame.h / 2 }, "md-slot filled"));
    // steps that don't add up: a violet glow on the arrow and a numbered badge, unlike the red of a wrong atom
    for (const m of this.stepMarks) {
      const at = midOf(m.path);
      ov.push(`<path class="md-step" d="M${m.path.map((e) => `${e.x * L} ${e.y * L}`).join("L")}" stroke-width="${L * 0.7}"/>`);
      ov.push(`<g class="md-step-badge"><circle cx="${at.x * L}" cy="${at.y * L}" r="${px(10)}" stroke-width="${px(2)}"/><text x="${at.x * L}" y="${at.y * L + px(4.2)}" font-size="${px(12)}" text-anchor="middle">${m.n}</text></g>`);
    }
    // valence problems
    for (const id of this.problems.keys()) {
      const a = this.doc.models?.some((m) => m.atoms.includes(id)) ? undefined : this.idx.atom.get(id);
      if (a) ov.push(`<circle cx="${a.x * L}" cy="${a.y * L}" r="${L * 0.42}" fill="rgba(230,40,40,0.08)" stroke="#e22" stroke-width="${sw}" stroke-dasharray="${3 / this.zoom} ${2 / this.zoom}"/>`);
    }
    // selection (atoms behind a 3D model get a frame around the model instead)
    const hid = this.hiddenAtoms();
    const selAtoms = new Set([...this.selectedAtomIds()].filter((id) => !hid.has(id)));
    for (const m of this.doc.models ?? []) {
      if (!m.atoms.some((id) => this.sel.atoms.has(id)) && this.hover && this.modelAt(this.hover) !== m) continue;
      if (!m.atoms.some((id) => this.sel.atoms.has(id)) && !this.hover) continue;
      const pr = project(this.doc, m, this.morph.get(m.id) ?? 1).filter((q) => q.visible);
      if (!pr.length) continue;
      const pad = 0.35;
      const x0 = (Math.min(...pr.map((q) => q.x)) - pad) * L, y0 = (Math.min(...pr.map((q) => q.y)) - pad) * L;
      const x1 = (Math.max(...pr.map((q) => q.x)) + pad) * L, y1 = (Math.max(...pr.map((q) => q.y)) + pad) * L;
      const on = m.atoms.some((id) => this.sel.atoms.has(id));
      ov.push(`<rect x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}" rx="${6 / this.zoom}" fill="none" stroke="${on ? "#5a82ff" : "rgba(255,150,0,0.9)"}" stroke-width="${sw}" stroke-dasharray="${4 / this.zoom} ${3 / this.zoom}"/>`);
      if (on) ov.push(`<text x="${x0}" y="${y0 - 5 / this.zoom}" font-size="${10 / this.zoom}" fill="#5a82ff" font-family="system-ui">drag to tilt · ${IS_MAC ? "⌘" : "Ctrl"}-drag to move</text>`);
    }
    for (const b of this.doc.bonds) if (this.sel.bonds.has(b.id) && !(hid.has(b.a) && hid.has(b.b))) {
      const A = this.idx.atom.get(b.a)!, B = this.idx.atom.get(b.b)!;
      ov.push(`<line x1="${A.x * L}" y1="${A.y * L}" x2="${B.x * L}" y2="${B.y * L}" stroke="rgba(90,130,255,0.35)" stroke-width="${L * 0.28}" stroke-linecap="round"/>`);
    }
    for (const id of selAtoms) {
      const a = this.idx.atom.get(id);
      if (a) ov.push(`<circle cx="${a.x * L}" cy="${a.y * L}" r="${L * 0.2}" fill="rgba(90,130,255,0.35)"/>`);
    }
    for (const t of this.doc.texts) if (this.sel.texts.has(t.id)) {
      const b = textBoxBounds(this.doc, t);
      ov.push(`<rect x="${b.x0 - 2}" y="${b.y0 - 2}" width="${b.x1 - b.x0 + 4}" height="${b.y1 - b.y0 + 4}" fill="rgba(90,130,255,0.15)" stroke="rgba(90,130,255,0.7)" stroke-width="${sw}"/>`);
    }
    for (const a of this.doc.arrows) if (this.sel.arrows.has(a.id)) {
      if (a.kind === "shape") {
        ov.push(`<rect x="${Math.min(a.x1, a.x2) * L}" y="${Math.min(a.y1, a.y2) * L}" width="${Math.abs(a.x2 - a.x1) * L}" height="${Math.abs(a.y2 - a.y1) * L}" fill="rgba(90,130,255,0.08)" stroke="rgba(90,130,255,0.8)" stroke-width="${sw}" stroke-dasharray="${4 / this.zoom} ${3 / this.zoom}"/>`);
        for (const [x, y] of [[a.x1, a.y1], [a.x2, a.y2]]) ov.push(`<circle cx="${x * L}" cy="${y * L}" r="${4 / this.zoom}" fill="#fff" stroke="#5a82ff" stroke-width="${sw}"/>`);
        continue;
      }
      ov.push(`<line x1="${a.x1 * L}" y1="${a.y1 * L}" x2="${a.x2 * L}" y2="${a.y2 * L}" stroke="rgba(90,130,255,0.35)" stroke-width="${L * 0.25}" stroke-linecap="round"/>`);
      for (const [x, y] of [[a.x1, a.y1], [a.x2, a.y2]]) ov.push(`<circle cx="${x * L}" cy="${y * L}" r="${4 / this.zoom}" fill="#fff" stroke="#5a82ff" stroke-width="${sw}"/>`);
    }
    const curvePath = (g: ReturnType<typeof curveGeom>) =>
      g ? `M${g.p0.x * L} ${g.p0.y * L} C${g.c1.x * L} ${g.c1.y * L} ${g.c2.x * L} ${g.c2.y * L} ${g.p3.x * L} ${g.p3.y * L}` : "";
    const arcPath = (a: Arc) => {
      const span = ((a.a1 - a.a0) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI);
      const q0 = arcPoint(a, a.a0), q1 = arcPoint(a, a.a0 + span);
      return `M${q0.x * L} ${q0.y * L} A${a.r * L} ${a.r * L} 0 ${span > Math.PI ? 1 : 0} 1 ${q1.x * L} ${q1.y * L}`;
    };
    for (const k of this.doc.curves) if (this.sel.curves.has(k.id)) {
      const g = this.curve(k);
      if (!g) continue;
      ov.push(`<path d="${curvePath(g)}" fill="none" stroke="rgba(90,130,255,0.35)" stroke-width="${L * 0.22}" stroke-linecap="round"/>`);
      if (this.sel.curves.size === 1) {
        const m = curveMid(g);
        ov.push(`<circle cx="${m.x * L}" cy="${m.y * L}" r="${5 / this.zoom}" fill="#5a82ff" stroke="#fff" stroke-width="${sw}"><title>Drag to bend</title></circle>`);
        for (const q of [g.p0, g.p3]) ov.push(`<circle cx="${q.x * L}" cy="${q.y * L}" r="${4 / this.zoom}" fill="#fff" stroke="#5a82ff" stroke-width="${sw}"/>`);
      }
    }
    for (const a of this.doc.arcs) if (this.sel.arcs.has(a.id)) ov.push(`<path d="${arcPath(a)}" fill="none" stroke="rgba(90,130,255,0.35)" stroke-width="${L * 0.35}" stroke-linecap="round"/>`);
    if (this.tool.kind === "select" && !this.drag) {
      const b = this.selectionBounds();
      if (b && selAtoms.size + this.sel.texts.size + this.sel.arrows.size + this.sel.curves.size + this.sel.arcs.size > 1) {
        const x0 = b.x0 * L, y0 = b.y0 * L, x1 = b.x1 * L, y1 = b.y1 * L;
        const hs = 5 / this.zoom;
        ov.push(`<rect x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}" fill="none" stroke="#5a82ff" stroke-width="${sw}" stroke-dasharray="${4 / this.zoom} ${3 / this.zoom}"/>`);
        for (const [x, y] of [[x0, y0], [x1, y0], [x0, y1], [x1, y1]]) ov.push(`<rect x="${x - hs}" y="${y - hs}" width="${2 * hs}" height="${2 * hs}" fill="#fff" stroke="#5a82ff" stroke-width="${sw}"/>`);
        const ry = y0 - 26 / this.zoom;
        ov.push(`<line x1="${(x0 + x1) / 2}" y1="${y0}" x2="${(x0 + x1) / 2}" y2="${ry}" stroke="#5a82ff" stroke-width="${sw}"/><circle cx="${(x0 + x1) / 2}" cy="${ry}" r="${hs}" fill="#fff" stroke="#5a82ff" stroke-width="${sw}"/>`);
      }
    }
    // hover
    const h = this.hover && this.modelAt(this.hover) ? null : this.hover;
    if (h && !this.drag) {
      if (h.kind === "atom") {
        const a = this.idx.atom.get(h.id);
        const on = h.h && this.labelBoxes.get(h.id)?.h;
        const at = on ? { x: (on.x0 + on.x1) / 2, y: (on.y0 + on.y1) / 2 } : a && { x: a.x * L, y: a.y * L };
        if (at) ov.push(`<circle cx="${at.x}" cy="${at.y}" r="${L * 0.3}" fill="rgba(255,170,0,0.25)" stroke="rgba(255,150,0,0.9)" stroke-width="${sw}"/>`);
      } else if (h.kind === "bond") {
        const b = this.idx.bond.get(h.id);
        if (b) {
          const A = this.idx.atom.get(b.a)!, B = this.idx.atom.get(b.b)!;
          ov.push(`<line x1="${A.x * L}" y1="${A.y * L}" x2="${B.x * L}" y2="${B.y * L}" stroke="rgba(255,150,0,0.45)" stroke-width="${L * 0.3}" stroke-linecap="round"/>`);
        }
      } else if (h.kind === "text") {
        const t = this.doc.texts.find((x) => x.id === h.id);
        if (t) {
          const b = textBoxBounds(this.doc, t);
          ov.push(`<rect x="${b.x0 - 2}" y="${b.y0 - 2}" width="${b.x1 - b.x0 + 4}" height="${b.y1 - b.y0 + 4}" fill="rgba(255,170,0,0.12)" stroke="rgba(255,150,0,0.9)" stroke-width="${sw}"/>`);
        }
      } else if (h.kind === "curve") {
        const k = this.doc.curves.find((x) => x.id === h.id);
        const g = k && this.curve(k);
        if (g) ov.push(`<path d="${curvePath(g)}" fill="none" stroke="rgba(255,150,0,0.45)" stroke-width="${L * 0.2}" stroke-linecap="round"/>`);
      } else if (h.kind === "arc") {
        const a = this.doc.arcs.find((x) => x.id === h.id);
        if (a) ov.push(`<path d="${arcPath(a)}" fill="none" stroke="rgba(255,150,0,0.4)" stroke-width="${L * 0.35}" stroke-linecap="round"/>`);
      } else if (h.kind === "arrow") {
        const a = this.doc.arrows.find((x) => x.id === h.id);
        if (a?.kind === "shape") ov.push(`<rect x="${Math.min(a.x1, a.x2) * L}" y="${Math.min(a.y1, a.y2) * L}" width="${Math.abs(a.x2 - a.x1) * L}" height="${Math.abs(a.y2 - a.y1) * L}" fill="rgba(255,170,0,0.1)" stroke="rgba(255,150,0,0.9)" stroke-width="${sw}"/>`);
        else if (a) ov.push(`<line x1="${a.x1 * L}" y1="${a.y1 * L}" x2="${a.x2 * L}" y2="${a.y2 * L}" stroke="rgba(255,150,0,0.45)" stroke-width="${L * 0.25}" stroke-linecap="round"/>`);
      }
    }
    // previews
    const d = this.drag;
    const ghost = (pts: Pt[]) => pts.slice(1).map((q, i) => `<line x1="${pts[i].x * L}" y1="${pts[i].y * L}" x2="${q.x * L}" y2="${q.y * L}" stroke="#5a82ff" stroke-width="${Math.max(sw, this.doc.style.lineWidth)}" stroke-linecap="round"/>`).join("");
    if (d?.kind === "bond" && d.moved) {
      const end = this.bondEnd(d.start, d.cur, d.from, false);
      ov.push(ghost([d.start, end.p]));
    } else if (d?.kind === "ring" && this.tool.kind === "ring") {
      const { pts } = this.ringPoints(d.start, d.hit, this.tool.n, d.moved ? d.cur : null);
      ov.push(ghost([...pts, pts[0]]));
    } else if (d?.kind === "curve" && d.moved) {
      const h2 = this.hitTest(d.cur, { skipAtoms: new Set(d.from.kind === "atom" ? [d.from.id] : []), letters: true });
      const to = this.headAt(d.from, d.cur, h2);
      const Q = anchorPoint(this.idx, to)!;
      const g = this.curve({ id: -1, from: d.from, to, ...this.bendFor(d.from, d.start, Q), head: "full" });
      if (g) ov.push(`<path d="${curvePath(g)}" fill="none" stroke="#5a82ff" stroke-width="${Math.max(sw, this.doc.style.arrowWidth)}"/>`);
      if (to.kind === "gap") {
        // the bond it will form
        const A = this.idx.atom.get(to.a)!, B = this.idx.atom.get(to.b)!;
        ov.push(`<line x1="${A.x * L}" y1="${A.y * L}" x2="${B.x * L}" y2="${B.y * L}" stroke="#5a82ff" stroke-width="${sw * 1.5}" stroke-dasharray="${5 / this.zoom} ${4 / this.zoom}"/>`);
      }
      if (to.kind !== "point") ov.push(`<circle cx="${Q.x * L}" cy="${Q.y * L}" r="${L * 0.3}" fill="rgba(90,130,255,0.2)"/>`);
    } else if (d?.kind === "residue") {
      const ang = d.moved ? snapAngle(angleOf(d.start, d.cur), 15) : -Math.PI / 2;
      ov.push(ghost([d.start, polar(d.start, ang, 1.5)]));
    } else if (d?.kind === "chain" && dist(d.start, d.cur) > 0.5) {
      const pts = zigzag(d.start, d.cur);
      ov.push(ghost(pts));
      ov.push(`<text x="${d.cur.x * L + 8 / this.zoom}" y="${d.cur.y * L}" font-size="${12 / this.zoom}" fill="#5a82ff" font-family="system-ui">${pts.length - 1}</text>`);
    } else if (d?.kind === "arrow" && d.moved && this.tool.kind === "arrow" && this.tool.type === "shape") {
      // the real shape at its final size, drawn as it will look
      const id = this.tool.shape ?? "rect";
      let x2 = d.cur.x, y2 = d.cur.y;
      if (SHAPE.get(id)?.square || this.shiftHeld) { const m = Math.max(Math.abs(x2 - d.start.x), Math.abs(y2 - d.start.y)); x2 = d.start.x + Math.sign(x2 - d.start.x || 1) * m; y2 = d.start.y + Math.sign(y2 - d.start.y || 1) * m; }
      const st = this.doc.style;
      ov.push(`<g opacity="0.85">${shapeSVG(id, d.start.x * L, d.start.y * L, x2 * L, y2 * L, this.arrowColor ?? "#000000", st.arrowWidth, fontFamily(st.font))}</g>`);
    } else if (d?.kind === "arrow" && d.moved) {
      const end = polar(d.start, snapAngle(angleOf(d.start, d.cur), 15), dist(d.start, d.cur));
      ov.push(ghost([d.start, end]));
    } else if (d?.kind === "box") {
      if (d.lasso && d.lasso.length > 1) ov.push(`<path d="M${d.lasso.map((q) => `${q.x * L} ${q.y * L}`).join(" L")} Z" fill="rgba(90,130,255,0.08)" stroke="#5a82ff" stroke-width="${sw}" stroke-dasharray="${4 / this.zoom} ${3 / this.zoom}"/>`);
      else {
        const x0 = Math.min(d.start.x, d.cur.x) * L, y0 = Math.min(d.start.y, d.cur.y) * L;
        ov.push(`<rect x="${x0}" y="${y0}" width="${Math.abs(d.cur.x - d.start.x) * L}" height="${Math.abs(d.cur.y - d.start.y) * L}" fill="rgba(90,130,255,0.08)" stroke="#5a82ff" stroke-width="${sw}" stroke-dasharray="${4 / this.zoom} ${3 / this.zoom}"/>`);
      }
    }
    this.svg.innerHTML = `<g class="bg">${bg.join("")}</g><g class="doc">${r.body}</g><g class="overlay">${ov.join("")}</g>`;
  }
}

export function isTyping(e: KeyboardEvent): boolean {
  const t = e.target as HTMLElement | null;
  return !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
}
