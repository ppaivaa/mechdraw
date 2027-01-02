import { atomInfo } from "./model/valence";
import { drawingNotes, idleWedges } from "./model/notes";
import { SHAPES, SHAPE, shapeIcon, type ShapeGroup } from "./render/shapes";
import { createRichEditor, type RichEditor, type RichCommand } from "./editor/richtext";
import "./style.css";
import { Editor, isTyping, type Hit, type Tool } from "./editor/editor";
import { colourPick, panelEdge, panelHidden, shared, sliderize } from "./ui/panel";
import { showMenu, closeMenu, toast, dialog, swatches, esc, type MenuItem } from "./editor/menu";
import { TAG_FILL } from "./render/arctext";
import { atomsInside, pocketOutline, setOutline } from "./render/pocket";
import { parseProfile, profileSize, profileText } from "./render/profile";
import type { Anchor, Arc, Atom, Bond, Doc, Profile, StyleSpec, TextBox } from "./model/types";
import { HALO_COLOURS } from "./model/types";
import { PATTERNS } from "./chem/patterns";
import { bounds, Index, clone, emptyDoc, newId } from "./model/doc";
import { segDist } from "./model/geometry";
import { allStyles, saveUserStyle, COLUMNS, PRESETS } from "./styles/presets";
import { SYMBOLS, tablePosition, ELEMENT_NAMES, elementColour } from "./model/elements";
import { ABBREVIATIONS } from "./chem/abbreviations";
import { POCKET, renderDoc, stubLabelBounds, textBoxBounds, toSVG, labelBoxes } from "./render/svg";
import { fontFamily } from "./render/text";
import { svgToPNG, svgToTIFF } from "./io/png";
import { svgToPDF } from "./io/pdf";
import { writeCDXML } from "./io/cdxml-write";
import { openFile, saveFile, setWindowTitle, isTauri, readPath, recentFiles, noteRecent, readDropped, PICTURE_FILTERS } from "./io/files";
import { readCDXML } from "./io/cdxml";
import { RESIDUES } from "./chem/residues";
import { cycleArcs, reverseArc } from "./render/curves";
import { closeSlot, emptyCycle, fitScale, openSlot, ringOf, slotBox } from "./mechanism/slots";
import { History } from "./editor/history";
import { copyFigure, readClipboardPicture, readClipboardText } from "./io/clipboard";
import { deleteTemplate, renameTemplate, saveTemplate, templates, type Template } from "./io/templates";
import { IS_MAC, MOD, SHIFT_MOD } from "./platform";
import { compoundNumbers, makeVariant, newCompound, numbered, retyped } from "./model/compounds";
import { addPicture, packPictures, pictureData, unpackPictures } from "./model/pictures";
import { drawingIn, drawingText, intoPNG, intoSVG, parseDrawing } from "./io/embed";
import { bytesToPicture, loadImage, pictureSize } from "./io/picture";
import { detachConditions } from "./render/conditions";
import type { StereoLabels } from "./model/types";

declare const __APP_VERSION__: string;
const APP_VERSION = typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "dev";

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as T;
const svg = $("#canvas") as unknown as SVGSVGElement;
const ed = new Editor(svg);
const chem = () => import("./chem/rdkit");

let filePath: string | undefined;
let fileName = "Untitled.mechdraw";

// ---------------------------------------------------------------- tools palette

const ICON = {
  next: `<path d="M4 7.5c3-4 8-4 10.5-.5"/><path d="M15.6 9.6l-3-1.6 3.4-1.9z" fill="currentColor"/><path d="M4 17h13"/><path d="M20.5 17l-4.5-2.2v4.4z" fill="currentColor"/>`,
  templates: `<rect x="4" y="4" width="16" height="16" rx="2.5"/><path d="M12 7.6l3.8 2.2v4.4L12 16.4l-3.8-2.2V9.8z"/>`,
  select: `<path d="M6 3l12 8-5 1.5L16 19l-2.5 1-3-6.5L6 17z"/>`,
  tilt: `<path d="M3.5 10.5l9-4.5 8 3-9 4.5z"/><path d="M5 16c3.5 3 10.5 3.2 14.5-.5"/><path d="M21 14l-.4 3.8-3.5-1.4z" fill="currentColor"/>`,
  lasso: `<path d="M12 5c5 0 8 2 8 4.5S16.5 14 12 14 4 12 4 9.5 7 5 12 5z" stroke-dasharray="2.2 1.8"/><path d="M7 13c-1 2 0 3.5 1.5 3.5S10 18 8.5 20"/>`,
  single: `<path d="M4 18L20 6"/>`,
  ptable: `<path d="M3 6h3v3H3zM18 6h3v3h-3zM3 10h3v3H3zM6.5 10h3v3h-3zM14.5 10h3v3h-3zM18 10h3v3h-3zM3 14h3v3H3zM6.5 14h3v3h-3zM10 14h4v3h-4zM14.5 14h3v3h-3zM18 14h3v3h-3z" stroke-width="1.1"/>`,
  hybrid: `<path d="M4 16L18 5"/><path d="M7 19L21 8" stroke-dasharray="2.6 2.2"/>`,
  double: `<path d="M4 16L18 5M7 19L21 8"/>`,
  triple: `<path d="M3 15L17 4M5 18L19 7M7 21L21 10"/>`,
  wedge: `<path d="M4 19L20 7l-2-3z" fill="currentColor"/>`,
  hash: `<path d="M6 16.5l1 1.3M9 13.6l2 2.6M12 10.6l3 3.8M15 7.6l4 5"/>`,
  wavy: `<path d="M3 17c2-4 4 2 6-2s4 2 6-2 4 2 6-2"/>`,
  bold: `<path d="M4 18L20 6" stroke-width="4.5"/>`,
  dative: `<path d="M4 18L18 7.5"/><path d="M20 6l-6 1.5 3 3z" fill="currentColor"/>`,
  hbond: `<path d="M4 18L20 6" stroke-dasharray="1.2 3"/>`,
  dashed: `<path d="M4 18L20 6" stroke-dasharray="4 3"/>`,
  chain: `<path d="M2 15l5-6 5 6 5-6 5 6"/>`,
  text: `<path d="M6 5h12M12 5v14M9 19h6"/>`,
  erase: `<path d="M4 15l8-9 8 8-5 5H9z"/><path d="M9 19h11"/>`,
  plus: `<circle cx="12" cy="12" r="8"/><path d="M12 8v8M8 12h8"/>`,
  minus: `<circle cx="12" cy="12" r="8"/><path d="M8 12h8"/>`,
  lp: `<circle cx="9" cy="12" r="2" fill="currentColor"/><circle cx="15" cy="12" r="2" fill="currentColor"/>`,
  rad: `<circle cx="12" cy="12" r="2.4" fill="currentColor"/>`,
  arrow: `<path d="M3 12h16"/><path d="M21 12l-5-3v6z" fill="currentColor"/>`,
  eq: `<path d="M3 9h16l-4-3M21 15H5l4 3"/>`,
  res: `<path d="M5 12h14"/><path d="M21 12l-4-3v6zM3 12l4-3v6z" fill="currentColor"/>`,
  curved: `<path d="M4 18C5 7 15 4 19 10"/><path d="M20.5 12.5l-4.6-1.2 3.6-3z" fill="currentColor"/>`,
  fishhook: `<path d="M4 18C5 7 15 4 19 10"/><path d="M20.5 12.5l-4.6-1.2 1.8-1.5z" fill="currentColor"/>`,
  line: `<path d="M3 12h18" stroke-dasharray="3 2.5"/>`,
  retro: `<path d="M3 10h15M3 14h15M15 6.5l5.5 5.5-5.5 5.5"/>`,
  noreact: `<path d="M3 12h16"/><path d="M21 12l-5-3v6z" fill="currentColor"/><path d="M9 9l5 6M14 9l-5 6"/>`,
  unequal: `<path d="M3 9.5h16l-4-3M17 14.5H8l4 3"/>`,
  fork: `<path d="M2.5 12h6c4 0 4-6 8.500-6M8.500 12c4 0 4 6 8.500 6"/><path d="M21 6l-4.500-2.300v4.600zM21 18l-4.500-2.300v4.600z" fill="currentColor"/>`,
  pocket: `<path d="M6 5c4-3 6 0 9-.5s6 2 5 6-1 8-5 8.500-4-1.500-7 0-5.500-2-5-6.500S3.500 7 6 5z" fill="currentColor" fill-opacity=".12"/><path d="M9 12.500l3-2 3 2"/>`,
  profile: `<path d="M3 15.500h3.500M9 6h3.500M15 18.500H21M6.500 15.500L9 6M12.500 6L15 18.500"/>`,
  twin: `<circle cx="7.200" cy="12" r="4.700"/><circle cx="16.800" cy="12" r="4.700"/><circle cx="12" cy="12" r="1.600" fill="currentColor"/>`,
  bent: `<path d="M4 6l8 11 6-8"/><path d="M20 5.5l-.5 5.5-4.5-2.8z" fill="currentColor"/>`,
  dipole: `<path d="M5 12h14M5 8.5v7"/><path d="M21 12l-5-3v6z" fill="currentColor"/>`,
  halfhead: `<path d="M3 12h16"/><path d="M21 12l-6-3.5v3.5z" fill="currentColor"/>`,
  residue: `<path d="M5 20c1.5-1 3 1 4.5 0s3 1 4.5 0"/><path d="M9.5 20V13l4-3v-4"/><circle cx="13.5" cy="4.5" r="1.6"/>`,
  aa: `<path d="M4 17l4-2.5 4 2.5 4-2.5"/><path d="M8 14.5V9"/><path d="M16 14.5V11"/><circle cx="8" cy="7" r="2"/><path d="M16 11l2.5-2"/><text class="t" x="19.5" y="22" font-size="7" fill="currentColor" stroke="none">aa</text>`,
  cycle: `<path d="M14.93 5.42A7.2 7.2 0 0 1 19.16 11.25"/><path d="M19.37 13.24L17.57 11.41L20.75 11.08z" fill="currentColor" stroke="none"/><circle cx="18.24" cy="15.60" r="1.7" fill="currentColor" stroke="none"/><path d="M16.23 17.82A7.2 7.2 0 0 1 9.07 18.58"/><path d="M7.24 17.76L9.72 17.12L8.42 20.04z" fill="currentColor" stroke="none"/><circle cx="5.76" cy="15.60" r="1.7" fill="currentColor" stroke="none"/><path d="M4.84 12.75A7.2 7.2 0 0 1 7.77 6.18"/><path d="M9.39 5.00L8.71 7.47L6.83 4.88z" fill="currentColor" stroke="none"/><circle cx="12.00" cy="4.80" r="1.7" fill="currentColor" stroke="none"/>`,
};
const ring = (n: number, arom = false) => {
  const pts = Array.from({ length: n }, (_, i) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / n + (n % 2 ? 0 : Math.PI / n);
    return [12 + 9 * Math.cos(a), 11.5 + 9 * Math.sin(a)];
  });
  return `<path d="M${pts.map((p) => p.join(" ")).join("L")}Z"/>` + (arom ? `<circle cx="12" cy="11.5" r="4.6"/>` : "");
};

interface ToolDef {
  tool: Tool;
  icon: string;
  /** Short name, shown in the hover hint and the current-tool strip. */
  name: string;
  /** How to use it. */
  title: string;
  key?: string;
}
const T = (tool: Tool, icon: string, name: string, title: string, key?: string): ToolDef => ({ tool, icon, name, title, key });

const EDIT_TOOLS = [
  T({ kind: "select" }, ICON.select, "Select", "Move, resize, rotate. Double-click selects a whole molecule; Alt-drag lassos.", "V"),
  T({ kind: "select", lasso: true }, ICON.lasso, "Lasso select", "Draw a loop around what you want to select. Shift adds to the selection.", "L"),
  T({ kind: "erase" }, ICON.erase, "Eraser", "Click atoms, bonds, arrows or text to delete them.", "E"),
  T({ kind: "tilt3d" }, ICON.tilt, "3D tilt", "Select a drawing, then drag: sideways turns it about the vertical axis, up or down about the horizontal one.", "Y"),
];
const MAIN_BONDS = [
  T({ kind: "bond", order: 1, style: "plain" }, ICON.single, "Single bond", "Click or drag. Click a bond to cycle single, double, triple.", "1"),
  T({ kind: "bond", order: 2, style: "plain" }, ICON.double, "Double bond", "Click a double bond to move its second line.", "2"),
  T({ kind: "bond", order: 3, style: "plain" }, ICON.triple, "Triple bond", "", "3"),
  T({ kind: "bond", order: 1.5, style: "plain" }, ICON.hybrid, "Hybrid bond", "Delocalised (order 1.5): one full and one dashed line, for resonance."),
];
const MORE_BONDS = [
  T({ kind: "bond", order: 1, style: "wedge" }, ICON.wedge, "Wedge", "Click again to flip.", "W"),
  T({ kind: "bond", order: 1, style: "hash" }, ICON.hash, "Hashed wedge", "Click again to flip.", "H"),
  T({ kind: "bond", order: 1, style: "wavy" }, ICON.wavy, "Wavy bond", "Unknown stereochemistry."),
  T({ kind: "bond", order: 1, style: "bold" }, ICON.bold, "Bold bond", ""),
  T({ kind: "bond", order: 1, style: "dative" }, ICON.dative, "Dative bond", "Coordination bond, drawn as an arrow."),
  T({ kind: "bond", order: 1, style: "hbond" }, ICON.hbond, "Hydrogen bond", "Dotted; not counted for valence."),
  T({ kind: "bond", order: 1, style: "dashed" }, ICON.dashed, "Partial bond", "Dashed: a bond forming or breaking."),
];
const CHAIN_TOOL = T({ kind: "chain" }, ICON.chain, "Chain", "Drag to draw a zig-zag chain.", "C");
const TEXT_TOOLS = [
  T({ kind: "text" }, ICON.text, "Text", "Click an atom to type its label, or empty space for a caption.", "T"),
];
const CHARGE_TOOLS = [
  T({ kind: "charge", d: 1 }, ICON.plus, "Positive charge", "Click an atom to add +."),
  T({ kind: "charge", d: -1 }, ICON.minus, "Negative charge", "Click an atom to add −."),
  T({ kind: "lonepair" }, ICON.lp, "Lone pairs", "Click an atom to add up to 3."),
  T({ kind: "radical" }, ICON.rad, "Unpaired electron", "Click an atom to add a radical dot (click again for two)."),
];
const ARROW_TOOLS = [
  T({ kind: "arrow", type: "reaction" }, ICON.arrow, "Forward", "Drag to draw. Thickness, heads and direction are in the side panel.", "A"),
  T({ kind: "arrow", type: "reaction", side: "in" }, `<path d="M3 15h15"/><path d="M21 15l-4-2.5v5z" fill="currentColor"/><path d="M5 5q3 10 7 10"/>`, "Reagent in", "A molecule joins the step (e.g. H₂O in). Put its name at the branch."),
  T({ kind: "arrow", type: "reaction", side: "out" }, `<path d="M3 9h15"/><path d="M21 9l-4-2.5v5z" fill="currentColor"/><path d="M9 9q4 0 6.5 8"/><path d="M16.4 20l-2.9-2.6 3.6-1z" fill="currentColor"/>`, "By-product out", "A molecule leaves the step (e.g. EtOH out)."),
  T({ kind: "arrow", type: "reaction", side: "both" }, `<path d="M2 12h16"/><path d="M21 12l-4-2.5v5z" fill="currentColor"/><path d="M3 3.5q2 8.5 5 8.5"/><path d="M11 12q3 0 4.5 7"/><path d="M16.2 21.5l-2.8-2.4 3.4-1.1z" fill="currentColor"/>`, "In and out", "One molecule joins and another leaves (H₂O in, EtOH out)."),
  T({ kind: "arrow", type: "equilibrium" }, ICON.eq, "Equilibrium", "Drag to draw."),
  T({ kind: "arrow", type: "resonance" }, ICON.res, "Resonance", "Drag to draw."),
  T({ kind: "arrow", type: "retro" }, ICON.retro, "Retrosynthesis", "Drag to draw."),
  T({ kind: "arrow", type: "noreaction" }, ICON.noreact, "No reaction", "Drag to draw."),
  T({ kind: "arrow", type: "unequal" }, ICON.unequal, "Unequal equilibrium", "Drag to draw."),
  T({ kind: "arrow", type: "bent" }, ICON.bent, "Bent", "Drag from start to end; set the bend in the side panel."),
  T({ kind: "arrow", type: "fork" }, ICON.fork, "Two paths", "One species that reacts in two ways. Name them in the side panel."),
  T({ kind: "arrow", type: "line" }, ICON.line, "Line", "Dashed by default; for stage dividers."),
];
const FLOW_ARROWS = [
  T({ kind: "arrow", type: "dipole" }, ICON.dipole, "Dipole", "Drag from δ+ to δ−."),
  T({ kind: "arrow", type: "half" }, ICON.halfhead, "Half head", "Drag to draw."),
];
const shapeTools = (group: ShapeGroup) => SHAPES.filter((d) => d.group === group).map((d) =>
  T({ kind: "arrow", type: "shape", shape: d.id }, shapeIcon(d.id), d.name, d.group === "symbol" || d.group === "orbital" ? "Click to place; drag a corner to resize." : "Drag to draw; click for a default size. Shift keeps it square."));
const MECH_TOOLS = [
  T({ kind: "curved", head: "full" }, ICON.curved, "Curved arrow", "Electron pair. Drag from a bond, atom or lone pair to where the electrons go; drag the blue dot to bend it."),
  T({ kind: "curved", head: "half" }, ICON.fishhook, "Fishhook arrow", "One electron."),
];
const ALL_TOOLS = [...EDIT_TOOLS, ...MAIN_BONDS, ...MORE_BONDS, CHAIN_TOOL, ...TEXT_TOOLS, ...CHARGE_TOOLS, ...ARROW_TOOLS, ...FLOW_ARROWS, ...MECH_TOOLS, ...SHAPES.map((d) => T({ kind: "arrow", type: "shape", shape: d.id }, shapeIcon(d.id), d.name, ""))];

/** Cyclohexane chair: three pairs of parallel bonds at 50°, −20° and 15° (bond units, centred). */
const CHAIR: [number, number][] = [[-1.274, 0.341], [-0.631, -0.425], [0.308, -0.083], [1.274, -0.341], [0.631, 0.425], [-0.308, 0.083]];
const RING6: [number, number][] = [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0]];
const chairTool = (mirror: boolean): Tool => ({ kind: "template", name: mirror ? "Chair (flipped)" : "Chair", pts: CHAIR.map(([x, y]) => [mirror ? -x : x, y]), bonds: RING6 });
const chairIcon = (mirror: boolean) => `<path d="M${CHAIR.map(([x, y]) => `${(12 + (mirror ? -x : x) * 8).toFixed(1)} ${(12 + y * 8).toFixed(1)}`).join("L")}Z"/>`;

const RINGS: ToolDef[] = [
  T({ kind: "ring", n: 6, aromatic: true }, ring(6, true), "Benzene", "Click empty space, an atom (spiro) or a bond (fused).", "R"),
  T({ kind: "ring", n: 6, aromatic: false, mark: "circle" }, `<path d="M${[0, 1, 2, 3, 4, 5].map((i) => { const a = (i * Math.PI) / 3 + Math.PI / 6; return `${(12 + 9 * Math.cos(a)).toFixed(1)} ${(11.5 + 9 * Math.sin(a)).toFixed(1)}`; }).join("L")}Z"/><circle cx="12" cy="11.5" r="5.2"/>`, "Benzene (circle)", "Delocalised drawing: hybrid bonds with a circle inside."),
  T({ kind: "ring", n: 6, aromatic: false, mark: "dashed" }, `<path d="M${[0, 1, 2, 3, 4, 5].map((i) => { const a = (i * Math.PI) / 3 + Math.PI / 6; return `${(12 + 9 * Math.cos(a)).toFixed(1)} ${(11.5 + 9 * Math.sin(a)).toFixed(1)}`; }).join("L")}Z"/><circle cx="12" cy="11.5" r="5.2" stroke-dasharray="2 1.6"/>`, "Delocalised ring (dashed)", "Hybrid bonds with a dashed circle; add a charge sign in the side panel."),
  T({ kind: "ring", n: 3, aromatic: false }, ring(3), "Cyclopropane", ""),
  T({ kind: "ring", n: 4, aromatic: false }, ring(4), "Cyclobutane", ""),
  T({ kind: "ring", n: 5, aromatic: false }, ring(5), "Cyclopentane", ""),
  T({ kind: "ring", n: 6, aromatic: false }, ring(6), "Cyclohexane", ""),
  T({ kind: "ring", n: 7, aromatic: false }, ring(7), "Cycloheptane", ""),
  T({ kind: "ring", n: 8, aromatic: false }, ring(8), "Cyclooctane", ""),
  T(chairTool(false), chairIcon(false), "Cyclohexane chair", "Click to place; click an atom to attach it there."),
  T(chairTool(true), chairIcon(true), "Cyclohexane chair (flipped)", "Click to place; click an atom to attach it there."),
];

/** Common groups, by family. Labels use the same markup as atom labels (CO2H reads CO₂H). */
const GROUPS: [string, string[]][] = [
  ["Alkyl & aryl", ["CH3", "Et", "iPr", "tBu", "Ph", "Bn"]],
  ["Oxygen", ["OH", "OMe", "OEt", "OAc", "OPh", "OBn", "OTs", "OTBS"]],
  ["Carbonyl", ["CHO", "Ac", "CO2H", "CO2Me", "CO2Et", "CONH2", "Bz"]],
  ["Nitrogen", ["NH2", "NHMe", "NMe2", "NHAc", "NO2", "CN", "NHBoc"]],
  ["Other", ["SH", "SMe", "SO3H", "OPO3H2", "CF3", "Ts", "TMS", "Boc", "Cbz", "Fmoc"]],
];
const groupHTML = (l: string) => esc(l).replace(/(\d+)/g, "<sub>$1</sub>");

let lastRing: ToolDef = RINGS[0];
let lastGroup = "CH3";

/** A small panel of choices beside a side-bar button; it closes on a pick, a click elsewhere or Esc. */
function flyout(anchor: HTMLElement, build: (el: HTMLElement, close: () => void) => void) {
  document.querySelector(".flyout")?.remove();
  const el = document.createElement("div");
  el.className = "flyout";
  const close = () => { el.remove(); document.removeEventListener("pointerdown", outside, true); document.removeEventListener("keydown", key); };
  const outside = (e: Event) => { if (!el.contains(e.target as Node) && !anchor.contains(e.target as Node)) close(); };
  const key = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
  build(el, close);
  document.body.appendChild(el);
  const r = anchor.getBoundingClientRect();
  el.style.left = Math.max(r.right, $("#tools").getBoundingClientRect().right) + 6 + "px";
  el.style.top = Math.max(8, Math.min(r.top, window.innerHeight - el.offsetHeight - 8)) + "px";
  document.addEventListener("pointerdown", outside, true);
  document.addEventListener("keydown", key);
}

function ringFlyout(anchor: HTMLElement) {
  flyout(anchor, (el, close) => {
    el.innerHTML = `<div class="fly-title">Rings <span class="muted small">Click empty space, an atom (spiro) or a bond (fused)</span></div><div class="fly-grid"></div>`;
    const grid = el.querySelector(".fly-grid")!;
    for (const t of RINGS) {
      const b = document.createElement("button");
      b.className = "tool" + (JSON.stringify(t.tool) === JSON.stringify(ed.tool) ? " on" : "");
      tip(b, t.name, t.title, t.key);
      b.innerHTML = `<svg viewBox="0 0 24 24">${t.icon}</svg>`;
      b.addEventListener("click", () => { lastRing = t; ed.setTool(t.tool); close(); });
      grid.appendChild(b);
    }
  });
}

/** The user's own templates: click one to insert it, or save the selection as a new one. */
function templateFlyout(anchor: HTMLElement) {
  flyout(anchor, (el, close) => {
    el.classList.add("templates");
    const fill = () => {
      const list = templates();
      el.innerHTML = `<div class="fly-title">My templates <span class="muted small">${list.length ? "Click one to insert it" : "Nothing here yet. Select a structure, a triad or a whole cycle and save it to insert it again later."}</span></div><div class="fly-grid"></div>`;
      const grid = el.querySelector(".fly-grid")!;
      for (const t of list) {
        const card = document.createElement("div");
        card.className = "tpl";
        card.innerHTML = `<button class="pick" title="Insert ${esc(t.name)}"><span class="thumb">${thumbnail(t.doc)}</span><span class="name">${esc(t.name)}</span></button><button class="more" title="Rename or delete" aria-label="Rename or delete ${esc(t.name)}">⋯</button>`;
        card.querySelector(".pick")!.addEventListener("click", () => { close(); placeTemplate(t); });
        card.querySelector(".more")!.addEventListener("click", async () => {
          close();
          const name = await askTemplateName("Edit template", t.name, true);
          if (name === "delete") { deleteTemplate(t.id); toast(`“${t.name}” deleted`); }
          else if (name) renameTemplate(t.id, name.slice(1));
        });
        grid.appendChild(card);
      }
      const save = document.createElement("button");
      save.className = "tb save-tpl";
      save.textContent = "Save selection as template…";
      save.disabled = !ed.hasSelection;
      save.title = ed.hasSelection ? "" : "Select something in the drawing first";
      save.addEventListener("click", () => { close(); void keepTemplate(); });
      el.appendChild(save);
    };
    fill();
  });
}

/** A small picture of a drawing, scaled to fit its box. */
const thumbnail = (doc: Doc) => toSVG({ ...emptyDoc(), ...doc }).replace(/^<\?xml.*?\?>\s*/, "").replace(/width="[\d.]+pt" height="[\d.]+pt"/, 'width="100%" height="100%"');

/** Resolves to "=name", "delete", or null when cancelled. */
async function askTemplateName(title: string, value: string, canDelete = false): Promise<string | null> {
  let name = value;
  const res = await dialog(
    `<h2>${esc(title)}</h2>
     <label class="stack">Name<input name="n" maxlength="60" value="${esc(value)}" placeholder="Catalytic triad" autocomplete="off"></label>
     <div class="actions">${canDelete ? `<button value="delete">Delete</button><span style="flex:1"></span>` : ""}<button value="">Cancel</button><button value="ok" class="primary">Save</button></div>`,
    (d) => {
      const i = d.querySelector<HTMLInputElement>("[name=n]")!;
      setTimeout(() => i.select());
      i.addEventListener("input", () => (name = i.value));
      i.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); d.close("ok"); } });
    },
  );
  return res === "delete" ? "delete" : res === "ok" && name.trim() ? "=" + name.trim() : null;
}

async function keepTemplate() {
  if (!ed.hasSelection) return toast("Select what you want to keep as a template first");
  const doc = ed.selectionDoc();
  const answer = await askTemplateName("Save as template", "");
  if (!answer) return;
  const name = answer.slice(1);
  if (templates().some((t) => t.name === name) && (await dialog(`<h2>Replace “${esc(name)}”?</h2><p>You already have a template with this name.</p><div class="actions"><button value="">Cancel</button><button value="ok" class="primary">Replace</button></div>`)) !== "ok") return;
  try {
    saveTemplate(name, doc);
    toast(`“${name}” saved in My templates`);
  } catch { toast("There is no room left for templates. Delete some and try again.", 5000); }
}

/** Put a template in the middle of the view, selected so it can be moved straight away. */
function placeTemplate(t: Template) {
  const b = renderDoc({ ...emptyDoc(), ...t.doc }).bbox, L = t.doc.style.bondLength;
  const r = svg.getBoundingClientRect();
  const c = ed.toDoc({ clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 });
  ed.insertDoc(t.doc, c.x - (b.x0 + b.x1) / 2 / L, c.y - (b.y0 + b.y1) / 2 / L);
  ed.setTool({ kind: "select" });
}

function templateItems(): MenuItem[] {
  return [
    ...templates().map((t) => ({ label: t.name, action: () => placeTemplate(t) })),
    ...(templates().length ? [{ sep: true } as MenuItem] : []),
    { label: "Save selection as template…", action: () => void keepTemplate() },
  ];
}

function groupFlyout(anchor: HTMLElement) {
  flyout(anchor, (el, close) => {
    el.classList.add("groups");
    el.innerHTML = `<div class="fly-title">Groups <span class="muted small">Click an end atom to replace it, any other atom to attach, or empty space</span></div>`;
    for (const [fam, labels] of GROUPS) {
      const row = document.createElement("div");
      row.className = "fly-row";
      row.innerHTML = `<span>${esc(fam)}</span><div class="fly-grid"></div>`;
      for (const l of labels) {
        const b = document.createElement("button");
        b.className = "grp" + (ed.tool.kind === "group" && ed.tool.label === l ? " on" : "");
        b.innerHTML = groupHTML(l);
        b.title = ABBREVIATIONS[l]?.smiles ? `${l} (${ABBREVIATIONS[l].smiles.replace("*", "–")})` : l;
        b.addEventListener("click", () => { lastGroup = l; ed.setTool({ kind: "group", label: l }); close(); });
        row.lastElementChild!.appendChild(b);
      }
      el.appendChild(row);
    }
  });
}

// ---------------------------------------------------------------- hover hints

let tipEl: HTMLElement | null = null;
let tipTimer = 0;

/** A styled hover hint: name, shortcut and how to use it. Replaces the slow native tooltip. */
function tip(el: HTMLElement, name: string, how = "", key?: string) {
  el.removeAttribute("title");
  el.setAttribute("aria-label", name);
  el.addEventListener("mouseenter", () => {
    clearTimeout(tipTimer);
    tipTimer = window.setTimeout(() => {
      tipEl?.remove();
      tipEl = document.createElement("div");
      tipEl.className = "tip";
      tipEl.innerHTML = `<b>${esc(name)}</b>${key ? `<kbd>${esc(key)}</kbd>` : ""}${how ? `<div>${esc(how)}</div>` : ""}`;
      document.body.appendChild(tipEl);
      const r = el.getBoundingClientRect();
      const side = el.closest("#tools") ? "right" : "below";
      tipEl.style.left = (side === "right" ? r.right + 10 : Math.min(r.left, window.innerWidth - tipEl.offsetWidth - 8)) + "px";
      tipEl.style.top = (side === "right" ? r.top + r.height / 2 - tipEl.offsetHeight / 2 : r.bottom + 8) + "px";
    }, 380);
  });
  const hide = () => { clearTimeout(tipTimer); tipEl?.remove(); tipEl = null; };
  el.addEventListener("mouseleave", hide);
  el.addEventListener("pointerdown", hide);
}

// ---------------------------------------------------------------- side bar

const COLLAPSE_KEY = "mechdraw.collapsed";
const collapsed = new Set<string>(JSON.parse(localStorage.getItem(COLLAPSE_KEY) || "[]"));
let lastArrow: ToolDef = ARROW_TOOLS[0];
let lastSymbol: ToolDef = CHARGE_TOOLS[0];
const lastShape: Partial<Record<ShapeGroup, ToolDef>> = {};
let lastMoreBond: ToolDef = MORE_BONDS[0];

/** Name and hint of the tool in use, for the strip at the top of the side bar. */
function currentTool(): { icon: string; name: string; how: string } {
  const t = ed.tool;
  const def = [...ALL_TOOLS, ...RINGS].find((d) => JSON.stringify(d.tool) === JSON.stringify(t));
  if (def) return { icon: def.icon, name: def.name, how: def.title };
  if (t.kind === "atom") return { icon: `<text class="t" x="12" y="16.5" text-anchor="middle" fill="currentColor" stroke="none">${esc(t.el)}</text>`, name: ELEMENT_NAMES[t.el] ?? t.el, how: "Click atoms to change them; click empty space for a new one." };
  if (t.kind === "group") return { icon: ICON.text, name: t.label, how: "Click an end atom to replace it, another atom to attach, or empty space." };
  if (t.kind === "residue") return { icon: ICON.residue, name: t.r.name, how: "Click to place, drag to point the side chain." };
  if (t.kind === "template") return { icon: chairIcon(false), name: t.name, how: "Click to place." };
  return { icon: "", name: "", how: "" };
}

function renderTools() {
  const nav = $("#tools");
  nav.innerHTML = "";
  const cur = currentTool();
  const strip = document.createElement("div");
  strip.className = "current";
  strip.innerHTML = `<svg viewBox="0 0 24 24">${cur.icon}</svg><div><b>${esc(cur.name)}</b><span>${esc(cur.how)}</span></div>`;
  nav.appendChild(strip);
  let box: HTMLElement = nav;
  const section = (name: string) => {
    const sec = document.createElement("section");
    sec.className = "sec" + (collapsed.has(name) ? " closed" : "");
    const head = document.createElement("button");
    head.className = "sec-head";
    head.innerHTML = `<span>${esc(name)}</span><svg viewBox="0 0 12 12"><path d="M3 4.5l3 3 3-3"/></svg>`;
    head.addEventListener("click", () => {
      if (collapsed.has(name)) collapsed.delete(name); else collapsed.add(name);
      localStorage.setItem(COLLAPSE_KEY, JSON.stringify([...collapsed]));
      sec.classList.toggle("closed");
    });
    const grid = document.createElement("div");
    grid.className = "sec-grid";
    sec.append(head, grid);
    nav.appendChild(sec);
    box = grid;
  };
  const same = (t: Tool) => JSON.stringify(t) === JSON.stringify(ed.tool);
  const add = (icon: string, name: string, how: string, on: boolean, click: (b: HTMLElement) => void, more = false, key?: string) => {
    const b = document.createElement("button");
    b.className = "tool" + (on ? " on" : "") + (more ? " more" : "");
    b.innerHTML = icon.startsWith("<span") ? icon : `<svg viewBox="0 0 24 24">${icon}</svg>`;
    tip(b, name, how, key);
    b.addEventListener("click", () => click(b));
    box.appendChild(b);
    return b;
  };
  const tools = (list: ToolDef[]) => list.forEach((t) => add(t.icon, t.name, t.title, same(t.tool), () => ed.setTool(t.tool), false, t.key));

  section("Edit");
  tools(EDIT_TOOLS);
  section("Bonds");
  tools(MAIN_BONDS);
  const special = MORE_BONDS.find((t) => same(t.tool));
  if (special) lastMoreBond = special;
  add(lastMoreBond.icon, "More bonds", "Wedge, hashed wedge, wavy, bold, dative, hydrogen and partial bonds", !!special, (b) => toolFlyout(b, "Bonds", MORE_BONDS, (t) => (lastMoreBond = t)), true);
  section("Rings");
  tools([CHAIN_TOOL]);
  const ringOn = RINGS.find((r) => same(r.tool));
  if (ringOn) lastRing = ringOn;
  add(lastRing.icon, "Rings", "Benzene, 3- to 8-membered rings and cyclohexane chairs", !!ringOn, (b) => ringFlyout(b), true);
  section("Atoms & text");
  tools(TEXT_TOOLS);
  const other = ed.tool.kind === "atom";
  add(other && ed.tool.kind === "atom" ? `<span class="t">${ed.tool.el}</span>` : ICON.ptable, "Element", "Pick any element, then click atoms to change them (or hover an atom and type N, O, S…)", other, async () => {
    const el = await pickElement();
    if (el) ed.setTool({ kind: "atom", el });
  });
  const g = ed.tool.kind === "group" ? ed.tool.label : lastGroup;
  add(`<span class="t small-sub">${groupHTML(g)}</span>`, "Groups", "CH3, OMe, CO2H, NO2, Boc…", ed.tool.kind === "group", (b) => groupFlyout(b), true);
  section("Arrows & Symbols");
  const allArrows = [...ARROW_TOOLS, ...FLOW_ARROWS, ...MECH_TOOLS];
  const arrowOn = allArrows.find((t) => same(t.tool));
  if (arrowOn) lastArrow = arrowOn;
  add(lastArrow.icon, "Arrows", "Reaction, equilibrium, resonance, retrosynthesis, no reaction, bent, dipole, curved…", !!arrowOn, (b) => toolFlyout(b, "Arrows", [["Reaction", ARROW_TOOLS], ["Electron flow", [...FLOW_ARROWS, ...MECH_TOOLS]]], (t) => (lastArrow = t)), true);
  // symbols: charges, lone pairs and radicals that belong to an atom (and count in the chemistry check),
  // then free-standing symbols (δ+, ⊕, ‡…) that are placed beside an atom
  {
    const syms = shapeTools("symbol");
    const all = [...CHARGE_TOOLS, ...syms];
    const on = all.find((t) => same(t.tool));
    if (on) lastSymbol = on;
    add(lastSymbol.icon, "Symbols", "Charges, lone pairs and radicals on atoms; δ+ δ−, ⊕ ⊖, ‡, attachment points", !!on, (b) => toolFlyout(b, "Symbols", [["On an atom (counted by Check drawing)", CHARGE_TOOLS], ["Free symbols", syms]], (t) => (lastSymbol = t)), true);
  }
  section("Shapes");
  // shapes: one flyout button per family, showing the last one used
  for (const [group, label, how] of [["rect", "Rectangles", "Outline, dashed, filled, rounded, square"], ["bracket", "Brackets", "Square, round and curly brackets, transition state ‡"], ["orbital", "Orbitals", "s, σ, p, sp³, d orbitals"]] as const) {
    const list = shapeTools(group);
    const on = list.find((t) => same(t.tool));
    if (on) lastShape[group] = on;
    const shown = lastShape[group] ?? list[0];
    add(shown.icon, label, how, !!on, (b) => toolFlyout(b, label, [["", list]], (t) => (lastShape[group] = t)), true);
  }
  section("Mechanism");
  tools(MECH_TOOLS);
  add(ICON.cycle, "Catalytic cycle", "Arcs around a circle; places selected molecules on it", false, () => void cycleDialog());
  add(ICON.twin, "Linked cycles", "Two cycles that touch, with a tag such as SET or HAT between them", false, () => void twinDialog());
  add(ICON.pocket, "Active-site pocket", "An outline moulded around the selected substrate and residues", false, () => addPocket());
  add(ICON.profile, "Energy profile", "Type the states and their ΔG values, and the diagram draws itself", false, () => void profileDialog());
  add(ICON.next, "Draw next step", "Follow the curved arrows on the selected species and draw what they give", false, () => void drawNextStep(), false, `${MOD}↩`);
  section("Biochemistry");
  add(ICON.aa, "Amino acids", "Add one (side chain, residue, free, zwitterion) or build a peptide", false, (b) => void aminoPicker(b)).id = "aa-tool";
  add(ICON.residue, "Residue on a stub", ed.tool.kind === "residue" ? `${ed.tool.r.name}: click to place, drag to point the side chain` : "Click to place a side chain on a wavy backbone stub", ed.tool.kind === "residue", (b) => {
    const r = b.getBoundingClientRect();
    showMenu(residueItems(), r.right + 4, r.top);
  });
  section("My templates");
  add(ICON.templates, "My templates", "Your own drawings, ready to insert again. Select something and save it here", false, (b) => templateFlyout(b), true).id = "templates-tool";
}

/** A flyout of tool buttons (bond styles…); with headed groups it shows labelled tiles. */
function toolFlyout(anchor: HTMLElement, title: string, list: ToolDef[] | [string, ToolDef[]][], picked: (t: ToolDef) => void) {
  const groups = (list.length && Array.isArray(list[0]) ? list : [["", list]]) as [string, ToolDef[]][];
  const tiles = groups !== list ? false : true;
  flyout(anchor, (el, close) => {
    el.innerHTML = `<div class="fly-title">${esc(title)}</div>`;
    if (tiles) el.classList.add("tiles");
    for (const [head, items] of groups) {
      if (head) el.insertAdjacentHTML("beforeend", `<div class="fly-head">${esc(head)}</div>`);
      const grid = document.createElement("div");
      grid.className = "fly-grid";
      el.appendChild(grid);
      for (const t of items) {
        const b = document.createElement("button");
        b.className = (tiles ? "tile" : "tool") + (JSON.stringify(t.tool) === JSON.stringify(ed.tool) ? " on" : "");
        b.innerHTML = `<svg viewBox="0 0 24 24">${t.icon}</svg>` + (tiles ? `<span>${esc(t.name)}</span>` : "");
        tip(b, t.name, t.title, t.key);
        b.addEventListener("click", () => { picked(t); ed.setTool(t.tool); close(); });
        grid.appendChild(b);
      }
    }
  });
}

// ---------------------------------------------------------------- top bar

function renderTopbar() {
  const bar = $("#topbar");
  bar.setAttribute("data-tauri-drag-region", "");
  bar.innerHTML = `<span class="brand" data-tauri-drag-region><svg viewBox="0 0 32 32" class="logo"><use href="#logo"/></svg>mechdraw</span>`;
  const btn = (label: string, title: string, fn: (e: MouseEvent) => void, disabled = false) => {
    const b = document.createElement("button");
    b.className = "tb";
    b.textContent = label;
    if (title) tip(b, title);
    b.disabled = disabled;
    b.addEventListener("click", (e) => fn(e));
    bar.appendChild(b);
    return b;
  };
  const sep = () => bar.appendChild(Object.assign(document.createElement("span"), { className: "sep" }));
  const menu = (label: string, items: () => MenuItem[]) =>
    btn(label, "", (e) => {
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
      showMenu(items(), r.left, r.bottom + 4);
    }).classList.add("menu");
  menu("File", () => [
    { label: "New…", key: MOD + "N", action: () => welcome() },
    { label: "New blank page", key: SHIFT_MOD + "N", action: () => void newDoc() },
    { label: "Open…", key: MOD + "O", action: openDoc },
    { label: "Reopen last session", action: () => reopenLastSession() },
    { label: "Welcome screen…", action: welcome },
    { sep: true },
    { label: "Save", key: MOD + "S", action: () => saveDoc(false) },
    { label: "Save As…", key: SHIFT_MOD + "S", action: () => saveDoc(true) },
    { sep: true },
    { label: "Export", sub: exportItems() },
    { sep: true },
    { label: "Quit", key: MOD + "Q", action: () => void quitApp() },
  ]);
  menu("Edit", () => [
    { label: "Undo", key: MOD + "Z", action: () => ed.undo() },
    { label: "Redo", key: SHIFT_MOD + "Z", action: () => ed.redo() },
    { sep: true },
    { label: "Cut", key: MOD + "X", action: () => { copy(); ed.deleteSelection(); } },
    { label: "Copy", key: MOD + "C", action: copy },
    { label: "Copy as SMILES", action: () => void copySmiles() },
    { label: "Paste", key: MOD + "V", action: () => void paste() },
    { label: "Duplicate", key: MOD + "D", action: () => { ed.copy(); ed.paste(); } },
    { label: "Delete", key: "⌫", action: () => ed.deleteSelection() },
    { label: "Select all", key: MOD + "A", action: () => ed.selectAll() },
    { sep: true },
    { label: "Flip horizontally", action: () => ed.flip("h") },
    { label: "Flip vertically", action: () => ed.flip("v") },
    { label: "Colour of selection", sub: [{ el: swatches(colourSelection) }] },
    { label: "Colour for new arrows", sub: [{ el: arrowColourSwatches() }] },
    ...(ed.doc.arrows.some((a) => a.lock) ? [{ label: "Unlock pictures", action: () => ed.change((d) => d.arrows.forEach((a) => delete a.lock)) }] : []),
    { sep: true },
    { label: "Style…", action: openStyleDialog },
    { label: "Appearance", sub: appearanceItems() },
  ]);
  menu("Insert", () => [
    { label: "Name, SMILES, CAS, MOL or SDF…", key: MOD + "I", action: importText },
    { label: "Amino acid or peptide…", action: () => void aminoPicker($("#aa-tool") ?? $("#topbar")) },
    { label: "Residue on a backbone stub", sub: residueItems() },
    { label: "Ring", sub: RINGS.map((t) => ({ label: t.name, checked: JSON.stringify(t.tool) === JSON.stringify(ed.tool), action: () => { lastRing = t; ed.setTool(t.tool); } })) },
    { label: "Group", sub: GROUPS.map(([fam, ls]) => ({ label: fam, sub: ls.map((l) => ({ label: l, action: () => { lastGroup = l; ed.setTool({ kind: "group", label: l }); } })) })) },
    { label: "From file…", action: insertFile },
    { label: "Picture…", action: () => void insertPicture() },
    { label: "Structure from a picture…", action: () => void pictureToStructure() },
    { label: "My templates", sub: templateItems() },
    { sep: true },
    { label: "Mechanism from script…", key: SHIFT_MOD + "M", action: () => mechanismDialog() },
    { label: "Copy prompt for a chat assistant", action: copyPrompt },
    { label: "Catalytic cycle…", action: () => void cycleDialog() },
    { label: "Linked cycles…", action: () => void twinDialog() },
    { label: "Active-site pocket", action: () => addPocket() },
    { label: "Energy profile…", action: () => void profileDialog() },
  ]);
  menu("Structure", () => [
    { label: "Check", key: MOD + "K", action: checkStructure },
    { label: "Clean up", key: SHIFT_MOD + "K", action: cleanUp },
    { label: "3D view", key: MOD + "3", action: show3DSelection },
    { label: "Draw next step", key: MOD + "↩", action: () => void drawNextStep() },
    { sep: true },
    { label: "Name to structure…", action: importText },
    { label: "Structure to name", key: MOD + "L", action: () => void structureToName() },
    { sep: true },
    { label: "Stereo labels (R/S, E/Z)", checked: !!ed.doc.stereo, action: toggleStereo },
    { label: "Number compounds", action: numberCompounds },
    { label: "Protonate at a pH…", action: () => void protonateDialog() },
    { sep: true },
    { label: "Highlight a group…", action: highlightPattern },
    { label: "Expand abbreviations", action: () => void expandSelected() },
    { label: "Fit bonds to style length", action: () => ed.normaliseBondLength() },
  ]);
  menu("About", () => [
    { label: "About mechdraw", action: aboutDialog },
    { label: "Keyboard shortcuts", action: shortcutsDialog },
    { label: "Mechanism script format", action: () => mechanismDialog() },
  ]);
  sep();
  btn("↶", `Undo (${MOD}Z)`, () => ed.undo(), !ed.history.canUndo);
  btn("↷", `Redo (${SHIFT_MOD}Z)`, () => ed.redo(), !ed.history.canRedo);
  sep();
  const sel = document.createElement("select");
  sel.className = "tb";
  sel.title = "Drawing style (journal presets). Edit → Style… to change sizes and fonts.";
  for (const s of allStyles()) sel.appendChild(new Option(s.name, s.name, false, s.name === ed.doc.style.name));
  if (!allStyles().some((s) => s.name === ed.doc.style.name)) sel.appendChild(new Option(ed.doc.style.name + " (edited)", ed.doc.style.name, false, true));
  sel.appendChild(new Option("Edit style…", "__edit"));
  sel.addEventListener("change", () => {
    if (sel.value === "__edit") { sel.value = ed.doc.style.name; void openStyleDialog(); return; }
    applyStyle(allStyles().find((s) => s.name === sel.value)!);
  });
  bar.appendChild(sel);
  sep();
  btn("Check drawing", `Check that the chemistry is correct and list every problem (${MOD}K)`, checkStructure);
  btn("Clean up", `Redraw the selected molecules with tidy 2D coordinates (${SHIFT_MOD}K)`, cleanUp);
  btn("3D", `Show the selected molecule (or the drawing) in 3D (${MOD}3)`, show3DSelection);
  sep();
  bar.appendChild(insertBox());
  sep();
  const spacer = document.createElement("span");
  spacer.style.flex = "1";
  spacer.setAttribute("data-tauri-drag-region", "");
  bar.appendChild(spacer);
  updateTitle();
  btn("−", "Zoom out", () => ed.setZoom(ed.zoom / 1.25));
  btn("Fit", `Fit drawing in window (${MOD}0)`, () => ed.fitView());
  btn("+", "Zoom in", () => ed.setZoom(ed.zoom * 1.25));
}

// ---------------------------------------------------------------- welcome screen

const TRIAD_SCRIPT = `title: Ser–His–Asp catalytic triad
species: [*:20]C[O:7][H:8].[*:30]c1c[nH:31]c[n:9]1.[*:40]C[C:42](=[O:43])[O-:44]
label 20: Ser195
label 30: His57
label 40: Asp102
hbond: 8 9
hbond: 31 44`;

const ESTER_SCRIPT = `title: Ester hydrolysis by hydroxide
species: [CH3:1][C:2](=[O:3])[O:4][CH3:5].[OH-:6]
arrow: 6 -> 2
arrow: 2=3 -> 3
species: [CH3:1][C:2]([O-:3])([O:4][CH3:5])[OH:6]`;

/** Start page over the empty canvas: new, open, recent files and templates. Any action closes it. */
function welcome() {
  document.querySelector(".welcome")?.remove();
  const el = document.createElement("div");
  el.className = "welcome";
  const recent = isTauri ? recentFiles() : [], mine = templates().slice(0, 6);
  const ago = (t: number) => { const m = Math.round((Date.now() - t) / 60000); return m < 60 ? `${m || 1} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };
  el.innerHTML = `<div class="welcome-card">
    <div class="welcome-head"><svg viewBox="0 0 32 32" class="logo big"><use href="#logo"/></svg><div><h1>mechdraw</h1><p>Structures and mechanisms, ready for the journal.</p></div></div>
    <div class="welcome-cols">
      <div><h4>Start</h4>
        <button data-a="new"><b>New blank page</b><span>${SHIFT_MOD}N</span></button>
        <button data-a="open"><b>Open…</b><span>${MOD}O · .mechdraw, .cdx, .cdxml, .mol, .mech</span></button>
        <button data-a="last"><b>Reopen last session</b><span>What was on the canvas when you closed</span></button>
        ${recent.length ? `<h4>Recent</h4>${recent.map((r, i) => `<button data-recent="${i}"><b>${esc(r.name.replace(/\.mechdraw$/, ""))}</b><span>${esc(ago(r.when))}</span></button>`).join("")}` : ""}
      </div>
      <div><h4>Templates</h4>
        <button data-t="cycle"><b>Serine hydrolase cycle</b><span>Acylation and deacylation, drawn from a script</span></button>
        <button data-t="triad"><b>Catalytic triad</b><span>Ser195–His57–Asp102, H-bonded</span></button>
        <button data-t="ester"><b>Ester hydrolysis</b><span>Two steps with curved arrows</span></button>
        <button data-t="peptide"><b>Tripeptide</b><span>Ser-His-Asp, zwitterion</span></button>
        ${mine.length ? `<h4>My templates</h4>${mine.map((t, i) => `<button data-mine="${i}"><b>${esc(t.name)}</b></button>`).join("")}` : ""}
      </div>
    </div>
    <label class="welcome-foot"><input type="checkbox" ${localStorage.getItem("mechdraw.noWelcome") ? "checked" : ""}> Don't show at launch</label>
  </div>`;
  $("#stage").appendChild(el);
  const close = () => { el.remove(); ed.onChange("view"); };
  el.addEventListener("pointerdown", (e) => { if (e.target === el) close(); });
  el.querySelector<HTMLInputElement>(".welcome-foot input")!.addEventListener("change", (e) => {
    if ((e.target as HTMLInputElement).checked) localStorage.setItem("mechdraw.noWelcome", "1"); else localStorage.removeItem("mechdraw.noWelcome");
  });
  el.querySelectorAll<HTMLButtonElement>("button").forEach((b) => b.addEventListener("click", async () => {
    close();
    const a = b.dataset.a, t = b.dataset.t, r = b.dataset.recent;
    if (a === "new") await newDoc();
    else if (a === "open") await openDoc();
    else if (a === "last") await reopenLastSession();
    else if (r !== undefined) {
      const f = recent[Number(r)];
      try { await openOpened(await readPath(f.path)); } catch { toast(`Couldn't open ${f.name}: it may have moved`); }
    } else if (b.dataset.mine !== undefined) {
      if (!(await newDoc())) return;
      placeTemplate(mine[Number(b.dataset.mine)]);
      ed.clearSelection();
      ed.fitView();
    } else if (t && !(await newDoc())) {
      return; // kept the current drawing
    } else if (t === "cycle" || t === "triad" || t === "ester") {
      const { EXAMPLE_SCRIPT } = await import("./mechanism/script");
      await drawScript(t === "cycle" ? EXAMPLE_SCRIPT : t === "triad" ? TRIAD_SCRIPT : ESTER_SCRIPT);
    } else if (t === "peptide") {
      const { insertPeptide, parseSequence } = await import("./chem/aminoacids");
      ed.history.push(ed.doc);
      await insertPeptide(ed.doc, parseSequence("SHD").seq, "zwitterion", true);
      ed.afterDocChange();
      ed.fitView();
    }
    if (t) {
      fileName = `${b.querySelector("b")!.textContent}.mechdraw`;
      updateTitle();
    }
  }));
  const key = (e: KeyboardEvent) => { if (e.key === "Escape") { close(); document.removeEventListener("keydown", key); } };
  document.addEventListener("keydown", key);
  // drawing anything closes it
  const off = ed.onChange;
  ed.onChange = (w) => { off(w); if (w === "doc" && el.isConnected) close(); if (!el.isConnected && ed.onChange !== off) ed.onChange = off; };
}

// ---------------------------------------------------------------- appearance

const ACCENTS: [string, string][] = [["Indigo", "#4a6cf7"], ["Teal", "#0f9d8f"], ["Violet", "#7c4dde"], ["Forest", "#2e8b57"], ["Amber", "#d9822b"], ["Crimson", "#d0364c"], ["Graphite", "#5b6270"]];
const APPEAR_KEY = "mechdraw.appearance";
type Appearance = { accent: string; theme: "system" | "light" | "dark" };
const appearance: Appearance = { accent: "#4a6cf7", theme: "system", ...JSON.parse(localStorage.getItem(APPEAR_KEY) || "{}") };

function applyAppearance() {
  const root = document.documentElement;
  root.style.setProperty("--accent", appearance.accent);
  root.dataset.theme = appearance.theme;
  localStorage.setItem(APPEAR_KEY, JSON.stringify(appearance));
}

function appearanceItems(): MenuItem[] {
  return [
    { heading: "Accent colour" },
    ...ACCENTS.map(([n, c]) => ({ label: n, checked: appearance.accent === c, action: () => { appearance.accent = c; applyAppearance(); } })),
    { sep: true },
    { label: "Side panel", checked: !panelHidden(), action: () => edge.toggle() },
    { sep: true },
    { heading: "Theme" },
    ...([["system", IS_MAC ? "Match the Mac" : "Match the system"], ["light", "Light"], ["dark", "Dark"]] as const).map(([v, l]) => ({ label: l, checked: appearance.theme === v, action: () => { appearance.theme = v; applyAppearance(); } })),
  ];
}

/** Exported PNG, SVG and PDF figures carry the drawing, so they can be opened and edited again. */
const EDITABLE_KEY = "mechdraw.plainFigures";
const editableFigures = () => !localStorage.getItem(EDITABLE_KEY);

function exportItems(): MenuItem[] {
  return [
    { label: "PDF (vector, fonts embedded)…", action: exportPDF },
    { label: "SVG (vector)…", action: exportSVG },
    { label: "PNG (300–1200 dpi)…", action: () => exportRaster("png") },
    { label: "TIFF (300–1200 dpi)…", action: () => exportRaster("tiff") },
    { sep: true },
    { label: "ChemDraw (CDXML)…", action: exportCDXML },
    { label: "MOL file…", action: () => exportChem("mol") },
    { label: "SDF (one record per molecule)…", action: () => exportChem("sdf") },
    { label: "SMILES (copy)", action: () => exportChem("smi") },
    { sep: true },
    { label: "Keep PDF, SVG and PNG editable in mechdraw", checked: editableFigures(), action: () => {
      if (editableFigures()) localStorage.setItem(EDITABLE_KEY, "1"); else localStorage.removeItem(EDITABLE_KEY);
      toast(editableFigures() ? "Exported figures will hold the drawing: open them in mechdraw to edit it" : "Exported figures will hold only the picture", 4500);
    } },
  ];
}

function residueItems(): MenuItem[] {
  const groups = [...new Set(RESIDUES.map((x) => x.group))];
  return groups.flatMap((g) => [{ heading: g }, ...RESIDUES.filter((x) => x.group === g).map((x) => ({ label: x.name, checked: ed.tool.kind === "residue" && ed.tool.r === x, action: () => ed.setTool({ kind: "residue", r: x }) }))]);
}

function arrowColourSwatches(): HTMLElement {
  const w = swatches((c) => { ed.arrowColor = c && c !== "#000000" ? c : undefined; ed.savePrefs(); renderPanel(); });
  w.querySelectorAll<HTMLElement>(".swatch").forEach((b) => b.classList.toggle("on", b.title === (ed.arrowColor ?? "#000000")));
  return w;
}

/** Name the selected molecule (or the only one drawn): offline dictionary first, then PubChem. */
async function structureToName() {
  const ids = ed.hasSelection ? ed.selectedAtomIds() : new Set(ed.doc.atoms.map((a) => a.id));
  const frags = ed.idx.fragments().filter((f) => f.some((id) => ids.has(id)) && f.some((id) => ed.idx.atom.get(id)!.el !== "*"));
  if (!frags.length) return toast("Draw or select a molecule first");
  if (frags.length > 1) return toast(`${frags.length} molecules: select one to name it`);
  const [{ identify }, names] = await Promise.all([chem(), import("./names/resolve")]);
  let info;
  try { info = await identify(ed.doc, new Set(frags[0])); } catch { return toast("RDKit could not interpret this structure (see Structure → Check)"); }
  let name = "", extra = "";
  const off = info.inchikey ? await names.nameOffline(info.inchikey) : null;
  if (off?.match === "dictionary") { name = off.name; extra = off.cas ? `CAS ${off.cas}` : ""; }
  else {
    const online = names.onlineEnabled() || (await dialog(`<h2>Look up the name online?</h2><p>${off ? `Closest offline match: <b>${esc(off.name)}</b> (stereo or charge differs).` : "This structure isn't in the offline dictionary."} Look it up in PubChem? Only the InChIKey is sent.</p><div class="actions"><button value="">Cancel</button><button value="ok" class="primary">Look up</button></div>`)) === "ok";
    if (online) {
      try {
        const on = await names.nameOnline(info.inchikey);
        if (on) { name = on.name; extra = on.iupac && on.iupac !== on.name ? on.iupac : ""; }
      } catch (err) { return toast("Online lookup failed: " + (err as Error).message, 5000); }
    }
  }
  if (!name) return toast(`No name found. Formula ${info.formula}`, 5000);
  const r = await dialog(`<h2>${esc(name)}</h2><p class="muted">${esc([extra, info.formula, info.mw.toFixed(2) + " g/mol"].filter(Boolean).join(" · "))}</p><div class="actions"><button value="">Close</button><button value="copy">Copy name</button><button value="add" class="primary">Add as caption</button></div>`);
  if (r === "copy") void navigator.clipboard?.writeText(name).then(() => toast("Name copied"));
  if (r === "add") {
    const pts = frags[0].map((id) => ed.idx.atom.get(id)!);
    const x = (Math.min(...pts.map((p) => p.x)) + Math.max(...pts.map((p) => p.x))) / 2;
    const y = Math.max(...pts.map((p) => p.y)) + 1.1;
    ed.change((d) => d.texts.push({ id: newId(d), x, y, text: name }));
  }
}

/** Expand every abbreviation label (OMe, CO2H…) in the selection, or in the drawing, into atoms. */
async function expandSelected() {
  const ids = ed.hasSelection ? ed.selectedAtomIds() : new Set(ed.doc.atoms.map((a) => a.id));
  const todo = ed.doc.atoms.filter((a) => ids.has(a.id) && a.label && ABBREVIATIONS[a.label]).map((a) => a.id);
  if (!todo.length) return toast("No abbreviations (OMe, CO2H, Boc…) to expand");
  const { expandAbbreviation } = await chem();
  ed.history.push(ed.doc);
  for (const id of todo) await expandAbbreviation(ed.doc, id);
  ed.afterDocChange();
  toast(`Expanded ${todo.length} group${todo.length > 1 ? "s" : ""}`);
}

function aboutDialog() {
  void dialog(`<h2>mechdraw</h2><p>Chemical structures and reaction mechanisms, drawn for publication.</p>
    <p class="muted small">Version ${esc(APP_VERSION)} · Chemistry by RDKit · 3D by OpenChemLib and 3Dmol.js · PDF fonts: Liberation (SIL Open Font License).</p>
    <div class="actions"><button value="" class="primary">Close</button></div>`);
}

function shortcutsDialog() {
  const rows: [string, string][] = [
    ["V / E / T", "Select / Eraser / Text"], ["1, 2, 3, W, H", "Bond tools (or, over a bond, change it)"], ["C / R / A", "Chain / Benzene / Reaction arrow"],
    ["N, O, S, P… over an atom", "Change the element"], ["Enter over an atom", "Type a label (OH, CO2Me, Ser_nuc)"], ["+ / − over an atom", "Charge"],
    [": over an atom", "Lone pairs"], [`${MOD}I`, "Insert by name or SMILES"], [`${SHIFT_MOD}M`, "Mechanism from script"],
    [`${MOD}K / ${SHIFT_MOD}K`, "Check / Clean up"], [`${MOD}↩`, "Draw the next mechanism step"], [`${MOD}L`, "Structure to name"], [`${MOD}3`, "3D view"], [`${MOD}0`, "Fit to window"],
  ];
  void dialog(`<h2>Keyboard shortcuts</h2><table class="keys">${rows.map(([k, v]) => `<tr><td><kbd>${esc(k)}</kbd></td><td>${esc(v)}</td></tr>`).join("")}</table><div class="actions"><button value="" class="primary">Close</button></div>`);
}

// ---------------------------------------------------------------- insert bar, amino acids, 3D

let insertEl: HTMLElement | null = null;

/** Always-visible box in the toolbar: a name, abbreviation, CAS number or SMILES, then Enter. */
function insertBox(): HTMLElement {
  if (insertEl) return insertEl;
  const wrap = document.createElement("div");
  wrap.className = "insert-box";
  wrap.innerHTML = `<input placeholder="Insert: name, SMILES or CAS…" list="tb-suggestions" spellcheck="false" autocomplete="off" title="Type a name (L-serine, PLP, MDA), an abbreviation, a CAS number or a SMILES and press Enter"><datalist id="tb-suggestions"></datalist><button class="tb" title="More: paste a molfile or SDF, online lookup">⋯</button>`;
  const inp = wrap.querySelector("input")!, list = wrap.querySelector("datalist")!;
  inp.addEventListener("input", async () => {
    const { suggest } = await import("./names/dictionary");
    list.innerHTML = suggest(inp.value, 10).map((e) => `<option value="${esc(e.name)}">${esc([e.cas, ...e.synonyms.slice(0, 3)].join(" · "))}</option>`).join("");
  });
  inp.addEventListener("keydown", async (e) => {
    e.stopPropagation();
    if (e.key === "Escape") { inp.blur(); return; }
    if (e.key !== "Enter" || !inp.value.trim()) return;
    e.preventDefault();
    if (await insertAnything(inp.value)) inp.value = "";
  });
  wrap.querySelector("button")!.addEventListener("click", importText);
  insertEl = wrap;
  return wrap;
}

/** Name or CAS (dictionary, then PubChem if allowed), else SMILES/InChI. */
async function insertAnything(q: string): Promise<boolean> {
  const t = q.trim();
  const names = await import("./names/resolve");
  const hit = await names.resolveName(t, false);
  if (hit) {
    await insertChemText(hit.smiles);
    toast(`${hit.name}${hit.cas ? ` (CAS ${hit.cas})` : ""}`);
    return true;
  }
  const looksLikeName = /\s/.test(t) || /^[A-Za-z][a-z]{3,}/.test(t) && !/^(Cl|Br|C|N|O|S|P|F|I|B)+$/.test(t) && !/[=#()[\]@+\\/]/.test(t);
  if (!looksLikeName) {
    try {
      const { insertText } = await chem();
      ed.history.push(ed.doc);
      const ids = await insertText(ed.doc, t);
      ed.afterDocChange();
      ed.selectAtoms(ids);
      if (slotWork) ed.fitView(); // the sheet of a cycle's space opens zoomed in
      return true;
    } catch { /* not SMILES either: try as a name online */ }
  }
  if (names.onlineEnabled()) {
    try {
      const r = await names.resolveName(t, true);
      if (r) {
        await insertChemText(r.smiles);
        toast(`${r.name} (PubChem)`);
        return true;
      }
    } catch (err) {
      toast("Online lookup failed: " + (err as Error).message, 5000);
      return false;
    }
  }
  toast(names.onlineEnabled() ? `Couldn't find “${t}”` : `“${t}” isn't a known name or valid SMILES. For IUPAC or trade names, turn on online lookup under ⋯.`, 6000);
  return false;
}

let aaForm: import("./chem/aminoacids").AAForm | "peptide" = "side";
let pepText = "";
let pepTermini: import("./chem/aminoacids").Termini = "zwitterion";
let pepCyclic = false;
let aaPH7 = true;

/** Floating picker: choose the form, then click amino acids to add them. Stays open for more. */
async function aminoPicker(anchor: HTMLElement) {
  document.querySelector(".aa-picker")?.remove();
  const { AMINO_ACIDS, insertAminoAcid, insertPeptide, insertCyclicPeptide, parseSequence } = await import("./chem/aminoacids");
  const el = document.createElement("div");
  el.className = "aa-picker";
  const forms: [typeof aaForm, string, string][] = [
    ["side", "Side chain", "Side chain on a wavy backbone stub, labelled (Ser, His…)"],
    ["residue", "Residue", "–NH–CH(R)–CO– with stubs on both ends"],
    ["free", "Free", "Neutral free amino acid"],
    ["zwitterion", "Zwitterion", "NH3+ / CO2−"],
    ["peptide", "Peptide", "Click amino acids in order to build a chain, then Add peptide"],
  ];
  const kinds: [string, string][] = [["nonpolar", "Nonpolar"], ["polar", "Polar"], ["acidic", "Acidic"], ["basic", "Basic"], ["special", "Special"]];
  el.innerHTML = `<div class="aa-head"><div class="seg">${forms.map(([v, l, t]) => `<button data-f="${v}" title="${t}"${v === aaForm ? ' class="on"' : ""}>${l}</button>`).join("")}</div>
      <label class="check"><input type="checkbox" name="ph7"${aaPH7 ? " checked" : ""}> pH 7 charges</label><button class="x" title="Close">✕</button></div>
    <div class="aa-pep"${aaForm === "peptide" ? "" : " hidden"}>
      <input name="seq" spellcheck="false" autocomplete="off" placeholder="Click amino acids below, or type SHD or Ser-His-Asp" value="${esc(pepText)}">
      <button class="back" title="Remove the last residue">⌫</button>
      <select name="term" title="Ends of the chain"${pepCyclic ? " disabled" : ""}>
        ${([["free", "H₂N…COOH"], ["zwitterion", "H₃N⁺…COO⁻"], ["stubs", "~ in a protein ~"], ["capped", "Ac…NH₂"]] as const).map(([v, l]) => `<option value="${v}"${v === pepTermini ? " selected" : ""}>${l}</option>`).join("")}
      </select>
      <label class="check" title="Join the last amino acid to the first, so the chain has no ends"><input type="checkbox" name="cyclic"${pepCyclic ? " checked" : ""}> Cyclic</label>
      <button class="add primary">Add peptide</button>
    </div>
    ${kinds.map(([k, l]) => `<div class="aa-group"><span>${l}</span><div class="aa-grid">${AMINO_ACIDS.filter((a) => a.kind === k).map((a) => `<button class="aa ${a.kind}" data-aa="${a.three}" title="${esc(a.name)}"><b>${a.three}</b><small>${a.one}</small></button>`).join("")}</div></div>`).join("")}
    <div class="aa-foot"><a href="#" class="more">Other forms (His tautomers, alkoxide, thiolate, backbone N–H, C=O) and click-to-place…</a></div>`;
  document.body.appendChild(el);
  const r = anchor.getBoundingClientRect();
  if (anchor.closest("#tools")) {
    el.style.left = $("#tools").getBoundingClientRect().right + 6 + "px";
    el.style.top = Math.max(8, Math.min(r.top, window.innerHeight - el.offsetHeight - 8)) + "px";
  } else {
    el.style.left = Math.max(8, Math.min(r.left, window.innerWidth - el.offsetWidth - 8)) + "px";
    el.style.top = r.bottom + 6 + "px";
  }
  const close = () => { el.remove(); document.removeEventListener("pointerdown", outside, true); document.removeEventListener("keydown", esc_); };
  const outside = (e: Event) => { if (!el.contains(e.target as Node) && e.target !== anchor) close(); };
  const esc_ = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
  document.addEventListener("pointerdown", outside, true);
  document.addEventListener("keydown", esc_);
  el.querySelector(".x")!.addEventListener("click", close);
  const pep = el.querySelector<HTMLElement>(".aa-pep")!, seqIn = pep.querySelector<HTMLInputElement>("[name=seq]")!;
  el.querySelectorAll<HTMLButtonElement>("[data-f]").forEach((b) => b.addEventListener("click", () => {
    aaForm = b.dataset.f as typeof aaForm;
    el.querySelectorAll("[data-f]").forEach((x) => x.classList.toggle("on", x === b));
    pep.hidden = aaForm !== "peptide";
    // the peptide row makes the picker taller: keep its foot on screen
    el.style.top = Math.max(8, Math.min(el.offsetTop, window.innerHeight - el.offsetHeight - 8)) + "px";
    if (!pep.hidden) seqIn.focus();
  }));
  const tidy = () => {
    const { seq } = parseSequence(seqIn.value);
    return seq.map((a) => a.three).join("-");
  };
  seqIn.addEventListener("input", () => (pepText = seqIn.value));
  pep.querySelector(".back")!.addEventListener("click", () => {
    const { seq } = parseSequence(seqIn.value);
    pepText = seqIn.value = seq.slice(0, -1).map((a) => a.three).join("-");
  });
  pep.querySelector<HTMLSelectElement>("[name=term]")!.addEventListener("change", (e) => (pepTermini = (e.target as HTMLSelectElement).value as typeof pepTermini));
  pep.querySelector<HTMLInputElement>("[name=cyclic]")!.addEventListener("change", (e) => {
    pepCyclic = (e.target as HTMLInputElement).checked;
    pep.querySelector<HTMLSelectElement>("[name=term]")!.disabled = pepCyclic;
  });
  const addPeptide = async () => {
    const { seq, bad } = parseSequence(seqIn.value);
    if (bad.length) return toast(`Not an amino acid: ${bad.join(", ")}`);
    if (!seq.length) return toast("Click amino acids to build the chain first");
    if (pepCyclic && seq.length < 2) return toast("A cyclic peptide needs at least two amino acids");
    try {
      ed.history.push(ed.doc);
      const ids = await (pepCyclic ? insertCyclicPeptide(ed.doc, seq, aaPH7) : insertPeptide(ed.doc, seq, pepTermini, aaPH7));
      ed.afterDocChange();
      ed.selectAtoms(ids);
      ed.fitView();
      pepText = seqIn.value = "";
    } catch (err) {
      toast((err as Error).message);
    }
  };
  pep.querySelector(".add")!.addEventListener("click", addPeptide);
  seqIn.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Enter") { e.preventDefault(); void addPeptide(); }
  });
  el.querySelector<HTMLInputElement>("[name=ph7]")!.addEventListener("change", (e) => (aaPH7 = (e.target as HTMLInputElement).checked));
  el.querySelectorAll<HTMLButtonElement>("[data-aa]").forEach((b) => b.addEventListener("click", async () => {
    const aa = AMINO_ACIDS.find((a) => a.three === b.dataset.aa)!;
    if (aaForm === "peptide") {
      const cur = tidy();
      pepText = seqIn.value = (cur ? cur + "-" : "") + aa.three;
      return;
    }
    try {
      ed.history.push(ed.doc);
      const ids = await insertAminoAcid(ed.doc, aa, aaForm, aaPH7);
      ed.afterDocChange();
      ed.selectAtoms(ids);
      ed.fitView();
    } catch (err) {
      toast((err as Error).message);
    }
  }));
  el.querySelector(".more")!.addEventListener("click", (e) => {
    e.preventDefault();
    close();
    const groups = [...new Set(RESIDUES.map((x) => x.group))];
    showMenu(groups.flatMap((g) => [{ heading: g }, ...RESIDUES.filter((x) => x.group === g).map((x) => ({ label: x.name, action: () => { ed.setTool({ kind: "residue", r: x }); toast("Click to place, drag to point the side chain"); } }))]), r.left, r.bottom + 4);
  });
}

// ---------------------------------------------------------------- stereo labels, numbers, conditions

const stereoLabels = async (doc: Doc, ids?: Set<number>): Promise<StereoLabels> => (await import("./chem/stereo")).stereoLabels(doc, ids);
const undefinedCentres = (s: StereoLabels) => s.atoms.filter(([, l]) => l === "?").map(([id]) => id);

function toggleStereo() {
  if (ed.doc.stereo) return ed.change((d) => { delete d.stereo; });
  ed.change((d) => (d.stereo = { atoms: [], bonds: [] }));
  void refreshStereo(ed.doc, docVersion, true);
}

/** Work out the labels again after a change. They follow the drawing, so this is no undo step of its own. */
async function refreshStereo(doc: Doc, version: number, tell = false) {
  try {
    const s = await stereoLabels(doc);
    if (version !== docVersion || doc !== ed.doc || !doc.stereo) return;
    if (JSON.stringify(s) !== JSON.stringify(doc.stereo)) { doc.stereo = s; ed.render(); }
    if (!tell) return;
    const open = undefinedCentres(s).length;
    if (open) toast(`${open} stereocentre${open > 1 ? "s have" : " has"} no wedge, marked with an orange ? (not exported)`, 5000);
    else if (!s.atoms.length && !s.bonds.length) toast("No stereocentres or E/Z double bonds in this drawing. Labels will appear when there are.", 4500);
  } catch { /* RDKit not ready */ }
}

/** "1 R, 1 undefined" in the Identity card; a click selects the undefined ones. */
async function showStereo(el: HTMLElement, ids: Set<number>, token: number) {
  const { stereoSummary } = await import("./chem/stereo");
  const s = await stereoLabels(ed.doc, ids).catch(() => null);
  if (!s || token !== infoToken || !stereoSummary(s)) return;
  el.hidden = false;
  const open = undefinedCentres(s), out = el.querySelector("span")!;
  out.textContent = stereoSummary(s);
  if (!open.length) return;
  out.classList.add("undefined");
  out.title = "No wedge shows the configuration of these centres. Click to select them.";
  out.addEventListener("click", () => ed.selectAtoms(open));
}

/** Give the selected molecules (or all) a bold number underneath. Numbered ones keep theirs. */
function numberCompounds() {
  const ids = ed.hasSelection ? ed.selectedAtomIds() : new Set(ed.doc.atoms.map((a) => a.id));
  const has = new Set(ed.doc.texts.flatMap((t) => (t.cpd?.atom === undefined ? [] : ed.idx.fragmentOf(t.cpd.atom))));
  const frags = ed.idx.fragments().filter((f) => f.some((id) => ids.has(id)) && f.some((id) => { const a = ed.idx.atom.get(id)!; return a.el !== "*" && !a.stub; }));
  const fresh = frags.filter((f) => !f.some((id) => has.has(id)));
  if (!frags.length) return toast("Draw or select a molecule first");
  if (!fresh.length) return toast(frags.length === 1 ? "This molecule already has a number. Click it to change it." : "These molecules already have numbers. Click one to change it.", 4000);
  const L = ed.doc.style.bondLength, st = ed.doc.style, made: number[] = [];
  ed.change((d) => {
    const sized = fresh.map((f) => {
      const s = new Set(f);
      return { f, b: renderDoc({ ...emptyDoc(st), atoms: d.atoms.filter((a) => s.has(a.id)), bonds: d.bonds.filter((x) => s.has(x.a) && s.has(x.b)) }).bbox };
    });
    for (const { f, b: own } of sized) {
      // molecules side by side get their numbers on one line
      const mid = (own.y0 + own.y1) / 2, row = sized.filter(({ b: o }) => mid > o.y0 - L && mid < o.y1 + L);
      const b = { ...own, y1: Math.max(...row.map(({ b: o }) => o.y1)) };
      const id = newId(d);
      made.push(id);
      d.texts.push({ id, x: (b.x0 + b.x1) / 2 / L, y: (b.y1 + st.captionSize * 1.3) / L, text: "", cpd: { n: newCompound(), atom: f[0], fmt: "**#**" } });
    }
  });
  if (made.length === 1) ed.selectText(made[0]);
  ed.setTool({ kind: "select" });
}

/** Select an arrow and put the cursor in its conditions. */
function editConditions(id: number) {
  const a = ed.doc.arrows.find((x) => x.id === id);
  if (a?.shape === "profile") return void profileDialog(id);
  if (!a || a.kind === "shape") return;
  ed.clearSelection(false);
  ed.sel.arrows.add(id);
  ed.render();
  ed.onChange("sel");
  $("#panel").querySelector<HTMLTextAreaElement>(a.above || !a.below ? "[data-cond=above]" : "[data-cond=below]")?.focus();
}

// ---------------------------------------------------------------- protonation at a pH

let lastPH = 7.4;

/** Choose a pH, see which groups gain or lose a proton, correct any of them, and apply. */
async function protonateDialog() {
  const { ionisable, fractionOn, protonate } = await import("./chem/pka");
  const ids = ed.hasSelection ? ed.selectedAtomIds() : undefined;
  if (!ed.doc.atoms.length) return toast("Draw or select a molecule first");
  const sites = await ionisable(ed.doc, ids);
  if (!sites.length) return toast(ids ? "No acidic or basic groups in the selection" : "No acidic or basic groups in this drawing", 4500);
  sites.sort((a, b) => a.pKa - b.pKa);
  // what the user set by hand, by atom
  const fixed = new Map<number, boolean>();
  const label = (s: (typeof sites)[number], on: boolean) => { const q = on ? s.q : s.q - 1; return q > 0 ? "+" : q < 0 ? "−" : "neutral"; };
  const on = (s: (typeof sites)[number]) => fixed.get(s.atom) ?? s.pKa > lastPH;
  // the molecules with each group's row number on it
  const siteMap = () => {
    const d = clone(ed.doc), keep = new Set(sites.flatMap((s) => ed.idx.fragmentOf(s.atom)));
    const fig = { ...emptyDoc(d.style), atoms: d.atoms.filter((a) => keep.has(a.id)), bonds: d.bonds.filter((b) => keep.has(b.a) && keep.has(b.b)) };
    const idx = new Index(fig), L = d.style.bondLength, boxes = labelBoxes(fig, idx), r = 4.2;
    const marks = sites.map((s, i) => {
      const a = idx.atom.get(s.atom)!, near = idx.neighbors(a.id), box = boxes.get(a.id) ?? { x0: a.x, x1: a.x, y0: a.y, y1: a.y };
      const dx = a.x - near.reduce((t, n) => t + n.x, 0) / (near.length || 1), dy = a.y - near.reduce((t, n) => t + n.y, 0) / (near.length || 1);
      // beside the label, on the side away from the molecule
      const flat = Math.abs(dx) > 0.35, x = flat ? (dx > 0 ? box.x1 * L + r : box.x0 * L - r) : a.x * L, y = flat ? a.y * L : dy > 0 ? box.y1 * L + r : box.y0 * L - r;
      return `<circle cx="${x}" cy="${y}" r="${r}" fill="#4a6cf7"/><text x="${x}" y="${y + 2.1}" font-size="6" font-weight="700" text-anchor="middle" fill="#fff" font-family="system-ui">${i + 1}</text>`;
    });
    return toSVG(fig, 12).replace(/^<\?xml[^>]*>/, "").replace("</svg>", `${marks.join("")}</svg>`);
  };
  const res = await dialog(
    `<h2>Protonate at a pH</h2>
     <label class="ph">pH <input type="range" name="r" min="0" max="14" step="0.1"><input type="number" name="ph" min="0" max="14" step="0.1"></label>
     <div class="sites"></div>${sites.length > 1 ? `<div class="result numbered">${siteMap()}</div>` : ""}
     <p class="hint">An estimate from typical pKa values in water. Inside an active site a pKa can move by several units, so choose the state yourself where you know better.</p>
     <div class="actions"><button value="">Cancel</button><button value="ok" class="primary">Apply</button></div>`,
    (d) => {
      const r = d.querySelector<HTMLInputElement>("[name=r]")!, n = d.querySelector<HTMLInputElement>("[name=ph]")!, list = d.querySelector<HTMLElement>(".sites")!;
      const fill = () => {
        list.innerHTML = `<table><tr>${sites.length > 1 ? "<th></th>" : ""}<th>Group</th><th>pKa</th><th>Charge</th><th></th></tr>${sites.map((s, i) => {
          const f = fractionOn(s.pKa, lastPH), mixed = f > 0.1 && f < 0.9, major = Math.round(Math.max(f, 1 - f) * 100);
          const note = fixed.has(s.atom) ? "set by you" : mixed ? `mixture, ${major}%` : on(s) !== s.on ? "changes" : "";
          return `<tr>${sites.length > 1 ? `<td class="muted">${i + 1}</td>` : ""}<td>${esc(s.name)}</td><td>${s.pKa < 0 ? "&lt; 0" : s.pKa.toFixed(1)}</td><td><span class="seg">${[true, false].map((v) => `<button type="button" data-i="${i}" data-v="${v ? 1 : 0}"${on(s) === v ? ' class="on"' : ""}>${label(s, v)}</button>`).join("")}</span></td><td class="muted small">${note}</td></tr>`;
        }).join("")}</table>`;
      };
      const setPH = (v: number) => { if (!isFinite(v)) return; lastPH = Math.min(14, Math.max(0, v)); r.value = String(lastPH); if (document.activeElement !== n) n.value = String(lastPH); fill(); };
      r.addEventListener("input", () => setPH(parseFloat(r.value)));
      n.addEventListener("input", () => setPH(parseFloat(n.value)));
      n.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); d.close("ok"); } });
      list.addEventListener("click", (e) => {
        const b = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-i]");
        if (!b) return;
        fixed.set(sites[Number(b.dataset.i)].atom, b.dataset.v === "1");
        fill();
      });
      setPH(lastPH);
      n.value = String(lastPH);
    },
  );
  if (res !== "ok") return;
  const pH = lastPH, before = clone(ed.doc), work = clone(ed.doc);
  const n = await protonate(work, (s) => fixed.get(s.atom) ?? s.pKa > pH, ids);
  if (!n) return toast(`Nothing to change at pH ${pH}`);
  if (JSON.stringify(before) !== JSON.stringify(ed.doc)) return; // edited meanwhile
  ed.change((d) => Object.assign(d, work));
  toast(`${n} group${n > 1 ? "s" : ""} changed for pH ${pH}. This is an estimate: check the ones that matter.`, 5000);
}

// ---------------------------------------------------------------- pictures

/** Put a picture in the middle of the view, selected. */
async function placePicture(uri: string) {
  const { w, h } = await pictureSize(uri);
  const key = addPicture(uri), r = svg.getBoundingClientRect();
  const c = ed.toDoc({ clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 });
  // about 12 bond lengths on its longer side, and never larger than the view
  const side = Math.min(12, (Math.min(r.width, r.height) * 0.8) / (ed.zoom * ed.doc.style.bondLength)), k = side / Math.max(w, h);
  let id = 0;
  ed.change((d) => { id = newId(d); d.arrows.push({ id, kind: "shape", shape: "image", pic: key, x1: c.x - (w * k) / 2, y1: c.y - (h * k) / 2, x2: c.x + (w * k) / 2, y2: c.y + (h * k) / 2 }); });
  ed.setTool({ kind: "select" });
  ed.clearSelection(false);
  ed.sel.arrows.add(id);
  ed.render();
  ed.onChange("sel");
}

async function pickPicture(): Promise<string | null> {
  try {
    const f = await openFile(PICTURE_FILTERS);
    if (!f) return null;
    if (f.picture) return f.picture;
    await openText(f.name, f.text); // one of our own figures
  } catch (err) { toast(`Could not read the picture: ${(err as Error).message}`, 6000); }
  return null;
}

async function insertPicture() {
  const uri = await pickPicture();
  if (uri) await placePicture(uri);
}

/** A picture with no drawing inside was opened: place it, or read the structure in it. */
async function usePicture(uri: string, name: string) {
  const res = await dialog(
    `<h2>${esc(name)}</h2><img class="preview" src="${uri}" alt="">
     <p>This picture has no mechdraw drawing inside. What would you like to do with it?</p>
     <div class="actions"><button value="">Cancel</button><button value="read">Read its structure…</button><button value="place" class="primary">Place it on the page</button></div>`,
  );
  if (res === "place") await placePicture(uri);
  else if (res === "read") await pictureToStructure(uri);
}

// files dropped on the page: drawings open, pictures are placed
svg.addEventListener("dragover", (e) => e.preventDefault());
window.addEventListener("dragover", (e) => e.preventDefault());
window.addEventListener("drop", async (e) => {
  e.preventDefault();
  const f = e.dataTransfer?.files[0];
  if (!f || document.querySelector("dialog[open]")) return;
  try {
    const o = await readDropped(f);
    if (o.picture) await placePicture(o.picture); else await openText(o.name, o.text);
  } catch (err) { toast(`Could not open ${f.name}: ${(err as Error).message}`, 6000); }
});

/**
 * Read a structure from a picture: the picture and what was read stand side by side, what is uncertain
 * is numbered on the picture, and a frame drawn on the picture reads only that part.
 */
async function pictureToStructure(given?: string, on?: Arrow) {
  const uri = given ?? (await pickPicture());
  if (!uri) return;
  const [{ recognise }, { checkStructure: check, formulaOf }, img] = await Promise.all([import("./ocsr/recognise"), import("./chem/rdkit"), loadImage(uri)]);
  let got: Doc | null = null, crop: { x: number; y: number; w: number; h: number } | null = null, turn = 0;
  const res = await dialog(
    `<h2>Structure from a picture</h2>
     <div class="read">
       <figure><figcaption>Picture <span class="muted">· drag a frame to read only that part</span></figcaption><div class="shot"><div><img src="${uri}" alt="" draggable="false"><svg></svg></div></div></figure>
       <figure><figcaption>What was read <span class="muted formula"></span></figcaption><div class="result"></div></figure>
     </div>
     <div class="doubts"></div>
     <p class="hint">Compare the two before using the structure, above all wedges, charges and labels. It works best on clean, printed figures with one or a few structures.</p>
     <div class="actions" style="justify-content:space-between"><button type="button" class="all" hidden>Whole picture</button><span style="display:flex;gap:8px;margin-left:auto"><button value="">Cancel</button><button value="ok" class="primary">Insert</button></span></div>`,
    (d) => {
      d.classList.add("wide");
      const shot = d.querySelector<HTMLElement>(".shot")!, marks = shot.querySelector("svg")!, out = d.querySelector<HTMLElement>(".result")!, list = d.querySelector<HTMLElement>(".doubts")!;
      const ok = d.querySelector<HTMLButtonElement>("[value=ok]")!, all = d.querySelector<HTMLButtonElement>(".all")!;
      const W = img.naturalWidth, H = img.naturalHeight, unit = Math.max(W, H) / 100;
      marks.setAttribute("viewBox", `0 0 ${W} ${H}`);
      const frame = () => (crop ? `<path class="shade" fill-rule="evenodd" d="M0 0H${W}V${H}H0Z M${crop.x} ${crop.y}h${crop.w}v${crop.h}h${-crop.w}Z"/>` : "");
      const read = async () => {
        const me = ++turn, r = crop ?? { x: 0, y: 0, w: W, h: H };
        all.hidden = !crop;
        out.innerHTML = `<p class="muted">Reading…</p>`;
        ok.disabled = true;
        await new Promise((f) => setTimeout(f, 20));
        const c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(r.w)); c.height = Math.max(1, Math.round(r.h));
        const x = c.getContext("2d", { willReadFrequently: true })!;
        x.drawImage(img, r.x, r.y, r.w, r.h, 0, 0, c.width, c.height);
        let found: ReturnType<typeof recognise>;
        try { found = recognise(x.getImageData(0, 0, c.width, c.height).data, c.width, c.height); }
        catch (err) { console.error(err); found = { doc: emptyDoc(), doubts: [{ text: "This picture could not be read." }], bond: 1 }; }
        const wrong = found.doc.atoms.length ? await check(found.doc).catch(() => []) : [];
        if (me !== turn || !d.open) return;
        got = found.doc.atoms.length ? { ...found.doc, style: ed.doc.style } : null;
        ok.disabled = !got;
        out.innerHTML = got ? toSVG(got, 6).replace(/^<\?xml[^>]*>/, "") : `<p class="muted">No structure found.</p>`;
        d.querySelector(".formula")!.innerHTML = got ? `· ${formulaOf(got, new Set(got.atoms.map((a) => a.id))).replace(/(\d+)/g, "<sub>$1</sub>")}` : "";
        const doubts = [...found.doubts.slice(0, 8), ...wrong.slice(0, 3).map((w: { message: string }) => ({ text: w.message, at: undefined }))];
        let n = 0;
        const seen = doubts.map((q) => ({ text: q.text, at: q.at, n: q.at ? ++n : 0 }));
        marks.innerHTML = frame() + seen.map((q) => (q.at ? `<g transform="translate(${r.x + q.at.x} ${r.y + q.at.y}) scale(${unit})"><circle r="2.6"/><text y="1.2">${q.n}</text></g>` : "")).join("");
        list.innerHTML = seen.length && got ? `<b>Look at these first</b><ul>${seen.map((q) => `<li>${q.n ? `<span class="n">${q.n}</span>` : ""}${esc(q.text)}</li>`).join("")}</ul>` : "";
      };
      const at = (e: PointerEvent) => { const b = marks.getBoundingClientRect(); return { x: Math.min(W, Math.max(0, ((e.clientX - b.left) / b.width) * W)), y: Math.min(H, Math.max(0, ((e.clientY - b.top) / b.height) * H)) }; };
      marks.addEventListener("pointerdown", (e) => {
        const p = at(e), old = crop;
        e.preventDefault();
        marks.setPointerCapture(e.pointerId);
        const move = (ev: PointerEvent) => { const q = at(ev); crop = { x: Math.min(p.x, q.x), y: Math.min(p.y, q.y), w: Math.abs(p.x - q.x), h: Math.abs(p.y - q.y) }; marks.innerHTML = frame(); };
        const up = () => {
          marks.removeEventListener("pointermove", move);
          // a click, or a frame too small to hold anything
          if (crop && crop !== old && Math.min(crop.w, crop.h) < 2 * unit) crop = old;
          if (crop !== old || !old) void read();
        };
        marks.addEventListener("pointermove", move);
        marks.addEventListener("pointerup", up, { once: true });
      });
      all.addEventListener("click", () => { crop = null; void read(); });
      void read();
    },
  );
  turn++;
  if (res !== "ok" || !got) return;
  const doc = got as Doc;
  if (on) {
    // under the picture it came from, so the two can be compared on the page
    const b = bounds(doc.atoms);
    ed.insertDoc(doc, (on.x1 + on.x2) / 2 - (b.x0 + b.x1) / 2, Math.max(on.y1, on.y2) + 1.2 - b.y0);
    ed.setTool({ kind: "select" });
  } else placeTemplate({ id: "", name: "", doc } as Template);
  toast("Structure inserted. Compare it with the original before you use it.", 5000);
}

// ---------------------------------------------------------------- mechanism script

const SCRIPT_KEY = "mechdraw.lastScript";

async function copyPrompt() {
  const { LLM_PROMPT } = await import("./mechanism/script");
  try {
    await navigator.clipboard.writeText(LLM_PROMPT);
    toast("Prompt copied. Paste it into ChatGPT or Claude, discuss the mechanism, then ask for it “for mechdraw”.", 6000);
  } catch {
    toast("Couldn't reach the clipboard");
  }
}

/** Paste or type a mechanism script and draw it. */
async function mechanismDialog(initial?: string) {
  let text = initial ?? localStorage.getItem(SCRIPT_KEY) ?? "";
  let clear = false;
  const res = await dialog(
    `<h2>Draw a mechanism script</h2>
     <p style="margin-top:0;color:var(--muted)">Ask ChatGPT or Claude for the mechanism “for mechdraw” after giving it the prompt (button below), then paste its answer here. mechdraw lays out the structures, places the curved arrows and checks each step.</p>
     <textarea rows="16" name="t" spellcheck="false" placeholder="title: …&#10;species: [CH3:1][C:2](=[O:3])…&#10;arrow: lp 7 -> 2&#10;step: …&#10;species: …"></textarea>
     <label class="check"><input type="checkbox" name="clear"> Clear the drawing first</label>
     <div class="actions" style="justify-content:space-between">
       <span style="display:flex;gap:8px"><button type="button" class="prompt">Copy prompt for a chat</button><button type="button" class="example">Example</button><button type="button" class="file">Open file…</button></span>
       <span style="display:flex;gap:8px"><button value="">Cancel</button><button value="ok" class="primary">Draw</button></span>
     </div>`,
    (d) => {
      d.classList.add("wide");
      const t = d.querySelector("textarea")!;
      t.value = text;
      t.addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); d.close("ok"); } });
      d.querySelector(".prompt")!.addEventListener("click", copyPrompt);
      d.querySelector(".example")!.addEventListener("click", async () => {
        const { EXAMPLE_SCRIPT } = await import("./mechanism/script");
        t.value = EXAMPLE_SCRIPT;
      });
      d.querySelector(".file")!.addEventListener("click", async () => {
        const f = await openFile([{ name: "Mechanism script", extensions: ["mech", "txt"] }]);
        if (f) t.value = f.text;
      });
      setTimeout(() => t.focus());
      d.addEventListener("close", () => {
        text = t.value;
        clear = d.querySelector<HTMLInputElement>("[name=clear]")!.checked;
      });
    },
  );
  if (text.trim()) localStorage.setItem(SCRIPT_KEY, text);
  if (res !== "ok" || !text.trim()) return;
  if (clear) ed.setDoc(emptyDoc(ed.doc.style));
  await drawScript(text);
}

async function drawScript(text: string) {
  try {
    const { drawMechanism } = await import("./mechanism/draw");
    ed.history.push(ed.doc);
    const r = await drawMechanism(ed.doc, text);
    ed.afterDocChange();
    ed.fitView();
    const errors = r.problems.filter((p) => p.level === "error"), warnings = r.problems.filter((p) => p.level === "warning");
    const summary = `${r.script.species.length} species, ${r.script.species.reduce((n, s) => n + s.arrows.length, 0)} curved arrows`;
    if (!r.problems.length) return toast(`Drawn: ${summary}. All steps check out.`, 4000);
    const lines = (text.replace(/\r/g, "").split("\n"));
    const item = (p: (typeof r.problems)[number]) =>
      `<li class="${p.level}"><b>${p.line ? `Line ${p.line}` : "Script"}</b> ${esc(p.message)}${p.line ? `<code>${esc(lines[p.line - 1]?.trim() ?? "")}</code>` : ""}</li>`;
    const res = await dialog(
      `<h2>${errors.length ? "Drawn with problems" : "Drawn, with things to check"}</h2>
       <p style="margin-top:0;color:var(--muted)">${summary}. ${errors.length} error${errors.length === 1 ? "" : "s"}, ${warnings.length} warning${warnings.length === 1 ? "" : "s"}. You can paste this list back to the chat and ask it to fix the script.</p>
       <ul class="problems">${[...errors, ...warnings].map(item).join("")}</ul>
       <div class="actions"><button type="button" class="copy">Copy list</button><button value="edit">Edit script</button><button value="" class="primary">OK</button></div>`,
      (d) => {
        d.classList.add("wide");
        d.querySelector(".copy")!.addEventListener("click", () => {
          void navigator.clipboard.writeText(r.problems.map((p) => `${p.line ? `Line ${p.line}: ` : ""}${p.message}`).join("\n")).then(() => toast("Copied"));
        });
      },
    );
    if (res === "edit") await mechanismDialog(text);
  } catch (err) {
    toast("Could not draw the script: " + (err as Error).message, 6000);
  }
}

async function show3DSelection() {
  const ids = ed.hasSelection ? ed.selectedAtomIds() : undefined;
  const frags = ed.idx.fragments().filter((f) => !ids || f.some((id) => ids.has(id)));
  const real = frags.filter((f) => f.some((id) => { const a = ed.idx.atom.get(id)!; return a.el !== "*" || ABBREVIATIONS[a.label ?? ""]; }));
  if (!real.length) return toast("Draw or select a molecule first");
  if (real.length > 1 && !ids) return toast("Select the molecule to show in 3D");
  const set = new Set(real.flat());
  if ([...set].some((id) => { const a = ed.idx.atom.get(id)!; return a.stub || (a.el === "*" && !ABBREVIATIONS[a.label ?? ""]); })) {
    toast("Backbone stubs and text labels are left out of the 3D model", 4000);
    for (const id of [...set]) { const a = ed.idx.atom.get(id)!; if (a.stub || (a.el === "*" && !ABBREVIATIONS[a.label ?? ""])) set.delete(id); }
  }
  try {
    const c = await chem();
    const molfile = await c.molfileOf(ed.doc, set);
    const info = await c.identify(ed.doc, set).catch(() => null);
    let title = info?.formula || "molecule";
    if (info?.inchikey) {
      const n = await (await import("./names/resolve")).nameOffline(info.inchikey);
      if (n?.match === "dictionary") title = n.name;
    }
    const { show3D } = await import("./ui/viewer3d");
    await show3D(molfile, title);
  } catch (err) {
    toast("3D failed: " + (err as Error).message, 6000);
  }
}

// ---------------------------------------------------------------- properties panel

function row(label: string, control: HTMLElement): HTMLElement {
  const r = document.createElement("div");
  r.className = "row";
  r.appendChild(Object.assign(document.createElement("label"), { textContent: label }));
  r.appendChild(control);
  return r;
}
function seg<T extends string | number>(opts: [T, string, string?][], value: T | undefined, onPick: (v: T) => void): HTMLElement {
  const s = document.createElement("div");
  s.className = "seg";
  for (const [v, l, tip] of opts) {
    const b = document.createElement("button");
    if (l.startsWith("<svg")) b.innerHTML = l; else b.textContent = l;
    if (tip) { b.title = tip; b.setAttribute("aria-label", tip); }
    if (v === value) b.className = "on";
    b.addEventListener("click", () => onPick(v));
    s.appendChild(b);
  }
  return s;
}
/** A strip of buttons that each do something once. */
function tools(items: [string, string, () => void][]): HTMLElement {
  const s = Object.assign(document.createElement("div"), { className: "seg" });
  for (const [label, title, fn] of items) {
    const b = Object.assign(document.createElement("button"), { textContent: label, title });
    b.addEventListener("click", fn);
    s.appendChild(b);
  }
  return s;
}
function input(value: string, onCommit: (v: string) => void, placeholder = ""): HTMLInputElement {
  const i = document.createElement("input");
  i.type = "text";
  i.value = value;
  i.placeholder = placeholder;
  i.addEventListener("change", () => onCommit(i.value));
  return i;
}
function h3(text: string) {
  return Object.assign(document.createElement("h3"), { textContent: text });
}

let infoToken = 0;

let sliding = false;
const FOLD_KEY = "mechdraw.panelFolds";
const folds = new Set<string>(JSON.parse(localStorage.getItem(FOLD_KEY) || "[]"));

/** Cards of a panel part: each heading and the rows under it become one, which folds with a click on the heading. */
function cards(into: HTMLElement, from: HTMLElement) {
  let card: HTMLElement | null = null;
  for (const k of [...from.children]) {
    if (k.tagName === "H3" || !card) {
      card = document.createElement("div");
      card.className = "card";
      into.appendChild(card);
      if (k.tagName === "H3") {
        const name = k.textContent!.replace(/ ?\(?\d+.*$/, ""), box = card;
        box.classList.toggle("closed", folds.has(name));
        k.addEventListener("click", () => {
          if (folds.has(name)) folds.delete(name); else folds.add(name);
          box.classList.toggle("closed", folds.has(name));
          localStorage.setItem(FOLD_KEY, JSON.stringify([...folds]));
        });
      }
    }
    card.appendChild(k);
  }
}

/** Side panel: the look of the selection above, its chemistry below. Both are always in view. */
function renderPanel() {
  if (sliding) return; // the slider being dragged lives in the panel
  const p = $("#panel");
  const top = p.querySelector(".look")?.scrollTop ?? 0;
  document.querySelector(".palette")?.dispatchEvent(new Event("dismiss"));
  const look = Object.assign(document.createElement("section"), { className: "look" });
  const chemistry = Object.assign(document.createElement("section"), { className: "chemistry" });
  const tmp = document.createElement("div");
  fillPanel(tmp);
  cards(look, tmp);
  tmp.replaceChildren();
  chemistryPanel(tmp);
  cards(chemistry, tmp);
  p.replaceChildren(look, chemistry);
  // number fields for sizes get a slider beside them
  const live = {
    start: () => { sliding = true; ed.history.hold(true); },
    end: () => { sliding = false; ed.history.hold(false); renderPanel(); },
  };
  p.querySelectorAll<HTMLInputElement>('.row input[type="number"][data-slider]').forEach((n) => sliderize(n, live));
  look.scrollTop = top;
}

/** The molecule the chemistry part is about: the selected one, or the only one on the page. */
function chemistryPanel(p: HTMLElement) {
  const atoms = ed.selectedAtomIds();
  for (const b of ed.doc.bonds) if (ed.sel.bonds.has(b.id)) { atoms.add(b.a); atoms.add(b.b); }
  const real = ed.idx.fragments().filter((f) => f.some((id) => ed.idx.atom.get(id)!.el !== "*"));
  if (atoms.size) moleculeInfo(p, atoms);
  else if (!ed.hasSelection && real.length === 1) moleculeInfo(p, new Set(real[0]));
  else {
    p.appendChild(h3("Chemistry"));
    infoToken++;
    p.appendChild(Object.assign(document.createElement("div"), { className: "hint", textContent: real.length > 1 ? `${real.length} molecules on the page. Select one to see its name, formula and mass, or to turn it into 3D.` : real.length ? "Select the molecule to see its name, formula and mass." : "The name, formula and mass of what you draw appear here." }));
  }
  if (ed.problems.size) {
    // one line per distinct problem; clicking selects every atom it concerns
    const byMsg = new Map<string, number[]>();
    for (const [id, msg] of ed.problems) byMsg.set(msg, [...(byMsg.get(msg) ?? []), id]);
    p.appendChild(h3(`Chemistry problems (${byMsg.size})`));
    for (const [msg, ids] of byMsg) {
      const d = Object.assign(document.createElement("div"), { className: "problem", textContent: msg });
      d.title = ids.length > 1 ? `Click to select these ${ids.length} atoms` : "Click to select this atom";
      d.addEventListener("click", () => ed.selectAtoms(ids));
      p.appendChild(d);
    }
  }
}

function fillPanel(p: HTMLElement) {
  p.innerHTML = "";
  const atoms = [...ed.sel.atoms].map((id) => ed.idx.atom.get(id)!).filter(Boolean);
  const bonds = [...ed.sel.bonds].map((id) => ed.idx.bond.get(id)!).filter(Boolean);
  if (atoms.length === 1 && bonds.length === 0) atomPanel(p, atoms[0]);
  else if (bonds.length === 1 && atoms.length <= 2) bondPanel(p, bonds[0]);
  else if (ed.hasSelection) selectionPanel(p, atoms, bonds);
  else {
    p.appendChild(h3("Drawing"));
    p.appendChild(Object.assign(document.createElement("div"), {
      className: "hint",
      innerHTML: `Click to place a bond; drag from an atom to draw one. Hover an atom and type <b>N</b>, <b>O</b>, <b>S</b>… to change it, or press <b>Enter</b> to type a label (OH, NH3+, CO2Me, Ser_nuc). Hover a bond and press <b>1</b>, <b>2</b>, <b>3</b>, <b>W</b>, <b>H</b>. Right-click anything for more.`,
    }));
    p.appendChild(h3("Style"));
    p.appendChild(row("Preset", Object.assign(document.createElement("span"), { textContent: ed.doc.style.name })));
    const col = document.createElement("select");
    for (const c of COLUMNS) col.appendChild(new Option(c.name, String(c.width), false, c.width === ed.doc.column));
    col.addEventListener("change", () => ed.change((d) => (d.column = Number(col.value))));
    p.appendChild(row("Column guide", col));
    if (ed.tool.kind === "curved" || ed.tool.kind === "arrow") {
      p.appendChild(h3("New arrows"));
      p.appendChild(row("Colour", colourPick(ed.arrowColor ?? "#000000", (c) => { ed.arrowColor = c; ed.savePrefs(); renderPanel(); })));
    }
  }
  if (textEditing?.t && !ed.sel.texts.size) textPanel(p, [textEditing.t]);
}

/** Residue names and free text labels: the side panel shows text settings, not atom chemistry. */
const isTextLabel = (a: Atom) => !!a.label && (a.stub || a.el === "*");

function labelPanel(p: HTMLElement, a: Atom) {
  p.appendChild(h3(a.stub ? "Residue name" : "Text label"));
  p.appendChild(row("Text", input(a.label ?? "", (v) => ed.applyLabel(a.id, v), a.stub ? "Ser172, His57, Ser_{nuc}" : "R, (...), Enz")));
  labelStyleRows(p, a);
}

/** Size, bold/italic/underline, sub/superscript and colour for any drawn label. */
function labelStyleRows(p: HTMLElement, a: Atom) {
  const size = document.createElement("input");
  size.type = "number";
  size.step = "0.5";
  size.min = "4";
  size.value = String(a.fs ?? ed.doc.style.fontSize);
  size.dataset.slider = "36";
  size.addEventListener("change", () => ed.setAtom(a.id, { fs: parseFloat(size.value) || undefined }));
  p.appendChild(row("Size (pt)", size));
  const face = document.createElement("div");
  face.className = "seg face";
  for (const [k, title] of [["bold", "Bold"], ["italic", "Italic"], ["underline", "Underline"]] as const) {
    const b = keepFocus(document.createElement("button"));
    b.innerHTML = k === "bold" ? "<b>B</b>" : k === "italic" ? "<i>I</i>" : "<u>U</u>";
    b.title = `${title}: selected characters while typing, otherwise the whole name`;
    if (a[k]) b.className = "on";
    b.addEventListener("click", () => {
      if (wrapTyped(k)) return;
      ed.setAtom(a.id, { [k]: a[k] ? undefined : true });
    });
    face.appendChild(b);
  }
  p.appendChild(row("Style", face));
  const script = document.createElement("div");
  script.className = "seg";
  for (const [l, open, title] of [["x₂", "subscript", "Subscript"], ["x²", "superscript", "Superscript"]] as const) {
    const b = keepFocus(document.createElement("button"));
    b.textContent = l;
    b.title = `${title} for the selected characters (e.g. the "nuc" in Ser_nuc)`;
    b.addEventListener("click", () => {
      if (!wrapTyped(open)) { editLabel(a); toast(`Select the characters to make ${title.toLowerCase()}, then click ${l}`); }
    });
    script.appendChild(b);
  }
  p.appendChild(row("Script", script));
  p.appendChild(row("Colour", colourPick(a.color ?? "#000000", (c) => ed.setAtom(a.id, { color: c }))));
}

function atomPanel(p: HTMLElement, a: Atom) {
  if (isTextLabel(a)) return labelPanel(p, a);
  p.appendChild(h3("Atom"));
  p.appendChild(row("Label", input(a.label ?? labelText(a), (v) => ed.applyLabel(a.id, v), "C, N, OH, CO2Me, Ser_nuc")));
  const styled = !!a.label || a.el !== "C";
  if (styled) { p.appendChild(h3("Label text")); labelStyleRows(p, a); p.appendChild(h3("Charge and hydrogens")); }
  p.appendChild(row("Charge", seg<number>([[-2, "2−"], [-1, "−"], [0, "0"], [1, "+"], [2, "2+"]], a.charge ?? 0, (v) => ed.setAtom(a.id, { charge: v || undefined }))));
  p.appendChild(row("Hydrogens", seg<number>([[-1, "auto"], [0, "0"], [1, "1"], [2, "2"], [3, "3"]], a.hCount ?? -1, (v) => ed.setAtom(a.id, { hCount: v < 0 ? undefined : v }))));
  p.appendChild(row("Lone pairs", seg<number>([[0, "0"], [1, "1"], [2, "2"], [3, "3"]], a.lonePairs ?? 0, (v) => ed.setAtom(a.id, { lonePairs: v || undefined }))));
  p.appendChild(row("Radical", seg<number>([[0, "none"], [1, "•"], [2, "••"]], a.radical ?? 0, (v) => ed.setAtom(a.id, { radical: v || undefined }))));
  p.appendChild(row("Isotope", input(a.isotope ? String(a.isotope) : "", (v) => ed.setAtom(a.id, { isotope: parseInt(v, 10) || undefined }), "e.g. 13")));
  p.appendChild(row("Atom tag", input(a.tag ?? "", (v) => ed.setAtom(a.id, { tag: v || undefined }), "C1, O1, N_ε")));
  if (!styled) p.appendChild(row("Colour", colourPick(a.color ?? "#000000", (c) => ed.setAtom(a.id, { color: c }))));
  const chk = document.createElement("input");
  chk.type = "checkbox";
  chk.checked = !!a.noCheck;
  chk.addEventListener("change", () => ed.setAtom(a.id, { noCheck: chk.checked || undefined }));
  p.appendChild(row("Don't check", chk));
  if (a.label && ABBREVIATIONS[a.label]) {
    const b = document.createElement("button");
    b.textContent = "Expand into atoms";
    b.addEventListener("click", async () => {
      const { expandAbbreviation } = await chem();
      ed.history.push(ed.doc);
      await expandAbbreviation(ed.doc, a.id);
      ed.afterDocChange();
    });
    p.appendChild(row("Group", b));
  }
}

function labelText(a: Atom): string {
  if (a.el === "C" && a.hCount === undefined) return "C";
  return a.el + (a.hCount ? "H" + (a.hCount > 1 ? a.hCount : "") : "") + (a.charge ? (Math.abs(a.charge) > 1 ? Math.abs(a.charge) : "") + (a.charge > 0 ? "+" : "-") : "");
}

function bondPanel(p: HTMLElement, b: Bond) {
  p.appendChild(h3("Bond"));
  p.appendChild(row("Order", seg<number>([[1, "1"], [2, "2"], [3, "3"], [1.5, "arom."], [0, "0"]], b.order, (v) => ed.setBond(b.id, { order: v as Bond["order"] }))));
  const style = document.createElement("select");
  for (const [v, l] of BOND_STYLES) style.appendChild(new Option(l, v, false, v === b.style));
  style.addEventListener("change", () => ed.setBond(b.id, { style: style.value as Bond["style"] }));
  p.appendChild(row("Style", style));
  if (b.order === 2 || b.order === 1.5) p.appendChild(row("2nd line", seg<string>([["auto", "auto"], ["left", "left"], ["center", "centre"], ["right", "right"]], b.dbl ?? "auto", (v) => ed.setBond(b.id, { dbl: v as Bond["dbl"] }))));
  const flip = document.createElement("button");
  flip.textContent = "Flip direction";
  flip.className = "small-btn";
  flip.addEventListener("click", () => ed.setBond(b.id, { a: b.b, b: b.a }));
  p.appendChild(row("", flip));
  p.appendChild(row("Colour", colourPick(b.color ?? "#000000", (c) => ed.setBond(b.id, { color: c }))));
}

function selectionPanel(p: HTMLElement, atoms: Atom[], bonds: Bond[]) {
  if (atoms.length || bonds.length) {
    p.appendChild(h3("Selection"));
    const parts = [`${atoms.length} atoms`, `${bonds.length} bonds`];
    if (ed.sel.texts.size) parts.push(`${ed.sel.texts.size} texts`);
    const nArrows = ed.sel.arrows.size + ed.sel.curves.size + ed.sel.arcs.size;
    if (nArrows) parts.push(`${nArrows} arrows`);
    p.appendChild(Object.assign(document.createElement("div"), { className: "hint", textContent: parts.join(", ") }));
    const inSel = [...atoms, ...bonds];
    p.appendChild(row("Colour", colourPick(shared(inSel.map((x) => x.color), "#000000"), colourSelection)));
    const ids = new Set(atoms.map((x) => x.id));
    if (atoms.length) {
      const halo = (ed.doc.highlights ?? []).filter((h) => h.atoms.some((id) => ids.has(id)));
      p.appendChild(row("Highlight", colourPick(halo.length ? shared(halo.map((h) => h.color)) : undefined, highlightSelection, HALO_COLOURS)));
    }
    p.appendChild(row("Arrange", tools([["↔", "Flip left to right", () => ed.flip("h")], ["↕", "Flip top to bottom", () => ed.flip("v")], ["Bond length", "Give all bonds the length of the drawing style", () => ed.normaliseBondLength()]])));
    // line up several molecules against each other
    if (ed.idx.fragments().filter((f) => f.some((id) => ids.has(id))).length + ed.sel.texts.size > 1) p.appendChild(row("Align", tools([
      ["⇤", "Align left edges", () => alignSelection("left")], ["↔", "Align centres", () => alignSelection("centre")], ["⇥", "Align right edges", () => alignSelection("right")],
      ["⤒", "Align tops", () => alignSelection("top")], ["↕", "Align middles", () => alignSelection("middle")], ["⤓", "Align bottoms", () => alignSelection("bottom")],
    ])));
    const pic = document.createElement("input");
    pic.type = "checkbox";
    pic.checked = ed.scaleAsPicture;
    pic.addEventListener("change", () => { ed.scaleAsPicture = pic.checked; ed.savePrefs(); });
    const scale = row("Resize lines and text too", pic);
    scale.classList.add("check");
    scale.title = "When the selection is resized, its lines and letters grow with it";
    p.appendChild(scale);
    const rs = atoms.length ? ringsInSelection() : [];
    if (rs.length) {
      p.appendChild(h3(rs.length > 1 ? `Rings (${rs.length})` : "Ring"));
      const fills = rs.map(findFill);
      p.appendChild(row("Shade", colourPick(fills.some(Boolean) ? shared(fills.map((f) => f?.color), "none") : undefined, (c) => shadeRings(rs, c, fillGradient), RING_COLOURS)));
      if (fills.some(Boolean)) p.appendChild(row("", seg<number>([[0, "flat"], [1, "gradient"]], fills.find(Boolean)!.gradient ? 1 : 0, (v) => { fillGradient = !!v; shadeRings(rs, fills.find(Boolean)!.color, fillGradient); })));
      // delocalised electrons and charge drawn in the ring
      const m = rs.map(findMark).find(Boolean);
      const hybrid = rs.every((r) => r.every((a, i) => ed.idx.bondBetween(a, r[(i + 1) % r.length])?.order === 1.5));
      const cur: RingMarkKind = !m ? (hybrid ? "hex" : "none") : m.span ? "arc" : m.dashed ? "dashed" : "circle";
      const opts: [RingMarkKind, string, string][] = [["none", RING_GLYPHS.none, "Alternating double bonds"], ["hex", RING_GLYPHS.hex, "Resonance: a dashed line inside every bond"], ["circle", RING_GLYPHS.circle, "Circle"], ["dashed", RING_GLYPHS.dashed, "Dashed circle"]];
      if (rs.some((r) => ncnSpan(r))) opts.push(["arc", "NCN", "Dashed arc over N–C–N, as in protonated His"]);
      p.appendChild(row("Electrons", seg<RingMarkKind>(opts, cur, (v) => void markRings(rs, v, m?.sign))));
      if (m) p.appendChild(row("Charge", seg<string>([["", "none"], ["+", "+"], ["−", "−"], ["δ+", "δ+"]], m.sign ?? "", (v) => void markRings(rs, cur, v))));
    }
  }
  const texts = ed.doc.texts.filter((t) => ed.sel.texts.has(t.id));
  if (texts.length === 1 && texts[0].cpd) compoundRows(p, texts[0]);
  if (texts.length) textPanel(p, texts);
  const arrowsSel = [...ed.doc.arrows.filter((a) => ed.sel.arrows.has(a.id)), ...ed.doc.curves.filter((k) => ed.sel.curves.has(k.id)), ...ed.doc.arcs.filter((a) => ed.sel.arcs.has(a.id))];
  if (arrowsSel.length) arrowPanel(p, arrowsSel);
}

// ---------------------------------------------------------------- text and arrow settings

/** The caption being typed, if any: the text panel's buttons then act on its selected characters. */
let textEditing: { ta: RichEditor; t?: TextBox; atom?: number; fresh?: boolean } | null = null;

/** A panel button that doesn't take focus away from the caption being typed. */
function keepFocus<T extends HTMLElement>(el: T): T {
  el.addEventListener("mousedown", (e) => { if (textEditing) e.preventDefault(); });
  return el;
}

/** Wrap the characters selected in the caption editor in markup (sub, sup, bold…). */
/** Format the characters selected in the open label/caption editor. */
function wrapTyped(cmd: RichCommand): boolean {
  if (!textEditing || !textEditing.ta.hasSelection()) return false;
  textEditing.ta.command(cmd);
  return true;
}

function textPanel(p: HTMLElement, texts: TextBox[]) {
  const first = texts[0];
  const set = (fn: (t: TextBox) => void) => {
    if (textEditing?.t && !ed.doc.texts.includes(textEditing.t)) fn(textEditing.t); // a caption not yet placed
    else ed.change(() => texts.forEach(fn));
    styleCaptionEditor();
  };
  p.appendChild(h3(texts.length > 1 ? `Text (${texts.length})` : "Text"));
  const font = document.createElement("select");
  for (const [v, l] of [["sans", `Sans (${ed.doc.style.font.split(",")[0].replace(/['"]/g, "")})`], ["serif", "Serif (Times)"], ["mono", "Mono (Courier)"]] as const) font.appendChild(new Option(l, v, false, (first.font ?? "sans") === v));
  font.addEventListener("change", () => set((t) => (t.font = font.value === "sans" ? undefined : (font.value as TextBox["font"]))));
  p.appendChild(row("Font", font));
  const size = document.createElement("input");
  size.type = "number";
  size.step = "0.5";
  size.min = "4";
  size.value = String(first.size ?? ed.doc.style.captionSize);
  size.dataset.slider = "36";
  size.addEventListener("change", () => set((t) => (t.size = parseFloat(size.value) || undefined)));
  p.appendChild(row("Size (pt)", size));
  p.appendChild(row("Align", keepFocus(seg<string>([["left", "left"], ["center", "centre"], ["right", "right"]], first.align ?? "center", (v) => set((t) => (t.align = v as TextBox["align"]))))));
  // bold / italic / underline: on the selected characters while typing, else on the whole caption
  const face = document.createElement("div");
  face.className = "seg face";
  for (const [k, title] of [["bold", "Bold"], ["italic", "Italic"], ["underline", "Underline"]] as const) {
    const b = keepFocus(document.createElement("button"));
    b.innerHTML = k === "bold" ? "<b>B</b>" : k === "italic" ? "<i>I</i>" : "<u>U</u>";
    b.title = `${title}: selected characters while typing, otherwise the whole text`;
    if (texts.every((t) => t[k])) b.className = "on";
    b.addEventListener("click", () => {
      if (wrapTyped(k)) return;
      const on = !texts.every((t) => t[k]);
      set((t) => (t[k] = on || undefined));
    });
    face.appendChild(b);
  }
  p.appendChild(row("Style", face));
  const script = document.createElement("div");
  script.className = "seg";
  for (const [l, open, title] of [["x₂", "subscript", "Subscript"], ["x²", "superscript", "Superscript"]] as const) {
    const b = keepFocus(document.createElement("button"));
    b.textContent = l;
    b.title = `${title} for the selected characters (double-click the text to type)`;
    b.addEventListener("click", () => {
      if (!wrapTyped(open)) {
        const t = texts[0];
        if (texts.length === 1) { editText(t, false); toast(`Select the characters to make ${title.toLowerCase()}, then click ${l}`); }
        else toast("Double-click a text and select characters first");
      }
    });
    script.appendChild(b);
  }
  p.appendChild(row("Script", script));
  p.appendChild(row("Colour", colourPick(shared(texts.map((t) => t.color), "#000000"), (c) => set((t) => (t.color = c)))));
  p.appendChild(row("Background", keepFocus(seg<string>([["none", "none"], ["pill", "pill"], ["rect", "box"]], first.box ?? "none", (v) => set((t) => { t.box = v === "none" ? undefined : (v as TextBox["box"]); if (t.box) t.fill ??= "#D9D9D9"; })))));
}

type Arrow = import("./model/types").Arrow;
type Model3D = import("./model/types").Model3D;
type AnyArrow = Arrow | import("./model/types").CurvedArrow | Arc;

/** A number field that becomes a slider in the panel. */
function numField(value: number, min: number, max: number, step: number, onSet: (v: number) => void): HTMLInputElement {
  const n = document.createElement("input");
  n.type = "number";
  n.min = String(min);
  n.max = String(max);
  n.step = String(step);
  n.value = String(Math.round(value * 100) / 100);
  n.dataset.slider = String(max);
  n.addEventListener("change", () => { const v = parseFloat(n.value); if (isFinite(v)) onSet(Math.min(max, Math.max(min, v))); });
  return n;
}

/** Conditions typed on the arrow itself, so they stay centred on it. */
function conditionRows(p: HTMLElement, a: Arrow) {
  for (const [k, label, hint] of [["above", "Above", "Pd(PPh3)4, K2CO3"], ["below", "Below", "DMF, 80 °C, 12 h"]] as const) {
    const t = document.createElement("textarea");
    t.rows = 2;
    t.value = a[k] ?? "";
    t.placeholder = hint;
    t.dataset.cond = k;
    t.title = "Formulas get their subscripts by themselves. _x and ^x for others, **bold**, *italic*. Enter for a new line.";
    t.addEventListener("keydown", (e) => e.stopPropagation());
    // shown on the arrow while typing; one undo step for each time the box is used
    let started = false;
    t.addEventListener("focus", () => (started = false));
    t.addEventListener("input", () => {
      const x = ed.doc.arrows.find((y) => y.id === a.id);
      if (!x) return;
      if (!started) { ed.history.push(ed.doc); started = true; ed.dirty = true; renderTopbar(); updateTitle(); }
      if (t.value.trim()) x[k] = t.value; else delete x[k];
      ed.render();
      clearTimeout(autosaveTimer);
      autosaveTimer = window.setTimeout(autosave, 400);
    });
    p.appendChild(row(label, t));
  }
  p.appendChild(row("Text size (pt)", numField(a.ts ?? ed.doc.style.captionSize, 4, 36, 0.5, (v) => ed.change((d) => { const x = d.arrows.find((y) => y.id === a.id); if (x) x.ts = v === d.style.captionSize ? undefined : v; }))));
  const swap = Object.assign(document.createElement("button"), { textContent: "Swap above and below", className: "small-btn" });
  swap.addEventListener("click", () => ed.change((d) => { const x = d.arrows.find((y) => y.id === a.id); if (x) [x.above, x.below] = [x.below, x.above]; }));
  p.appendChild(row("", swap));
}

/** The words on an arc, shown while typing. */
function arcTextRows(p: HTMLElement, a: Arc) {
  const t = Object.assign(document.createElement("input"), { value: (a.text ?? "").replace(/\n/g, " / "), placeholder: a.textAt === "on" ? "SET, HAT" : "Name of the step", title: "_x and ^x for subscripts and superscripts, **bold**, *italic*, / for a new line" });
  t.dataset.arcText = "1";
  let started = false;
  t.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") t.blur(); });
  t.addEventListener("focus", () => (started = false));
  t.addEventListener("input", () => {
    const x = ed.doc.arcs.find((y) => y.id === a.id);
    if (!x) return;
    if (!started) { ed.history.push(ed.doc); started = true; ed.dirty = true; renderTopbar(); updateTitle(); }
    if (t.value.trim()) x.text = t.value.replace(/ \/ /g, "\n"); else delete x.text;
    ed.render();
    clearTimeout(autosaveTimer);
    autosaveTimer = window.setTimeout(autosave, 400);
  });
  t.addEventListener("change", () => ed.onChange("sel"));
  p.appendChild(row("Text", t));
  if (!a.text) return;
  const arc = () => ed.doc.arcs.find((y) => y.id === a.id)!;
  p.appendChild(row("Placed", seg<string>([["out", "outside"], ["in", "inside"], ["on", "tag", "A tag on the line, for SET or HAT"]], a.textAt ?? "out", (v) => ed.change(() => { if (v === "out") delete arc().textAt; else arc().textAt = v as Arc["textAt"]; }))));
  if (a.textAt === "on") p.appendChild(row("Tag colour", colourPick(a.textFill ?? TAG_FILL, (c) => ed.change(() => (arc().textFill = c ?? "#FFFFFF")), HALO_COLOURS)));
  p.appendChild(row("Text size (pt)", numField(a.ts ?? ed.doc.style.captionSize, 4, 36, 0.5, (v) => ed.change(() => (arc().ts = v)))));
}

/** Select an arc and put the cursor in its text. */
function editArcText(id: number) {
  ed.clearSelection(false);
  ed.sel.arcs.add(id);
  ed.render();
  ed.onChange("sel");
  $("#panel").querySelector<HTMLInputElement>("[data-arc-text]")?.focus();
}

// ---------------------------------------------------------------- pocket, energy profile, linked cycles

const POCKET_FILLS = ["#F1F5FA", "#FFFFFF", "#E8F3EC", "#FDF1E3", "#FBEAEA", "#F1EBF8", "#E3EEF9"];

/** Mould a pocket around these atoms. */
function fitPocket(a: Arrow, ids: Iterable<number>, margin = 0.9) {
  const L = ed.doc.style.bondLength, boxes = new Map([...labelBoxes(ed.doc, ed.idx)].map(([id, b]) => [id, { ...b, x0: b.x0 / L, x1: b.x1 / L, y0: b.y0 / L, y1: b.y1 / L }]));
  const pts = pocketOutline(ed.idx, ids, margin, boxes);
  if (pts.length) setOutline(a, pts);
}

function addPocket() {
  const ids = ed.selectedAtomIds();
  if (!ids.size) return toast("Select the substrate and the residues first, then add the pocket", 4500);
  let id = 0;
  ed.change((d) => { id = newId(d); const a: Arrow = { id, x1: 0, y1: 0, x2: 1, y2: 1, kind: "shape", shape: "pocket" }; fitPocket(a, ids); d.arrows.push(a); });
  ed.setTool({ kind: "select" });
  ed.clearSelection(false);
  ed.sel.arrows.add(id);
  ed.render();
  ed.onChange("sel");
}

const PROFILE_EXAMPLE = "ES 0.0\nTS1‡ 16.2\nINT 4.8\nTS2‡ 12.1\nEP -6.3";

/** Type states and energies; the diagram beside them follows. */
async function profileDialog(id?: number) {
  const old = id === undefined ? undefined : ed.doc.arrows.find((a) => a.id === id)?.profile;
  const read = (d: HTMLElement) => {
    const q = <T extends HTMLElement>(s: string) => d.querySelector<T>(s)!;
    const { paths, problems } = parseProfile(q<HTMLTextAreaElement>("textarea").value), axis = q<HTMLInputElement>("[name=axis]").value.trim();
    paths.forEach((x, i) => { const c = old?.paths[i]?.color; if (c) x.color = c; });
    return { profile: { paths, ...(axis ? { axis } : {}), ...(q<HTMLSelectElement>("[name=lines]").value === "smooth" ? { smooth: true } : {}) } as Profile, problems };
  };
  let made: Profile | null = null;
  const res = await dialog(
    `<h2>Energy profile</h2>
     <div class="profile-edit"><div>
       <textarea rows="11" spellcheck="false">${esc(old ? profileText(old) : PROFILE_EXAMPLE)}</textarea>
       <p class="hint">One state on each line: its name, then its energy. To compare paths, leave an empty line between them; a line without a number names the path. Use - for a state one of them lacks.</p>
       <label>Axis<input name="axis" value="${esc(old ? old.axis ?? "" : "ΔG (kcal/mol)")}"></label>
       <label>Lines<select name="lines"><option value="bars">Bars</option><option value="smooth"${old?.smooth ? " selected" : ""}>Smooth curve</option></select></label>
     </div><div class="profile-view"></div></div>
     <div class="actions"><button value="">Cancel</button><button value="ok" class="primary">${old ? "Apply" : "Insert"}</button></div>`,
    (d) => {
      const show = () => {
        const { profile, problems } = read(d), view = d.querySelector(".profile-view")!;
        d.querySelector<HTMLButtonElement>("button.primary")!.disabled = !profile.paths.length || problems.length > 0;
        if (problems.length || !profile.paths.length) { view.textContent = problems[0] ?? "Type a state and its energy, such as TS1 16.2"; return; }
        const s = profileSize(profile);
        view.innerHTML = toSVG({ ...emptyDoc(ed.doc.style), arrows: [{ id: 1, x1: 0, y1: 0, x2: s.w, y2: s.h, kind: "shape", shape: "profile", profile }] }, 8).replace(/^<\?xml[^>]*>/, "");
      };
      d.querySelectorAll("textarea,input,select").forEach((e) => { e.addEventListener("input", show); e.addEventListener("keydown", (k) => k.stopPropagation()); });
      d.addEventListener("close", () => (made = read(d).profile));
      show();
    },
  );
  if (res !== "ok" || !made) return;
  const profile = made as Profile, b = svg.getBoundingClientRect(), c = ed.toDoc({ clientX: b.left + b.width / 2, clientY: b.top + b.height / 2 }), s = profileSize(profile);
  let nid = id ?? 0;
  ed.change((d) => {
    const a = d.arrows.find((x) => x.id === id);
    if (a) { const grow = profileSize(profile).w / profileSize(a.profile ?? profile).w; a.x2 = a.x1 + (a.x2 - a.x1) * grow; a.profile = profile; return; }
    nid = newId(d);
    d.arrows.push({ id: nid, kind: "shape", shape: "profile", profile, x1: c.x - s.w / 2, y1: c.y - s.h / 2, x2: c.x + s.w / 2, y2: c.y + s.h / 2 });
  });
  ed.setTool({ kind: "select" });
  ed.clearSelection(false);
  ed.sel.arrows.add(nid);
  ed.render();
  ed.onChange("sel");
}

async function twinDialog() {
  let v = { left: 3, right: 3, tag: "SET", light: true };
  const res = await dialog(
    `<h2>Linked cycles</h2>
     <p style="margin-top:0;color:var(--muted)">Two cycles that touch where one hands an electron, a hydrogen or energy to the other. Every step gets a space to click and draw in.</p>
     <div class="grid">
       <label>Steps, left cycle<input type="number" name="left" min="2" max="8" value="3"></label>
       <label>Steps, right cycle<input type="number" name="right" min="2" max="8" value="3"></label>
       <label>Tag between them<input name="tag" value="SET" list="twin-tags"><datalist id="twin-tags"><option>SET<option>HAT<option>EnT<option>PCET</datalist></label>
       <label>Light (hν) at the left cycle<input type="checkbox" name="light" checked></label>
     </div>
     <div class="actions"><button value="">Cancel</button><button value="ok" class="primary">Create</button></div>`,
    (d) => d.addEventListener("close", () => {
      const q = (k: string) => d.querySelector<HTMLInputElement>(`[name=${k}]`)!, n = (k: string) => Math.min(8, Math.max(2, parseInt(q(k).value, 10) || 3));
      v = { left: n("left"), right: n("right"), tag: q("tag").value.trim(), light: q("light").checked };
    }),
  );
  if (res !== "ok") return;
  const { twinCycles } = await import("./mechanism/twin");
  const t = twinCycles(v.left, v.right, v.tag), b = svg.getBoundingClientRect(), c = ed.toDoc({ clientX: b.left + b.width / 2, clientY: b.top + b.height / 2 }), dx = c.x - t.r[0], dy = c.y;
  ed.change((d) => {
    for (const a of t.arcs) d.arcs.push({ ...a, x: a.x + dx, y: a.y + dy, id: newId(d), color: "#808080" });
    if (v.light) {
      // beside the middle of the arc furthest from the other cycle, outside the circle
      const own = t.arcs.filter((a) => a.x === 0), far = own.reduce((p, q) => (Math.cos((q.a0 + q.a1) / 2) < Math.cos((p.a0 + p.a1) / 2) - 1e-6 ? q : p)), m = (far.a0 + far.a1) / 2;
      const x = dx + (t.r[0] + 2) * Math.cos(m), y = dy + (t.r[0] + 1.6) * Math.sin(m);
      d.arrows.push({ id: newId(d), kind: "shape", shape: "sym-hv", x1: x - 2.2, y1: y - 0.6, x2: x + 0.3, y2: y + 0.6, color: "#C77700" });
    }
  });
  ed.setTool({ kind: "select" });
  ed.fitView();
}

function picturePanel(p: HTMLElement, pics: Arrow[]) {
  const first = pics[0];
  p.appendChild(row("Width (cm)", numField((Math.abs(first.x2 - first.x1) * ed.doc.style.bondLength) / 72 * 2.54, 0.5, 20, 0.1, (v) => ed.change(() => pics.forEach((a) => {
    const w = Math.abs(a.x2 - a.x1) || 1, h = Math.abs(a.y2 - a.y1), to = (v / 2.54) * 72 / ed.doc.style.bondLength;
    const x = Math.min(a.x1, a.x2), y = Math.min(a.y1, a.y2);
    Object.assign(a, { x1: x, y1: y, x2: x + to, y2: y + (h * to) / w });
  })))));
  p.appendChild(row("Opacity (%)", numField(Math.round((first.opacity ?? 1) * 100), 5, 100, 5, (v) => ed.change(() => pics.forEach((a) => (a.opacity = v >= 100 ? undefined : v / 100))))));
  const btns = Object.assign(document.createElement("div"), { className: "btnrow" });
  const add = (label: string, title: string, fn: () => void) => {
    const b = Object.assign(document.createElement("button"), { textContent: label, title, className: "small-btn" });
    b.addEventListener("click", fn);
    btns.appendChild(b);
  };
  add("Lock", "Draw over the picture without moving it. Edit → Unlock pictures frees it again.", () => { ed.change(() => pics.forEach((a) => (a.lock = true))); ed.clearSelection(); toast("Locked. Edit → Unlock pictures frees it again."); });
  if (pics.length === 1) add("Read structure…", "Turn the chemical structure in this picture into an editable drawing", () => void pictureToStructure(pictureData(pics[0].pic), pics[0]));
  add("Original proportions", "Undo any stretching", async () => {
    const sizes = await Promise.all(pics.map((a) => pictureSize(pictureData(a.pic) ?? "").catch(() => null)));
    ed.change(() => pics.forEach((a, i) => { const s = sizes[i]; if (s) Object.assign(a, { y1: Math.min(a.y1, a.y2), y2: Math.min(a.y1, a.y2) + (Math.abs(a.x2 - a.x1) * s.h) / s.w }); }));
  });
  add("Send to back", "Put it under the other pictures", () => ed.change((d) => (d.arrows = [...d.arrows.filter((a) => pics.includes(a)), ...d.arrows.filter((a) => !pics.includes(a))])));
  p.appendChild(row("", btns));
  p.appendChild(Object.assign(document.createElement("div"), { className: "hint", textContent: "Pictures lie under the drawing. Drag a corner to resize; Shift stretches." }));
}

/** Which compound a number stands for. */
function compoundRows(p: HTMLElement, t: TextBox) {
  const now = compoundNumbers(ed.doc), mine = now.get(t.id) ?? "";
  p.appendChild(h3(`Compound ${mine}`));
  const sel = document.createElement("select");
  sel.appendChild(new Option("A compound of its own", ""));
  const seen = new Set<string>([mine]);
  const others = numbered(ed.doc).filter((o) => o.id !== t.id && !seen.has(now.get(o.id)!) && seen.add(now.get(o.id)!));
  for (const o of others) sel.appendChild(new Option(`The same as ${now.get(o.id)}`, `same ${o.id}`));
  const roots = new Set<number>();
  for (const o of others) if (!roots.has(o.cpd.n)) { roots.add(o.cpd.n); sel.appendChild(new Option(`A variant of ${now.get(o.id)!.replace(/[a-z]+$/, "")} (a, b…)`, `var ${o.id}`)); }
  const cur = t.cpd!;
  const same = others.find((o) => o.cpd.n === cur.n && o.cpd.v === cur.v), kin = others.find((o) => o.cpd.n === cur.n);
  sel.value = same ? `same ${same.id}` : kin ? `var ${others.find((o) => o.cpd.n === cur.n)!.id}` : "";
  sel.addEventListener("change", () => ed.change((d) => {
    const x = d.texts.find((y) => y.id === t.id)!, [how, id] = sel.value.split(" "), o = d.texts.find((y) => y.id === Number(id));
    if (how === "same" && o?.cpd) { x.cpd!.n = o.cpd.n; x.cpd!.v = o.cpd.v; }
    else if (how === "var" && o) makeVariant(d, x, o);
    else { x.cpd!.n = newCompound(); delete x.cpd!.v; }
  }));
  p.appendChild(row("This is", sel));
  p.appendChild(row("First number", numField(ed.doc.firstCpd ?? 1, 1, 200, 1, (v) => ed.change((d) => (d.firstCpd = Math.round(v) === 1 ? undefined : Math.round(v))))));
  p.appendChild(Object.assign(document.createElement("div"), { className: "hint", textContent: "Numbers follow the order on the page, left to right and top to bottom. Double-click to add words around the number, such as (92%)." }));
}

const ARROW_KINDS: [Arrow["kind"], string][] = [
  ["reaction", "Forward"], ["equilibrium", "Equilibrium"], ["unequal", "Unequal equilibrium"], ["resonance", "Resonance"], ["retro", "Retrosynthesis"],
  ["noreaction", "No reaction"], ["bent", "Bent"], ["fork", "Two paths"], ["dipole", "Dipole"], ["half", "Half head"], ["line", "Line"],
];

function arrowPanel(p: HTMLElement, arrows: AnyArrow[]) {
  type Straight = Arrow;
  const straight = arrows.filter((a): a is Straight => "x1" in a && (a as Straight).kind !== "shape");
  const shapes = arrows.filter((a): a is Straight => "x1" in a && (a as Straight).kind === "shape");
  const curves = arrows.filter((a): a is import("./model/types").CurvedArrow => "head" in a && "from" in a);
  const arcs = arrows.filter((a): a is Arc => "a0" in a);
  const onlyShapes = shapes.length === arrows.length;
  const title = onlyShapes ? (shapes.length > 1 ? `Shapes (${shapes.length})` : ({ pocket: "Active-site pocket", profile: "Energy profile" } as Record<string, string>)[shapes[0].shape ?? ""] ?? SHAPE.get(shapes[0].shape ?? "")?.name ?? "Shape") : arrows.length > 1 ? `Arrows (${arrows.length})` : "Arrow";
  p.appendChild(h3(title));
  const first = arrows[0];
  const set = (fn: () => void) => ed.change(fn);
  if (arrows.length === 1 && straight.length === 1) conditionRows(p, straight[0]);
  if (arrows.length === 1 && arcs.length === 1) arcTextRows(p, arcs[0]);
  const pics = shapes.filter((a) => a.shape === "image");
  if (pics.length && pics.length === arrows.length) return picturePanel(p, pics);
  if (straight.length && straight.length === arrows.length) {
    const kind = document.createElement("select");
    for (const [k, l] of ARROW_KINDS) kind.appendChild(new Option(l, k, false, straight.every((a) => a.kind === k)));
    if (!straight.every((a) => a.kind === straight[0].kind)) kind.insertBefore(new Option("(mixed)", "", true, true), kind.firstChild);
    kind.addEventListener("change", () => kind.value && set(() => straight.forEach((a) => (a.kind = kind.value as Arrow["kind"]))));
    p.appendChild(row("Type", kind));
  }
  if (arcs.length) {
    p.appendChild(row("Step", seg<string>([["", "→", "One way"], ["even", "⇌", "Reversible"], ["unequal", "⇌ uneven", "Reversible, mostly forward"]], arcs.every((a) => a.eq === arcs[0].eq) ? arcs[0].eq ?? "" : undefined, (v) => set(() => arcs.forEach((a) => { if (v) a.eq = v as Arc["eq"]; else delete a.eq; })))));
  }
  const pockets = shapes.filter((a) => a.shape === "pocket"), profiles = shapes.filter((a) => a.shape === "profile");
  if (profiles.length === 1 && onlyShapes && shapes.length === 1) {
    const edit = Object.assign(document.createElement("button"), { textContent: "Edit states and energies…", className: "small-btn" });
    edit.addEventListener("click", () => void profileDialog(profiles[0].id));
    p.appendChild(row("", edit));
    p.appendChild(row("Lines", seg<string>([["bars", "bars"], ["smooth", "smooth"]], profiles[0].profile?.smooth ? "smooth" : "bars", (v) => set(() => { if (profiles[0].profile) profiles[0].profile.smooth = v === "smooth" || undefined; }))));
    p.appendChild(row("Text size (pt)", numField(profiles[0].ts ?? ed.doc.style.captionSize, 4, 36, 0.5, (v) => set(() => (profiles[0].ts = v)))));
  }
  if (pockets.length && pockets.length === shapes.length && onlyShapes) {
    p.appendChild(row("Fill", colourPick(shared(pockets.map((a) => a.fill), POCKET.fill), (c) => set(() => pockets.forEach((a) => (a.fill = c ?? "#FFFFFF"))), POCKET_FILLS)));
    p.appendChild(row("Line", seg<string>([["solid", "solid"], ["dash", "dashed"]], pockets[0].dash ? "dash" : "solid", (v) => set(() => pockets.forEach((a) => (a.dash = v === "dash" || undefined))))));
    const fit = Object.assign(document.createElement("button"), { textContent: "Fit again", className: "small-btn", title: "Mould the outline around the atoms that are inside it now" });
    fit.addEventListener("click", () => set(() => pockets.forEach((a) => fitPocket(a, atomsInside(ed.doc, a)))));
    p.appendChild(row("", fit));
  }
  if (shapes.length === 1 && shapes[0].shape === "sym-chelate" && onlyShapes) {
    const n = Object.assign(document.createElement("input"), { value: shapes[0].text ?? "N,N", size: 8, title: "The two donor atoms, separated by a comma" });
    n.addEventListener("change", () => set(() => (shapes[0].text = n.value.trim() || undefined)));
    p.appendChild(row("Donor atoms", n));
  }
  if (shapes.length && onlyShapes && !pockets.length && !profiles.length) {
    const group = SHAPE.get(shapes[0].shape ?? "")?.group;
    if (group && shapes.every((a) => SHAPE.get(a.shape ?? "")?.group === group)) {
      const sel = document.createElement("select");
      for (const d of SHAPES.filter((x) => x.group === group)) sel.appendChild(new Option(d.name, d.id, false, shapes.every((a) => a.shape === d.id)));
      sel.addEventListener("change", () => set(() => shapes.forEach((a) => (a.shape = sel.value))));
      p.appendChild(row("Shape", sel));
    }
    if (shapes.every((a) => (a.shape ?? "").startsWith("poly-"))) {
      const n = document.createElement("input");
      n.value = shapes[0].text ?? "n";
      n.placeholder = "n";
      n.size = 6;
      n.addEventListener("change", () => set(() => shapes.forEach((a) => (a.text = n.value.trim() || undefined))));
      p.appendChild(row("Repeat count", n));
    }
  }
  // thickness: line width multiplier (straight arrows, shapes), size for curves, width for arcs
  const thick = "x1" in first ? (first as Straight).w ?? 1 : "a0" in first ? ((first as Arc).w ?? ed.doc.style.arrowWidth * 3) / ed.doc.style.arrowWidth / 3 : (first as { s?: number }).s ?? 1;
  p.appendChild(row("Thickness", numField(thick, 0.25, 5, 0.25, (v) => set(() => {
    for (const a of [...straight, ...shapes]) a.w = v === 1 ? undefined : v;
    for (const k of curves) k.s = v === 1 ? undefined : v;
    for (const a of arcs) a.w = ed.doc.style.arrowWidth * 3 * v;
  }))));
  if (straight.length) {
    const size = straight[0].s ?? 1;
    p.appendChild(row("Head size", numField(size, 0.5, 4, 0.25, (v) => set(() => straight.forEach((a) => (a.s = v === 1 ? undefined : v))))));
    const headed = straight.filter((a) => ["reaction", "noreaction", "dipole", "half"].includes(a.kind));
    if (headed.length) {
      p.appendChild(row("Heads", seg<string>([["end", "→"], ["start", "←"], ["both", "↔"], ["none", "—"]], headed[0].heads ?? "end", (v) => set(() => headed.forEach((a) => (a.heads = v === "end" ? undefined : (v as Arrow["heads"])))))));
    }
    const styled = straight.filter((a) => !["equilibrium", "unequal", "retro", "line"].includes(a.kind));
    if (styled.length) p.appendChild(row("Head", seg<string>([["full", "filled"], ["open", "open"], ["half", "half"]], styled[0].hs ?? (styled[0].kind === "half" ? "half" : "full"), (v) => set(() => styled.forEach((a) => (a.hs = v as Arrow["hs"]))))));
    const bent = straight.filter((a) => a.kind === "bent");
    const forks = straight.filter((a) => a.kind === "fork");
    if (forks.length) p.appendChild(row("Spread", numField(forks[0].bend ?? 0.25, 0.05, 1, 0.05, (v) => set(() => forks.forEach((a) => (a.bend = v))))));
    if (bent.length) p.appendChild(row("Bend", numField(bent[0].bend ?? 0.45, -1.5, 1.5, 0.05, (v) => set(() => bent.forEach((a) => (a.bend = v))))));
  }
  if (straight.length || shapes.length) {
    const dashable = [...straight, ...shapes.filter((a) => (a.shape ?? "").startsWith("r") || a.shape === "square")];
    if (straight.length) p.appendChild(row("Line", seg<string>([["solid", "solid"], ["dash", "dashed"]], straight[0].dash ? "dash" : "solid", (v) => set(() => straight.forEach((a) => (a.dash = v === "dash" || undefined))))));
    void dashable;
  }
  if (curves.length) p.appendChild(row("Electrons", seg<string>([["full", "pair"], ["half", "one"]], curves.every((k) => k.head === "half") ? "half" : "full", (v) => set(() => curves.forEach((k) => (k.head = v as "full" | "half"))))));
  // which letter of OH the electrons come from
  const letters = curves.map((k) => ed.startLetter(k));
  if (letters.length && letters.every((x) => x)) {
    p.appendChild(row("Starts at", seg<string>([["x", new Set(letters.map((x) => x!.el)).size === 1 ? letters[0]!.el : "atom"], ["h", "H"]], letters.every((x) => x!.onH) ? "h" : letters.some((x) => x!.onH) ? undefined : "x", (v) => set(() => curves.forEach((k) => { if (k.from.kind === "atom") k.from = { ...k.from, h: v === "h" }; })))));
  }
  // a molecule joining or leaving the step (H2O in, EtOH out)
  const sided = [...straight.filter((a) => ["reaction", "half"].includes(a.kind)), ...arcs];
  if (sided.length) {
    p.appendChild(row("Side arrow", seg<string>([["", "none"], ["in", "in"], ["out", "out"], ["both", "in+out"]], sided[0].side ?? "", (v) => set(() => sided.forEach((a) => (a.side = (v || undefined) as Arrow["side"]))))));
    const flippable = sided.filter((a) => a.side);
    // which face the branches are on; in + out always take opposite ones
    const only = flippable[0]?.side === "out" ? "out" : "in";
    if (flippable.length) p.appendChild(row("", seg<number>("r" in flippable[0] ? [[0, `${only} outside`], [1, `${only} inside`]] : [[0, "in above"], [1, "in below"]], flippable[0].sideFlip ? 1 : 0, (v) => set(() => flippable.forEach((a) => (a.sideFlip = !!v || undefined))))));
  }
  if (arcs.some((a) => !a.eq)) p.appendChild(row("Arrowhead", seg<string>([["yes", "yes"], ["no", "no"]], arcs[0].head === false ? "no" : "yes", (v) => set(() => arcs.forEach((a) => (a.head = v === "yes" ? undefined : false))))));
  if (straight.length + curves.length + arcs.length && !straight.every((a) => a.kind === "fork") || curves.length || arcs.length) {
    const rev = document.createElement("button");
    rev.textContent = "Reverse direction";
    rev.className = "small-btn";
    rev.addEventListener("click", () => set(() => {
      for (const a of straight) { [a.x1, a.y1, a.x2, a.y2] = [a.x2, a.y2, a.x1, a.y1]; if (a.kind === "bent") a.bend = -(a.bend ?? 0.45); }
      for (const k of curves) { [k.from, k.to] = [k.to, k.from]; k.cx = -k.cx; k.cy = -k.cy; }
      arcs.forEach(reverseArc);
    }));
    p.appendChild(row("", rev));
  }
  p.appendChild(row("Colour", colourPick(shared(arrows.map((a) => a.color ?? ("a0" in a ? "#808080" : "shape" in a && a.shape === "pocket" ? POCKET.line : undefined)), "#000000"), (c) => set(() => arrows.forEach((a) => (a.color = "a0" in a ? c ?? "#000000" : c))))));
}

function colourSelection(c: string | undefined) {
  ed.change(() => {
    const ids = ed.selectedAtomIds();
    for (const a of ed.doc.atoms) if (ids.has(a.id)) a.color = c;
    for (const b of ed.doc.bonds) if (ed.sel.bonds.has(b.id)) b.color = c;
    for (const t of ed.doc.texts) if (ed.sel.texts.has(t.id)) t.color = c;
    for (const a of ed.doc.arrows) if (ed.sel.arrows.has(a.id)) a.color = c;
    for (const k of ed.doc.curves) if (ed.sel.curves.has(k.id)) k.color = c;
    for (const a of ed.doc.arcs) if (ed.sel.arcs.has(a.id)) a.color = c ?? "#000000";
  });
}

// ---------------------------------------------------------------- ring shading and highlights

const RING_COLOURS = ["#B0B0B0", "#7FB2E5", "#F2A65A", "#8FD18B", "#F08080", "#C3A3E0", "#F5D547"];
let fillGradient = false;

const ringKey = (r: number[]) => [...r].sort((a, b) => a - b).join(",");
const findFill = (r: number[]) => (ed.doc.fills ?? []).find((f) => ringKey(f.atoms) === ringKey(r));

/** Smallest rings whose atoms are all selected. */
function ringsInSelection(): number[][] {
  const ids = ed.selectedAtomIds();
  const out = new Map<string, number[]>();
  for (const b of ed.doc.bonds) {
    if (!ids.has(b.a) || !ids.has(b.b)) continue;
    const r = ed.idx.smallestRing(b);
    if (r && r.every((id) => ids.has(id))) out.set(ringKey(r), r);
  }
  return [...out.values()];
}

const ringGlyph = (inner: string) => `<svg viewBox="0 0 24 24" class="ring-glyph"><path d="M12 2.5l8.2 4.75v9.5L12 21.5l-8.2-4.75v-9.5z"/>${inner}</svg>`;
const RING_GLYPHS = {
  none: ringGlyph(`<path d="M12 5.6l5.5 3.2M17.500 15.200L12 18.400M6.500 15.200V8.800"/>`),
  hex: ringGlyph(`<path d="M12 6.300l4.900 2.850v5.700L12 17.700l-4.900-2.850v-5.700z" stroke-dasharray="2.300 1.700"/>`),
  circle: ringGlyph(`<circle cx="12" cy="12" r="4.900"/>`),
  dashed: ringGlyph(`<circle cx="12" cy="12" r="4.900" stroke-dasharray="2.100 1.700"/>`),
};
type RingMarkKind = "none" | "hex" | "circle" | "dashed" | "arc";
const findMark = (r: number[]) => (ed.doc.rings ?? []).find((m) => ringKey(m.atoms) === ringKey(r));
/** The N–C–N stretch of a ring with two nitrogens one atom apart (imidazole, pyrimidine…), in ring order. */
function ncnSpan(r: number[]): number[] | null {
  const n = r.length, isN = (id: number) => ed.idx.atom.get(id)?.el === "N";
  for (let i = 0; i < n; i++) if (isN(r[i]) && isN(r[(i + 2) % n]) && !isN(r[(i + 1) % n])) return [r[i], r[(i + 1) % n], r[(i + 2) % n]];
  return null;
}
/** Draw delocalisation in the selected rings: a dashed line along every bond, circle, dashed circle, or a dashed arc over N–C–N (e.g. HIP). */
async function markRings(rings: number[][], kind: RingMarkKind, sign?: string) {
  if (!rings.length) return toast("Select a whole ring first");
  const { localiseRings } = await chem();
  ed.change((d) => {
    const idx = new Index(d);
    const keys = new Set(rings.map(ringKey));
    // an N–H (pyrrole, indole, imidazole) keeps its H when its bonds become hybrid
    if (kind !== "none") for (const id of new Set(rings.flat())) {
      const a = idx.atom.get(id)!, h = a.hCount === undefined && !a.label && ["N", "P"].includes(a.el) ? atomInfo(idx, a).h : 0;
      if (h && !(idx.adj.get(id) ?? []).some((b) => b.order === 1.5)) a.hCount = h;
    }
    // undo the charge an earlier mark put on a ring atom
    for (const m of d.rings ?? []) if (keys.has(ringKey(m.atoms)) && m.chargeAtom != null) {
      const a = idx.atom.get(m.chargeAtom);
      if (a) { delete a.hideCharge; if (!m.ownCharge && (m.sign === "+" || m.sign === "−")) delete a.charge; }
    }
    d.rings = (d.rings ?? []).filter((m) => !keys.has(ringKey(m.atoms)));
    const setOrder = (path: number[], closed: boolean) => {
      const pairs = path.map((a, i) => [a, path[(i + 1) % path.length]] as const).slice(0, closed ? path.length : path.length - 1);
      for (const [a, b] of pairs) {
        const bd = idx.bondBetween(a, b);
        if (bd && bd.style === "plain" && (bd.order === 1 || bd.order === 2)) bd.order = 1.5;
      }
    };
    for (const r of rings) {
      if (kind === "none") continue;
      if (kind === "hex") {
        // hybrid bonds without a mark show their own dashed line; it goes inside the ring
        setOrder(r, true);
        r.forEach((a, i) => { const bd = idx.bondBetween(a, r[(i + 1) % r.length]); if (bd) delete bd.dbl; });
        continue;
      }
      const span = kind === "arc" ? ncnSpan(r) ?? undefined : undefined;
      if (span) setOrder(span, false); else setOrder(r, true);
      // a + or − in the ring is a real charge on one ring atom, drawn only as the sign in the ring
      let chargeAtom: number | undefined, ownCharge: true | undefined;
      const q = sign === "+" ? 1 : sign === "−" ? -1 : 0;
      if (q) {
        const where = span ?? r;
        const has = where.map((id) => idx.atom.get(id)!).find((a) => a.charge === q);
        const pick = has ?? where.map((id) => idx.atom.get(id)!).find((a) => (q > 0 ? a.el === "N" : a.el === "C")) ?? idx.atom.get(where[0])!;
        if (!has) pick.charge = q; else ownCharge = true;
        pick.hideCharge = true;
        chargeAtom = pick.id;
        // protonated imidazole (HIP): both nitrogens carry an H
        if (span && q > 0) for (const id of span) {
          const a = idx.atom.get(id)!;
          if (a.el === "N" && (idx.adj.get(id) ?? []).length === 2 && !a.hCount) a.hCount = 1;
        }
      }
      d.rings.push({ id: newId(d), atoms: r, dashed: kind !== "circle" || undefined, span, sign: sign || undefined, chargeAtom, ownCharge });
    }
    // give the rings their alternating bonds back
    if (kind === "none") localiseRings(d, rings);
  });
}

/** Line up the selected molecules (and captions) by their left edges, centres or right edges. */
function alignSelection(how: "left" | "centre" | "right" | "top" | "middle" | "bottom") {
  const ids = ed.selectedAtomIds();
  const groups: { atoms: number[]; texts: number[] }[] = [];
  const seen = new Set<number>();
  for (const id of ids) {
    if (seen.has(id)) continue;
    const frag = [...ed.idx.fragmentOf(id)].filter((x) => ids.has(x));
    frag.forEach((x) => seen.add(x));
    groups.push({ atoms: frag, texts: [] });
  }
  for (const t of ed.doc.texts) if (ed.sel.texts.has(t.id)) groups.push({ atoms: [], texts: [t.id] });
  if (groups.length < 2) return toast("Select two or more molecules to align");
  const box = (g: { atoms: number[]; texts: number[] }) => {
    const pts = [...g.atoms.map((id) => ed.idx.atom.get(id)!), ...g.texts.map((id) => ed.doc.texts.find((t) => t.id === id)!)];
    return { x0: Math.min(...pts.map((p) => p.x)), x1: Math.max(...pts.map((p) => p.x)), y0: Math.min(...pts.map((p) => p.y)), y1: Math.max(...pts.map((p) => p.y)) };
  };
  const boxes = groups.map(box);
  const all = { x0: Math.min(...boxes.map((b) => b.x0)), x1: Math.max(...boxes.map((b) => b.x1)), y0: Math.min(...boxes.map((b) => b.y0)), y1: Math.max(...boxes.map((b) => b.y1)) };
  ed.change((d) => {
    const idx = new Index(d);
    groups.forEach((g, i) => {
      const b = boxes[i];
      const dx = how === "left" ? all.x0 - b.x0 : how === "right" ? all.x1 - b.x1 : how === "centre" ? (all.x0 + all.x1) / 2 - (b.x0 + b.x1) / 2 : 0;
      const dy = how === "top" ? all.y0 - b.y0 : how === "bottom" ? all.y1 - b.y1 : how === "middle" ? (all.y0 + all.y1) / 2 - (b.y0 + b.y1) / 2 : 0;
      for (const id of g.atoms) { const a = idx.atom.get(id)!; a.x += dx; a.y += dy; }
      for (const id of g.texts) { const t = d.texts.find((x) => x.id === id)!; t.x += dx; t.y += dy; }
    });
  });
}

function shadeRings(rings: number[][], color: string | undefined, gradient: boolean) {
  if (!rings.length) return toast("Select a whole ring to shade it");
  ed.change((d) => {
    const keys = new Set(rings.map(ringKey));
    d.fills = (d.fills ?? []).filter((f) => !keys.has(ringKey(f.atoms)));
    if (color) for (const r of rings) d.fills.push({ id: newId(d), atoms: r, color, gradient: gradient || undefined });
  });
}

/** Highlight atoms and bonds; no colour removes any highlight from them. */
function highlight(atoms: number[], bonds: number[], color: string | undefined) {
  if (!atoms.length && !bonds.length) return;
  ed.change((d) => {
    const A = new Set(atoms), B = new Set(bonds);
    d.highlights = (d.highlights ?? [])
      .map((h) => ({ ...h, atoms: h.atoms.filter((id) => !A.has(id)), bonds: h.bonds.filter((id) => !B.has(id)) }))
      .filter((h) => h.atoms.length || h.bonds.length);
    if (color) {
      const same = d.highlights.find((h) => h.color === color);
      if (same) { same.atoms = [...new Set([...same.atoms, ...atoms])]; same.bonds = [...new Set([...same.bonds, ...bonds])]; }
      else d.highlights.push({ id: newId(d), atoms, bonds, color });
    }
  });
}

function highlightSelection(color: string | undefined) {
  const ids = ed.selectedAtomIds();
  const bonds = ed.doc.bonds.filter((b) => ed.sel.bonds.has(b.id) || (ids.has(b.a) && ids.has(b.b))).map((b) => b.id);
  highlight([...ids], bonds, color);
}

let patternOpts = { smarts: PATTERNS[0].smarts, color: HALO_COLOURS[0] };

/** Find a group (ester, amide, …) or any SMARTS pattern and highlight every place it occurs. */
async function highlightPattern() {
  const scope = ed.hasSelection ? ed.selectedAtomIds() : undefined;
  let color = patternOpts.color;
  const res = await dialog(
    `<h2>Highlight a group</h2>
     <div class="grid">
       <label>Group<select name="preset"><option value="">Custom SMARTS…</option>${PATTERNS.map((p) => `<option value="${esc(p.smarts)}"${p.smarts === patternOpts.smarts ? " selected" : ""}>${esc(p.name)}</option>`).join("")}</select></label>
       <label>SMARTS<input name="smarts" value="${esc(patternOpts.smarts)}" spellcheck="false"></label>
       <label>Colour<span class="pc"></span></label>
     </div>
     <p class="hint">${scope ? "Searches the selected atoms." : "Searches the whole drawing."} Groups inside labels such as CO2Me count.</p>
     <div class="actions"><button value="clear">Remove all highlights</button><button value="">Cancel</button><button value="ok" class="primary">Highlight</button></div>`,
    (d) => {
      const preset = d.querySelector<HTMLSelectElement>("[name=preset]")!, input = d.querySelector<HTMLInputElement>("[name=smarts]")!;
      preset.addEventListener("change", () => { if (preset.value) input.value = preset.value; });
      const sw = swatches((c) => { if (c) color = c; d.querySelectorAll<HTMLElement>(".pc .swatch").forEach((b) => b.classList.toggle("on", b.title === color)); }, false, HALO_COLOURS);
      sw.querySelectorAll<HTMLElement>(".swatch").forEach((b) => b.classList.toggle("on", b.title === color));
      d.querySelector(".pc")!.appendChild(sw);
      d.addEventListener("close", () => (patternOpts = { smarts: input.value.trim(), color }));
    },
  );
  if (res === "clear") return ed.change((d) => (d.highlights = []));
  if (res !== "ok" || !patternOpts.smarts) return;
  try {
    const c = await chem();
    const hits = await c.matchPattern(ed.doc, patternOpts.smarts, scope);
    if (!hits.length) return toast("No matches");
    highlight(hits.flatMap((h) => h.atoms), hits.flatMap((h) => h.bonds), color);
    toast(`${hits.length} match${hits.length > 1 ? "es" : ""} highlighted`);
  } catch (err) {
    toast((err as Error).message, 5000);
  }
}

const MASS: Record<string, number> = { H: 1.008, B: 10.81, C: 12.011, N: 14.007, O: 15.999, F: 18.998, Na: 22.99, Mg: 24.305, Si: 28.085, P: 30.974, S: 32.06, Cl: 35.45, K: 39.098, Ca: 40.078, Fe: 55.845, Zn: 65.38, Se: 78.971, Br: 79.904, I: 126.904 };

/** "C, 86.76; H, 13.24" from a Hill formula, or "" if an element's mass is unknown. */
function elementalAnalysis(formula: string): string {
  const counts = [...formula.replace(/[+−-]\d*$|\d*[+−-]$/, "").matchAll(/([A-Z][a-z]?)(\d*)/g)].map((m) => [m[1], m[2] ? parseInt(m[2], 10) : 1] as const);
  if (!counts.length || counts.some(([e]) => !MASS[e])) return "";
  const total = counts.reduce((s, [e, n]) => s + MASS[e] * n, 0);
  return counts.filter(([e]) => ["C", "H", "N", "S"].includes(e)).map(([e, n]) => `${e}, ${((MASS[e] * n * 100) / total).toFixed(2)}`).join("; ");
}

const formulaHTML = (f: string) => {
  const ch = /(\d*[+−-])$/.exec(f);
  const body = ch ? f.slice(0, -ch[1].length) : f;
  return esc(body).replace(/(\d+)/g, "<sub>$1</sub>") + (ch ? `<sup>${ch[1]}</sup>` : "");
};

/** Click a value to copy it. */
function copyable(el: HTMLElement) {
  el.querySelectorAll<HTMLElement>("[data-copy]").forEach((v) => {
    v.title = "Click to copy";
    v.classList.add("copy");
    v.addEventListener("click", () => { void navigator.clipboard?.writeText(v.dataset.copy!); toast("Copied"); });
  });
}

/** Identity (name, formula, mass, SMILES, InChI…) and the 2D/3D switch for the selected molecule. */
let lastInfo: { key: string; box: HTMLElement } | null = null;

function moleculeInfo(p: HTMLElement, atomIds: Set<number>) {
  const key = [...atomIds].sort((x, y) => x - y).join();
  // the same molecule as before keeps what it shows until the new answer is there
  const box = lastInfo?.key === key ? lastInfo.box : document.createElement("div");
  p.appendChild(h3("Chemistry"));
  p.appendChild(box);
  if (lastInfo?.box !== box) { box.className = "hint"; box.textContent = "…"; }
  lastInfo = { key, box };
  const token = ++infoToken;
  const frags = ed.idx.fragments().filter((f) => f.some((id) => atomIds.has(id)));
  const ids = new Set(frags.flat());
  if (frags.length === 1 && [...ids].some((id) => ed.idx.atom.get(id)?.el !== "*")) box.before(dimensionSwitch(frags[0]));
  if ([...ids].every((id) => ed.idx.atom.get(id)?.el === "*")) {
    box.textContent = "Text label only.";
    return;
  }
  // only part of a molecule selected (an atom, a bond, a group): describe that part, not the whole molecule
  if (frags.some((f) => f.some((id) => !atomIds.has(id)))) return partInfo(box, atomIds, frags, token);
  chem()
    .then(({ identify }) => identify(ed.doc, ids))
    .then((info) => {
      if (token !== infoToken) return;
      box.className = "identity";
      const ea = elementalAnalysis(info.formula);
      const line = (label: string, text: string, html = esc(text)) => `<div class="row"><label>${label}</label><span class="one" data-copy="${esc(text)}">${html}</span></div>`;
      const known = frags.length === 1 ? nameCache.get(info.inchikey) : undefined;
      box.innerHTML = `<div class="cname">${known ?? "…"}</div>
        <div class="sum"><span data-copy="${esc(info.formula)}">${formulaHTML(info.formula)}</span><span data-copy="${info.mw.toFixed(3)}">${info.mw.toFixed(3)} g/mol</span></div>
        <div class="row stereo" hidden><label>Stereo</label><span></span></div>
        ${line("SMILES", info.smiles)}
        ${info.inchi ? line("InChI", info.inchi) : ""}
        ${info.inchikey ? line("InChIKey", info.inchikey) : ""}
        ${ea ? line("Analysis", `Anal. Calcd for ${info.formula}: ${ea}.`, ea) : ""}`;
      copyable(box);
      showName(box.querySelector<HTMLElement>(".cname")!, info.inchikey, frags.length, token);
      void showStereo(box.querySelector<HTMLElement>(".stereo")!, ids, token);
    })
    .catch(() => {
      if (token === infoToken) box.textContent = "RDKit could not interpret this structure (see Check drawing).";
    });
  if (frags.length === 1) structureCard(p, frags[0]);
}

/** Identity of a selected part of a molecule: what group it is (phenyl, carbonyl…), and the molecule it would be on its own. */
function partInfo(box: HTMLElement, atomIds: Set<number>, frags: number[][], token: number) {
  const own = new Set([...atomIds].filter((id) => { const a = ed.idx.atom.get(id); return a && a.el !== "*"; }));
  if (!own.size) { box.textContent = "Text label only."; return; }
  void frags;
  Promise.all([chem(), import("./chem/groups")])
    .then(async ([{ formulaOf, identify }, { groupName, cutSmiles }]) => {
      const formula = formulaOf(ed.doc, own);
      const counts = [...formula.replace(/[+−-]\d*$|\d*[+−-]$/, "").matchAll(/([A-Z][a-z]?)(\d*)/g)].map((m) => [m[1], m[2] ? parseInt(m[2], 10) : 1] as const);
      const mass = counts.every(([e]) => MASS[e]) ? counts.reduce((t, [e, n]) => t + MASS[e] * n, 0) : NaN;
      const nb = ed.doc.bonds.filter((b) => own.has(b.a) && own.has(b.b)).length;
      const [group, cut, alone] = await Promise.all([groupName(ed.doc, own).catch(() => null), cutSmiles(ed.doc, own).catch(() => null), identify(ed.doc, own).catch(() => null)]);
      if (token !== infoToken) return;
      box.className = "identity";
      const what = own.size === 1 ? "1 atom" : `${own.size} atoms, ${nb} bond${nb === 1 ? "" : "s"}`;
      const groupHTML = group ? `${esc(group[0].toUpperCase() + group.slice(1))} <span class="muted">group</span>` : `<span class="muted">not a common group</span>`;
      box.innerHTML = `<div class="row"><label>Name</label><span>${groupHTML}</span></div>
        <div class="row"><label>On its own</label><span class="cname">…</span></div>
        <div class="row"><label>Selected</label><span>${what}</span></div>
        <div class="row"><label>Formula</label><span data-copy="${esc(formula)}">${formulaHTML(formula)}</span></div>
        ${isFinite(mass) ? `<div class="row"><label>Mass</label><span data-copy="${mass.toFixed(3)}">${mass.toFixed(3)} g/mol</span></div>` : ""}
        ${cut?.smiles ? `<div class="row"><label>SMILES</label><span class="mono" data-copy="${esc(cut.smiles)}">${esc(cut.smiles)}</span></div>` : ""}
        <div class="hint">“On its own” is the selection with H on its open bonds; * in the SMILES marks where it attaches.</div>`;
      copyable(box);
      const el = box.querySelector<HTMLElement>(".cname")!;
      if (alone) showName(el, alone.inchikey, 1, token);
      else el.innerHTML = `<span class="muted">—</span>`;
    })
    .catch(() => { if (token === infoToken) box.textContent = "RDKit could not interpret this structure (see Check drawing)."; });
}

/** 2D / 3D switch for one molecule. */
function dimensionSwitch(frag: number[]): HTMLElement {
  const model = (ed.doc.models ?? []).find((m) => frag.some((id) => m.atoms.includes(id)));
  const s = seg<string>([["2d", "2D"], ["3d", "3D", "Turn the drawing into a ball-and-stick model in its place; drag it to tilt"]], model ? "3d" : "2d", (v) => void (v === "3d" ? to3D(frag) : model && to2D(model.id)));
  s.classList.add("dim");
  return s;
}

/** The look of a molecule shown in 3D. */
function structureCard(p: HTMLElement, frag: number[]) {
  const model = (ed.doc.models ?? []).find((m) => frag.some((id) => m.atoms.includes(id)));
  if (!model) return;
  p.appendChild(h3("3D look"));
  const set = (fn: (m: Model3D) => void) => ed.change((d) => { const m = d.models?.find((x) => x.id === model.id); if (m) fn(m); });
  p.appendChild(row("Style", seg<string>([["ball", "Ball"], ["stick", "Stick"], ["wire", "Wire"], ["space", "Space"]], model.style ?? "ball", (v) => set((m) => (m.style = v as Model3D["style"])))));
  p.appendChild(row("Hydrogens", seg<string>([["all", "All"], ["polar", "Polar"], ["none", "None"]], model.hydrogens ?? "all", (v) => set((m) => (m.hydrogens = v as Model3D["hydrogens"])))));
  p.appendChild(row("Depth fade", numField(Math.round((model.fade ?? 0.35) * 100), 0, 100, 5, (v) => set((m) => (m.fade = v / 100)))));
  const btns = document.createElement("div");
  btns.className = "btnrow";
  const reset = Object.assign(document.createElement("button"), { textContent: "Face the 2D drawing", className: "small-btn" });
  reset.addEventListener("click", () => void to3D(frag, true));
  const viewer = Object.assign(document.createElement("button"), { textContent: "Open 3D viewer", className: "small-btn" });
  viewer.addEventListener("click", () => void show3DSelection());
  btns.append(reset, viewer);
  p.appendChild(row("", btns));
}

/** Turn a drawn molecule into a 3D model in place, with a 2D→3D animation. */
async function to3D(frag: number[], reorient = false) {
  const keep = frag.filter((id) => { const a = ed.idx.atom.get(id)!; return !a.stub && (a.el !== "*" || ABBREVIATIONS[a.label ?? ""]); });
  if (keep.length < 2) return toast("Nothing to build in 3D here");
  toast("Building the 3D structure…", 1500);
  try {
    const c = await chem();
    const set = new Set(keep);
    const ex = await c.expandForExport(ed.doc, set);
    const exAtoms = ex.doc.atoms.filter((a) => ex.atomIds.has(a.id));
    const { toMolblock } = await import("./chem/molfile");
    const block = toMolblock(ex.doc, { atomIds: ex.atomIds, title: "" });
    const { conformer } = await import("./chem/three");
    const conf = await conformer(block);
    const { buildModel } = await import("./render/model3d");
    const old = (ed.doc.models ?? []).find((m) => keep.some((id) => m.atoms.includes(id)));
    let id = old?.id ?? 0;
    ed.change((d) => {
      d.models ??= [];
      const prev = d.models.find((m) => m.id === id);
      id = prev?.id ?? newId(d);
      if (!prev || reorient) ed.morph.set(id, prev ? 0.6 : 0);
      const m = buildModel(d, id, keep, conf.molfile, exAtoms.map((a) => (set.has(a.id) ? a.id : null)));
      if (prev) Object.assign(prev, { pts: m.pts, bonds: m.bonds, rot: m.rot, atoms: m.atoms });
      else d.models.push(m);
    });
    if (!old || reorient) await ed.animateModel(id, old ? 0.6 : 0, 1, old ? 400 : 850);
  } catch (err) {
    toast("3D failed: " + (err as Error).message, 6000);
  }
}

async function to2D(id: number) {
  await ed.animateModel(id, 1, 0, 600);
  ed.change((d) => (d.models = (d.models ?? []).filter((m) => m.id !== id)));
}

const nameCache = new Map<string, string>();

/** Name of the selected compound: offline dictionary, then (if allowed, or on click) PubChem. */
async function showName(el: HTMLElement, inchikey: string, nFrags: number, token: number) {
  const names = await import("./names/resolve");
  const put = (html: string) => { if (token === infoToken) el.innerHTML = html; };
  if (nFrags > 1) return put(`<span class="muted">${nFrags} molecules: select one to name it</span>`);
  if (!inchikey) return put(`<span class="muted">—</span>`);
  if (nameCache.has(inchikey)) return put(nameCache.get(inchikey)!);
  const off = await names.nameOffline(inchikey);
  if (off?.match === "dictionary") {
    const html = `${esc(off.name)}${off.cas ? ` <span class="muted">CAS ${esc(off.cas)}</span>` : ""}`;
    nameCache.set(inchikey, html);
    return put(html);
  }
  const lookup = async () => {
    put(`<span class="muted">looking up…</span>`);
    try {
      const on = await names.nameOnline(inchikey);
      const html = on ? `${esc(on.name)}${on.iupac && on.iupac !== on.name ? `<div class="muted small">${esc(on.iupac)}</div>` : ""}` : `<span class="muted">not in PubChem</span>`;
      nameCache.set(inchikey, html);
      put(html);
    } catch (err) {
      put(`<span class="muted">lookup failed (${esc((err as Error).message)})</span>`);
    }
  };
  if (names.onlineEnabled()) return lookup();
  const near = off ? `<span class="muted">like ${esc(off.name)} (stereo or charge differs) · </span>` : `<span class="muted">not in the dictionary · </span>`;
  put(`${near}<a href="#" class="lookup">look up online</a>`);
  el.querySelector(".lookup")?.addEventListener("click", (e) => { e.preventDefault(); lookup(); });
}

const BOND_STYLES: [Bond["style"], string][] = [
  ["plain", "Plain"], ["wedge", "Wedge"], ["hash", "Hashed wedge"], ["wavy", "Wavy"], ["bold", "Bold"],
  ["dative", "Dative →"], ["hbond", "H-bond (dotted)"], ["dashed", "Partial (dashed)"],
];

// ---------------------------------------------------------------- context menus

function contextMenu(hit: Hit, e: MouseEvent) {
  const items: MenuItem[] = [];
  const slot = hit || slotWork ? null : ed.slotAt(ed.toDoc(e), true);
  if (slot) {
    const empty = (a: Arc) => ed.emptySlot(ed.doc, slotBox(a)!);
    items.push(
      { heading: "Space in the cycle" },
      { label: "Draw in this space", action: () => enterSlot(slot.arc) },
      { label: "Remove this space", action: () => ed.change((d) => { delete d.arcs.find((a) => a.id === slot.arc)!.slot; }) },
      { label: "Remove all empty spaces", action: () => ed.change((d) => { for (const a of d.arcs) if (a.slot && empty(a)) delete a.slot; }) },
      { sep: true },
    );
  }
  if (hit?.kind === "bond") {
    const b = ed.idx.bond.get(hit.id)!;
    const set = (patch: Partial<Bond>) => () => ed.setBond(b.id, patch);
    items.push(
      { heading: "Bond order" },
      { label: "Single", key: "1", checked: b.order === 1 && b.style === "plain", action: set({ order: 1, style: "plain" }) },
      { label: "Double", key: "2", checked: b.order === 2 && b.style === "plain", action: set({ order: 2, style: "plain" }) },
      { label: "Triple", key: "3", checked: b.order === 3, action: set({ order: 3, style: "plain" }) },
      { label: "Aromatic / delocalised", key: "4", checked: b.order === 1.5, action: set({ order: 1.5, style: "plain" }) },
      { sep: true },
      {
        label: "Bond style", sub: BOND_STYLES.map(([v, l]) => ({ label: l, checked: b.style === v, action: set({ style: v, ...(v !== "plain" && v !== "bold" ? { order: 1 as const } : {}) }) })),
      },
      { label: "Double bond position", sub: (["auto", "left", "center", "right"] as const).map((v) => ({ label: v === "center" ? "centre" : v, checked: (b.dbl ?? "auto") === v, action: set({ dbl: v, ...(b.order === 1 ? { order: 2 as const } : {}) }) })) },
      { label: "Flip direction", key: "F", action: set({ a: b.b, b: b.a }) },
      { label: "Colour", sub: [{ el: swatches((c) => ed.setBond(b.id, { color: c })) }] },
      ...(ed.idx.smallestRing(b)
        ? [{ label: "Shade this ring", sub: [{ el: swatches((c) => shadeRings([ed.idx.smallestRing(b)!], c, fillGradient), true, RING_COLOURS) }, { label: "Gradient shading", checked: fillGradient, action: () => { fillGradient = !fillGradient; const r = ed.idx.smallestRing(b)!; const f = findFill(r); if (f) shadeRings([r], f.color, fillGradient); } }] }]
        : []),
      { label: "Highlight", sub: [{ el: swatches((c) => highlight([b.a, b.b], [b.id], c), true, HALO_COLOURS) }] },
      { sep: true },
      { label: "Select molecule", action: () => ed.selectFragment(b.a) },
      { label: "Delete bond", key: "⌫", action: () => ed.change((d) => (d.bonds = d.bonds.filter((x) => x.id !== b.id))) },
    );
  } else if (hit?.kind === "atom") {
    const a = ed.idx.atom.get(hit.id)!;
    const els = ["C", "N", "O", "S", "P", "H", "F", "Cl", "Br", "I", "B", "Si", "Se"];
    items.push(
      { label: "Type label…", key: "↩", action: () => editLabel(a) },
      { label: "Element", sub: [...els.map((el) => ({ label: `${el}${ELEMENT_NAMES[el] ? "  " + ELEMENT_NAMES[el] : ""}`, checked: a.el === el && !a.label, action: () => ed.setElement(a.id, el) })), { sep: true }, { label: "Periodic table…", action: async () => { const el = await pickElement(); if (el) ed.setElement(a.id, el); } }] },
      { label: "Charge", sub: [[2, "2+"], [1, "+"], [0, "neutral"], [-1, "−"], [-2, "2−"]].map(([v, l]) => ({ label: l as string, checked: (a.charge ?? 0) === v, action: () => ed.setAtom(a.id, { charge: (v as number) || undefined }) })) },
      { label: "Hydrogens", sub: [[-1, "automatic"], [0, "0"], [1, "1"], [2, "2"], [3, "3"]].map(([v, l]) => ({ label: l as string, checked: (a.hCount ?? -1) === v, action: () => ed.setAtom(a.id, { hCount: (v as number) < 0 ? undefined : (v as number) }) })) },
      { label: "Lone pairs", sub: [0, 1, 2, 3].map((v) => ({ label: String(v), checked: (a.lonePairs ?? 0) === v, action: () => ed.setAtom(a.id, { lonePairs: v || undefined }) })) },
      { label: "Radical", checked: !!a.radical, action: () => ed.setAtom(a.id, { radical: a.radical ? undefined : 1 }) },
      { label: "Colour", sub: [{ el: swatches((c) => ed.setAtom(a.id, { color: c })) }] },
      { label: "Highlight", sub: [{ el: swatches((c) => highlight([a.id], [], c), true, HALO_COLOURS) }] },
      { label: "Don't check valence", checked: !!a.noCheck, action: () => ed.setAtom(a.id, { noCheck: a.noCheck ? undefined : true }) },
      { sep: true },
      { label: "Select molecule", action: () => ed.selectFragment(a.id) },
      { label: "Delete atom", key: "⌫", action: () => ed.change((d) => { d.atoms = d.atoms.filter((x) => x.id !== a.id); d.bonds = d.bonds.filter((x) => x.a !== a.id && x.b !== a.id); }) },
    );
  } else if (hit?.kind === "text") {
    const t = ed.doc.texts.find((x) => x.id === hit.id)!;
    items.push(
      { label: "Edit text…", action: () => editText(t, false) },
      { label: "Background", sub: [
        { label: "None", checked: !t.box, action: () => ed.change(() => { t.box = undefined; }) },
        { label: "Grey pill", checked: t.box === "pill", action: () => ed.change(() => { t.box = "pill"; t.fill ??= "#D9D9D9"; }) },
        { label: "Box", checked: t.box === "rect", action: () => ed.change(() => { t.box = "rect"; t.fill ??= "#D9D9D9"; }) },
        { label: "Fill colour", sub: [{ el: swatches((c) => ed.change(() => (t.fill = c ?? "#D9D9D9")), false) }] },
      ] },
      { label: "Bold", checked: !!t.bold, action: () => ed.change(() => (t.bold = !t.bold || undefined)) },
      { label: "Italic", checked: !!t.italic, action: () => ed.change(() => (t.italic = !t.italic || undefined)) },
      { label: "Underline", checked: !!t.underline, action: () => ed.change(() => (t.underline = !t.underline || undefined)) },
      { label: "Colour", sub: [{ el: swatches((c) => ed.change(() => (t.color = c))) }] },
      { label: "Delete", action: () => ed.change((d) => (d.texts = d.texts.filter((x) => x.id !== t.id))) },
    );
  } else if (hit?.kind === "curve") {
    const k = ed.doc.curves.find((x) => x.id === hit.id)!;
    items.push(
      { label: "Electron pair (full head)", key: "2", checked: k.head === "full", action: () => ed.change(() => (k.head = "full")) },
      { label: "One electron (fishhook)", key: "1", checked: k.head === "half", action: () => ed.change(() => (k.head = "half")) },
      { label: "Bend the other way", key: "F", action: () => ed.change(() => { k.cx = -k.cx; k.cy = -k.cy; }) },
      { label: "Reverse direction", key: "R", action: () => ed.change(() => { [k.from, k.to] = [k.to, k.from]; k.cx = -k.cx; k.cy = -k.cy; }) },
      { label: "Colour", sub: [{ el: swatches((c) => ed.change(() => (k.color = c))) }] },
      { sep: true },
      { label: "Delete", key: "⌫", action: () => ed.change((d) => (d.curves = d.curves.filter((x) => x.id !== k.id))) },
    );
  } else if (hit?.kind === "arc") {
    const a = ed.doc.arcs.find((x) => x.id === hit.id)!;
    items.push(
      { label: "Text…", action: () => editArcText(a.id) },
      { label: "Reversible", checked: !!a.eq, action: () => ed.change(() => { if (a.eq) delete a.eq; else a.eq = "even"; }) },
      { label: "Arrowhead", checked: a.head !== false, action: () => ed.change(() => (a.head = a.head === false ? true : false)) },
      { label: "Thinner", action: () => ed.change(() => (a.w = Math.max(0.5, (a.w ?? ed.doc.style.arrowWidth * 5) / 1.25))) },
      { label: "Thicker", action: () => ed.change(() => (a.w = (a.w ?? ed.doc.style.arrowWidth * 5) * 1.25)) },
      { label: "Longer", action: () => ed.change(() => { a.a0 -= 0.05; a.a1 += 0.05; }) },
      { label: "Shorter", action: () => ed.change(() => { a.a0 += 0.05; a.a1 -= 0.05; }) },
      { label: "Colour", sub: [{ el: swatches((c) => ed.change(() => (a.color = c ?? "#000000"))) }] },
      { sep: true },
      { label: "Delete", key: "⌫", action: () => ed.change((d) => (d.arcs = d.arcs.filter((x) => x.id !== a.id))) },
    );
  } else if (hit?.kind === "arrow") {
    const ar = ed.doc.arrows.find((x) => x.id === hit.id)!;
    if (ar.shape === "image") items.push(
      { label: "Read the structure in it…", action: () => void pictureToStructure(pictureData(ar.pic), ar) },
      { label: "Lock", action: () => ed.change(() => (ar.lock = true)) },
      { label: "Delete", action: () => ed.change((d) => (d.arrows = d.arrows.filter((x) => x.id !== ar.id))) },
    );
    else items.push(
      ...(ar.shape === "profile" ? [{ label: "Edit states and energies…", action: () => void profileDialog(ar.id) }] : []),
      ...(ar.shape === "pocket" ? [{ label: "Fit again", action: () => ed.change(() => fitPocket(ar, atomsInside(ed.doc, ar))) }] : []),
      ...(ar.kind === "shape" ? [] : [{ label: "Conditions…", action: () => editConditions(ar.id) }]),
      { label: "Dashed", checked: !!ar.dash, action: () => ed.change(() => (ar.dash = !ar.dash || undefined)) },
      { label: "Type", sub: (["reaction", "equilibrium", "resonance", "retro", "line"] as const).map((k) => ({ label: k, checked: ar.kind === k, action: () => ed.change(() => (ar.kind = k)) })) },
      { label: "Reverse", action: () => ed.change(() => Object.assign(ar, { x1: ar.x2, y1: ar.y2, x2: ar.x1, y2: ar.y1 })) },
      { label: "Colour", sub: [{ el: swatches((c) => ed.change(() => (ar.color = c))) }] },
      { label: "Delete", action: () => ed.change((d) => (d.arrows = d.arrows.filter((x) => x.id !== ar.id))) },
    );
  } else {
    if (ed.hasSelection) {
      items.push(
        { label: "Copy", key: MOD + "C", action: copy },
        { label: "Copy as SMILES", action: () => void copySmiles() },
        { label: "Save as template…", action: () => void keepTemplate() },
        { label: "Draw next step", key: MOD + "↩", action: () => void drawNextStep() },
        { label: "Cut", key: MOD + "X", action: () => { copy(); ed.deleteSelection(); } },
        { label: "Colour", sub: [{ el: swatches(colourSelection) }] },
        { label: "Highlight", sub: [{ el: swatches(highlightSelection, true, HALO_COLOURS) }] },
        { label: "Shade rings", sub: [{ el: swatches((c) => shadeRings(ringsInSelection(), c, fillGradient), true, RING_COLOURS) }] },
        { label: "Number compounds", action: numberCompounds },
        { label: "Protonate at a pH…", action: () => void protonateDialog() },
        { label: "Clean up structure", action: cleanUp },
        { label: "Fit bonds to style length", action: () => ed.normaliseBondLength() },
        { label: "Align", sub: [
          { label: "Left edges", action: () => alignSelection("left") },
          { label: "Centres", action: () => alignSelection("centre") },
          { label: "Right edges", action: () => alignSelection("right") },
          { sep: true },
          { label: "Tops", action: () => alignSelection("top") },
          { label: "Middles", action: () => alignSelection("middle") },
          { label: "Bottoms", action: () => alignSelection("bottom") },
        ] },
        { label: "Flip horizontally", action: () => ed.flip("h") },
        { label: "Flip vertically", action: () => ed.flip("v") },
        { label: "Delete", key: "⌫", action: () => ed.deleteSelection() },
        { sep: true },
      );
    }
    items.push(
      { label: "Paste", key: MOD + "V", action: paste },
      { label: "Insert by name or SMILES…", action: importText },
      { label: "Select all", key: MOD + "A", action: () => ed.selectAll() },
      { label: "Check structures", action: checkStructure },
    );
  }
  showMenu(items, e.clientX, e.clientY);
}

// ---------------------------------------------------------------- inline editors

function editLabel(a: Atom) {
  closeMenu();
  const rich = createRichEditor(a.label ?? (a.stub || (a.el === "C" && a.hCount === undefined && !a.charge) ? "" : labelText(a)), {
    multiline: false, italic: false,
    placeholder: a.stub ? "Residue name: Ser195, His57" : "N, OH, CO2Me",
  });
  const inp = rich.el;
  const nameBox = a.stub && a.label ? stubLabelBounds(ed.doc, ed.idx, a) : null;
  const p = nameBox ? ed.toClient({ x: (nameBox.x0 + nameBox.x1) / 2 / ed.L, y: (nameBox.y0 + nameBox.y1) / 2 / ed.L }) : ed.toClient(a);
  // type at the size the label will have in the drawing
  const st = ed.doc.style;
  const px = Math.max(11, (a.fs ?? st.fontSize) * (a.s ?? 1) * ed.zoom);
  inp.style.fontSize = px + "px";
  inp.style.fontFamily = st.font;
  inp.style.minWidth = Math.max(40, px * 2.5) + "px";
  inp.style.left = p.x - px * 0.6 - 7 + "px";
  inp.style.top = p.y - px * 0.7 - 3 + "px";
  document.body.appendChild(inp);
  if (isTextLabel(a) && !(ed.sel.atoms.size === 1 && ed.sel.atoms.has(a.id))) ed.selectAtoms([a.id]);
  textEditing = { ta: rich, atom: a.id };
  renderPanel();
  inp.focus();
  rich.selectAll();
  let done = false;
  const finish = (commit: boolean) => {
    if (done) return;
    done = true;
    textEditing = null;
    const v = rich.value().trim();
    if (commit && v !== (a.label ?? "")) ed.applyLabel(a.id, v);
    inp.remove();
    svg.focus();
  };
  inp.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); finish(true); }
    if (e.key === "Escape") finish(false);
  });
  inp.addEventListener("blur", () => finish(true));
}

/**
 * Make the open caption editor look like the placed text: same size at the current zoom, font,
 * colour, bold/italic/underline, alignment and background box, sitting where the text will be.
 */
function styleCaptionEditor() {
  const te = textEditing;
  if (!te?.t) return;
  const t = (!te.fresh && ed.doc.texts.find((x) => x.id === te.t!.id)) || te.t;
  const ta = te.ta.el;
  const st = ed.doc.style;
  const px = (t.size ?? st.captionSize) * ed.zoom;
  ta.style.fontSize = px + "px";
  ta.style.fontFamily = fontFamily(st.font, t.font);
  ta.style.color = t.color ?? "#000000";
  ta.style.fontWeight = t.bold ? "bold" : "";
  ta.style.fontStyle = t.italic ? "italic" : "";
  ta.style.textDecoration = t.underline ? "underline" : "";
  ta.style.textAlign = t.align ?? "center";
  ta.style.lineHeight = "1.2";
  ta.style.background = t.box ? t.fill ?? "#D9D9D9" : "#fff";
  ta.style.borderRadius = t.box === "pill" ? px + "px" : "4px";
  ta.style.maxWidth = Math.max(420, px * 30) + "px";
  ta.style.minWidth = Math.max(40, px * 3) + "px";
  const p = ed.toClient(t);
  // the first line's baseline sits at y + 0.35 em, as in the drawing
  const padY = 3;
  ta.style.top = p.y + px * 0.35 - px * 0.95 - padY + "px";
  ta.style.left = p.x + "px";
  ta.style.transform = t.align === "left" ? "translateX(-8px)" : t.align === "right" ? "translateX(calc(-100% + 8px))" : "translateX(-50%)";
}

function editText(t: TextBox, isNew: boolean) {
  const rich = createRichEditor(t.text, { multiline: true, placeholder: "Caption. Shift+Enter for a new line; style it in the side panel" });
  const ta = rich.el;
  ta.classList.add("caption");
  document.body.appendChild(ta);
  textEditing = { ta: rich, t, fresh: isNew };
  styleCaptionEditor();
  ta.focus();
  rich.caretToEnd();
  if (!isNew && !ed.sel.texts.has(t.id)) ed.selectText(t.id);
  renderPanel();
  let done = false;
  const finish = (commit: boolean) => {
    if (done) return;
    done = true;
    textEditing = null;
    const v = rich.value().replace(/\s+$/, "");
    ta.remove();
    if (!commit) return renderPanel();
    if (isNew) {
      if (v) {
        let id = 0;
        ed.change((d) => { id = newId(d); d.texts.push({ ...t, id, text: v }); });
        ed.selectText(id);
      } else renderPanel();
    } else if (v !== t.text) {
      ed.change((d) => {
        const mine = d.texts.find((x) => x.id === t.id)!;
        if (v) retyped(mine, v, mine.cpd ? compoundNumbers(d).get(t.id)! : "");
        else d.texts = d.texts.filter((x) => x.id !== t.id);
      });
    }
    svg.focus();
  };
  ta.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); finish(true); }
    if (e.key === "Escape") finish(false);
  });
  ta.addEventListener("blur", () => finish(true));
}

// ---------------------------------------------------------------- dialogs

/** Element families, for tinting the periodic table. */
function ptClass(z: number): string {
  const nonmetal = [1, 6, 7, 8, 15, 16, 34], halogen = [9, 17, 35, 53, 85], noble = [2, 10, 18, 36, 54, 86], metalloid = [5, 14, 32, 33, 51, 52];
  if (nonmetal.includes(z)) return "pt-nonmetal";
  if (halogen.includes(z)) return "pt-halogen";
  if (noble.includes(z)) return "pt-noble";
  if (metalloid.includes(z)) return "pt-metalloid";
  if ([3, 11, 19, 37, 55, 87].includes(z)) return "pt-alkali";
  if ([4, 12, 20, 38, 56, 88].includes(z)) return "pt-alkaline";
  if ((z >= 57 && z <= 71) || (z >= 89 && z <= 103)) return "pt-f";
  if ((z >= 21 && z <= 30) || (z >= 39 && z <= 48) || (z >= 72 && z <= 80) || (z >= 104 && z <= 112)) return "pt-transition";
  return "pt-post";
}

function pickElement(): Promise<string | null> {
  const cells = SYMBOLS.map((s, i) => {
    const { row, col } = tablePosition(i + 1);
    const c = elementColour(s);
    return `<button value="${s}" title="${ELEMENT_NAMES[s] ?? s} (${i + 1})" class="${ptClass(i + 1)}" style="grid-row:${row + (row > 7 ? 1 : 0)};grid-column:${col};--el:${c}"><b>${s}</b><small>${i + 1}</small></button>`;
  }).join("");
  return dialog(`<h2>Periodic table</h2><div class="ptable">${cells}<div style="grid-row:8;height:8px"></div></div><div class="actions"><button value="">Cancel</button></div>`);
}

async function openStyleDialog() {
  const s = ed.doc.style;
  const field = (k: keyof StyleSpec, label: string, step = "0.1") =>
    `<label>${label}<input type="number" step="${step}" name="${k}" value="${s[k]}"></label>`;
  const presets = allStyles().map((p) => `<option ${p.name === s.name ? "selected" : ""}>${esc(p.name)}</option>`).join("");
  const res = await dialog(
    `<h2>Drawing style</h2>
    <p class="hint" style="margin-top:0;color:var(--muted)">Sizes in points (1 pt = 1/72 inch). Changing the bond length rescales the whole figure.</p>
    <div class="grid">
      <label>Preset<select name="preset">${presets}</select></label>
      <label>Name<input type="text" name="name" value="${esc(s.name)}"></label>
      ${field("bondLength", "Bond length")}
      ${field("lineWidth", "Line width", "0.05")}
      ${field("boldWidth", "Bold width", "0.1")}
      ${field("bondSpacing", "Double-bond spacing (× bond)", "0.01")}
      ${field("wedgeWidth", "Wedge width")}
      ${field("hashSpacing", "Hash spacing")}
      ${field("labelMargin", "Label margin")}
      ${field("fontSize", "Atom label size", "0.5")}
      ${field("captionSize", "Caption size", "0.5")}
      ${field("arrowWidth", "Arrow width", "0.05")}
      ${field("arrowHead", "Arrowhead length", "0.5")}
      ${field("sketch", "Hand-sketched (0–2)", "0.1")}
      <label>Font<input type="text" name="font" value="${esc(s.font)}"></label>
      <label>Colour heteroatoms<input type="checkbox" name="colorHetero" ${s.colorHetero ? "checked" : ""}></label>
    </div>
    <div class="actions"><button value="save">Save as my style</button><button value="">Cancel</button><button value="apply" class="primary">Apply</button></div>`,
    (d) => {
      d.querySelector<HTMLSelectElement>("[name=preset]")!.addEventListener("change", (e) => {
        const p = allStyles().find((x) => x.name === (e.target as HTMLSelectElement).value)!;
        for (const [k, v] of Object.entries(p)) {
          const inp = d.querySelector<HTMLInputElement>(`[name=${k}]`);
          if (!inp) continue;
          if (inp.type === "checkbox") inp.checked = !!v;
          else inp.value = String(v);
        }
      });
      d.addEventListener("close", () => {
        if (!d.returnValue) return;
        const next = { ...s };
        for (const k of Object.keys(s) as (keyof StyleSpec)[]) {
          const inp = d.querySelector<HTMLInputElement>(`[name=${k}]`);
          if (!inp) continue;
          (next as any)[k] = inp.type === "checkbox" ? inp.checked : inp.type === "number" ? parseFloat(inp.value) || 0 : inp.value;
        }
        pendingStyle = next;
      });
    },
  );
  if (!res || !pendingStyle) return;
  const next: StyleSpec = pendingStyle;
  pendingStyle = null;
  if (res === "save") {
    if (PRESETS.some((p) => p.name === next.name)) next.name += " (mine)";
    saveUserStyle(next);
    toast(`Saved style “${next.name}”`);
  }
  applyStyle(next);
}
let pendingStyle: StyleSpec | null = null;

async function cycleDialog() {
  // the species in the selection (molecules drawn close together count as one) become the cycle's stations
  const sel = ed.selectedAtomIds();
  const { clusterSpecies, arrowPairs } = await import("./mechanism/steps");
  const chosen = ed.idx.fragments().filter((f) => f.some((id) => sel.has(id)) && f.some((id) => !ed.idx.atom.get(id)!.stub));
  const together = clusterSpecies(ed.doc).map((g) => { const s = new Set(g); return chosen.filter((f) => s.has(f[0])).flat(); }).filter((g) => g.length);
  const frags = together.length >= 2 ? together : chosen;
  const n0 = frags.length >= 2 ? frags.length : 6;
  const res = await dialog(
    `<h2>Catalytic cycle</h2>
     <p style="margin-top:0;color:var(--muted)">${frags.length >= 2 ? `The ${frags.length} selected species will be placed around the circle, clockwise from the top. The order follows the arrows between them, or a row from left to right.` : "Every step gets a space to click and draw in. Or select species you have already drawn first, and they are placed around the circle."}</p>
     <div class="grid">
       <label>Steps<input type="number" name="n" min="2" max="16" value="${n0}"></label>
       <label>Radius (bond lengths)<input type="number" name="r" step="0.5" value="0"></label>
       <label>Gap at each station (°)<input type="number" name="gap" step="5" value="0"></label>
       <label>Line width (pt)<input type="number" name="w" step="0.5" value="${(ed.doc.style.arrowWidth * 7).toFixed(1)}"></label>
       <label>Arrowheads<input type="checkbox" name="head" checked></label>
     </div>
     <p style="color:var(--muted);font-size:12px">With radius and gap at 0, the circle is made just large enough for every species, with clear arrows between them.</p>
     <div class="actions"><button value="">Cancel</button><button value="ok" class="primary">Create</button></div>`,
    (d) => d.addEventListener("close", () => {
      const v = (k: string) => d.querySelector<HTMLInputElement>(`[name=${k}]`)!;
      cycleOpts = { n: parseInt(v("n").value, 10) || 6, r: parseFloat(v("r").value) || 0, gap: parseFloat(v("gap").value) || 0, w: parseFloat(v("w").value) || 3, head: v("head").checked };
    }),
  );
  if (res !== "ok") return;
  const { n, w, head } = cycleOpts;
  const place = frags.length >= 2 && frags.length === n;
  if (!place) {
    // an empty cycle: a space to draw in before each arc
    const b = svg.getBoundingClientRect();
    const c = ed.toDoc({ clientX: b.left + b.width / 2, clientY: b.top + b.height / 2 });
    ed.change((d) => { for (const a of emptyCycle(n, { r: cycleOpts.r || undefined, gapDeg: cycleOpts.gap || undefined })) d.arcs.push({ ...a, x: c.x, y: c.y, id: newId(d), w, head, color: "#808080" }); });
    ed.setTool({ kind: "select" });
    ed.fitView();
    return;
  }
  // conditions written on the arrows become captions, which the arcs can take over
  if (ed.doc.arrows.some((a) => ed.sel.arrows.has(a.id) && (a.above || a.below))) {
    ed.change((d) => { for (const id of detachConditions(d, d.arrows.filter((a) => ed.sel.arrows.has(a.id)))) ed.sel.texts.add(id); });
  }
  const L = ed.doc.style.bondLength;
  // reaction arrows between the chosen species give way to the arcs, which take over their words
  const has = (id: number) => frags.findIndex((f) => f.includes(id));
  const pairs = arrowPairs(ed.doc).map((p) => ({ arrow: p.arrow, from: has(p.from), to: has(p.to) })).filter((p) => ed.sel.arrows.has(p.arrow.id) && p.from >= 0 && p.to >= 0 && p.from !== p.to);
  const mid = (t: TextBox) => { const b = textBoxBounds(ed.doc, t); return { x: (b.x0 + b.x1) / 2 / L, y: (b.y0 + b.y1) / 2 / L }; };
  const onArrow = new Map<number, Arrow>();
  for (const { arrow: a } of pairs) for (const t of ed.doc.texts) {
    const c = mid(t);
    if (ed.sel.texts.has(t.id) && segDist(c, { x: a.x1, y: a.y1 }, { x: a.x2, y: a.y2 }) < 2.2) onArrow.set(t.id, a);
  }
  const stations = frags.map((f, at0) => {
    const ids = new Set(f), at = f.map((id) => ed.idx.atom.get(id)!);
    const x0 = Math.min(...at.map((a) => a.x)) - 1, x1 = Math.max(...at.map((a) => a.x)) + 1, y0 = Math.min(...at.map((a) => a.y)) - 1.2, y1 = Math.max(...at.map((a) => a.y)) + 1.8;
    // captions on this species or just under it travel with it
    const texts = ed.doc.texts.filter((t) => { const c = mid(t); return ed.sel.texts.has(t.id) && !onArrow.has(t.id) && c.x >= x0 && c.x <= x1 && c.y >= y0 && c.y <= y1 + 1.8; });
    const b = renderDoc({ ...emptyDoc(ed.doc.style), atoms: at, bonds: ed.doc.bonds.filter((x) => ids.has(x.a) && ids.has(x.b)), texts }).bbox;
    return { at0, ids, texts: new Set(texts.map((t) => t.id)), x: (b.x0 + b.x1) / 2 / L, y: (b.y0 + b.y1) / 2 / L, w: (b.x1 - b.x0) / L, h: (b.y1 - b.y0) / L };
  });
  const cx = stations.reduce((s, q) => s + q.x, 0) / n, cy = stations.reduce((s, q) => s + q.y, 0) / n;
  // in the order of the arrows between them; without arrows a row is taken from left to right and
  // anything else clockwise from the top around the centre
  const wide = Math.max(...stations.map((q) => q.x)) - Math.min(...stations.map((q) => q.x)), tall = Math.max(...stations.map((q) => q.y)) - Math.min(...stations.map((q) => q.y));
  const ang = (q: { x: number; y: number }) => (Math.atan2(q.y - cy, q.x - cx) + Math.PI / 2 + 4 * Math.PI) % (2 * Math.PI);
  stations.sort((p, q) => (tall < wide * 0.25 ? p.x - q.x : ang(p) - ang(q)));
  const next = new Map(pairs.map((p) => [p.from, p.to])), heads = new Set(next.values());
  const chain: number[] = [];
  for (let k = stations.find((q) => !heads.has(q.at0))?.at0 ?? stations[0].at0; next.size === heads.size && k !== undefined && !chain.includes(k); k = next.get(k)!) chain.push(k);
  if (chain.length === n) stations.sort((p, q) => chain.indexOf(p.at0) - chain.indexOf(q.at0));
  const { layoutCycle, hits } = await import("./mechanism/cycle");
  const lay = layoutCycle(stations, { r: cycleOpts.r || undefined });
  ed.change((d) => {
    const gone = new Set(pairs.map((p) => p.arrow.id));
    d.arrows = d.arrows.filter((a) => !gone.has(a.id));
    stations.forEach((q, i) => {
      const dx = cx + lay.r * Math.cos(lay.angles[i]) - q.x, dy = cy + lay.r * Math.sin(lay.angles[i]) - q.y;
      const on = (e: Anchor) => (e.kind === "atom" ? q.ids.has(e.id) : e.kind === "bond" && q.ids.has(ed.idx.bond.get(e.id)?.a ?? -1));
      for (const k of d.curves) if (on(k.from) || on(k.to)) for (const e of [k.from, k.to]) if (e.kind === "point") { e.x += dx; e.y += dy; }
      for (const a of d.atoms) if (q.ids.has(a.id)) { a.x += dx; a.y += dy; }
      for (const t of d.texts) if (q.texts.has(t.id)) { t.x += dx; t.y += dy; }
    });
    const arcs = cycleOpts.gap ? cycleArcs(0, 0, lay.r, n, cycleOpts.gap) : lay.arcs;
    for (const { a0, a1 } of arcs) d.arcs.push({ x: cx, y: cy, r: lay.r, a0, a1, id: newId(d), w, head, color: "#808080" });
    // the words of each arrow go beside the arc that replaces it, inside the circle if they fit
    for (const p of pairs) {
      const texts = d.texts.filter((t) => onArrow.get(t.id)?.id === p.arrow.id);
      const arc = arcs[stations.findIndex((q) => q.at0 === p.from)];
      if (!texts.length || !arc) continue;
      const bs = texts.map((t) => textBoxBounds(d, t));
      const x0 = Math.min(...bs.map((b) => b.x0)) / L, x1 = Math.max(...bs.map((b) => b.x1)) / L, y0 = Math.min(...bs.map((b) => b.y0)) / L, y1 = Math.max(...bs.map((b) => b.y1)) / L;
      const m = (arc.a0 + arc.a1) / 2, c = Math.cos(m), s = Math.sin(m), hw = (x1 - x0) / 2, hh = (y1 - y0) / 2;
      const reach = Math.abs(c) * hw + Math.abs(s) * hh + 1;
      const spot = (r: number) => ({ x: r * c, y: r * s });
      const free = (q: { x: number; y: number }) => !lay.boxes.some((b) => hits(b, { x0: q.x - hw, x1: q.x + hw, y0: q.y - hh, y1: q.y + hh }, 0.2));
      const at = [spot(lay.r - reach), spot(lay.r + reach), spot(lay.r + reach + 2)].find(free) ?? spot(lay.r + reach);
      for (const t of texts) { t.x += cx + at.x - (x0 + x1) / 2; t.y += cy + at.y - (y0 + y1) / 2; }
    }
  });
  ed.fitView();
}

// ---------------------------------------------------------------- drawing in a space of a cycle

/** The cycle put aside while one of its spaces is drawn in on a sheet of its own, at full size. */
let slotWork: { doc: Doc; arc: number; history: History; page: typeof ed.page; view: [number, number, number]; dirty: boolean; before: string; grow: boolean } | null = null;

/** The whole drawing, also while only a space of a cycle is on screen. */
const wholeDoc = (): Doc => (slotWork ? closeSlot(slotWork.doc, slotWork.arc, ed.doc, slotWork.grow) : ed.doc);

function enterSlot(arc: number) {
  if (slotWork) return;
  const a = ed.doc.arcs.find((x) => x.id === arc);
  if (!a?.slot) return;
  const content = openSlot(ed.doc, arc);
  const work = { doc: ed.doc, arc, history: ed.history, page: ed.page, view: [ed.vx, ed.vy, ed.zoom] as [number, number, number], dirty: ed.dirty, before: JSON.stringify(content), grow: false };
  ed.history = new History();
  ed.setDoc(content);
  slotWork = work;
  ed.dirty = work.dirty;
  ed.status("");
  ed.frame = { w: a.slot.w * a.r, h: a.slot.h * a.r };
  if (ed.tool.kind === "select" && !content.atoms.length) ed.setTool({ kind: "bond", order: 1, style: "plain" });
  ed.fitView();
  renderSlotBar();
}

/** Put what was drawn into its space and go back to the cycle, or on to the space of another arc. */
function leaveSlot(keep: boolean, next?: number) {
  const w = slotWork;
  if (!w) return;
  const changed = keep && (w.grow || JSON.stringify(ed.doc) !== w.before), whole = changed ? wholeDoc() : w.doc;
  slotWork = null;
  ed.frame = null;
  ed.history = w.history;
  ed.page = w.page;
  ed.clearSelection(false);
  if (changed) ed.history.push(w.doc);
  ed.doc = whole;
  [ed.vx, ed.vy, ed.zoom] = w.view;
  ed.afterDocChange();
  ed.dirty = w.dirty || changed;
  renderSlotBar();
  if (next !== undefined) return enterSlot(next);
  ed.setTool({ kind: "select" });
  ed.fitView();
}
// opening another document while drawing in a space ends that first
ed.onReplace = () => { slotWork = null; renderSlotBar(); };
ed.onSlot = enterSlot;

function renderSlotBar() {
  let bar = document.querySelector<HTMLElement>("#slotbar");
  if (!slotWork) { bar?.remove(); return; }
  if (!bar) { bar = document.createElement("div"); bar.id = "slotbar"; $("#stage").appendChild(bar); }
  const w = slotWork, ring = ringOf(w.doc, w.arc), i = ring.findIndex((a) => a.id === w.arc);
  const k = fitScale(w.doc, w.arc, ed.doc);
  // the next space with nothing in it yet
  const next = [...ring.slice(i + 1), ...ring.slice(0, i)].find((a) => ed.emptySlot(w.doc, slotBox(a)!));
  bar.innerHTML = `<b>Step ${i + 1} of ${ring.length}</b>
    <span class="fit">${k >= 0.995 ? "Fits at full size" : w.grow ? "The cycle will grow to hold it" : `Will be drawn at ${Math.round(k * 100)}% to fit`}</span>
    ${k < 0.995 ? `<label title="Keep this structure the same size as the others and make the circle larger instead"><input type="checkbox"${w.grow ? " checked" : ""}> Enlarge the cycle instead</label>` : ""}
    <span class="gap"></span><button data-a="cancel">Cancel</button>${next ? `<button data-a="next">Next space</button>` : ""}<button data-a="done" class="primary">Done</button>`;
  bar.querySelector("input")?.addEventListener("change", (e) => { w.grow = (e.target as HTMLInputElement).checked; renderSlotBar(); });
  bar.querySelector('[data-a="cancel"]')!.addEventListener("click", () => leaveSlot(false));
  bar.querySelector('[data-a="next"]')?.addEventListener("click", () => leaveSlot(true, next!.id));
  bar.querySelector('[data-a="done"]')!.addEventListener("click", () => leaveSlot(true));
}

let cycleOpts = { n: 6, r: 0, gap: 0, w: 3, head: true };

function applyStyle(s: StyleSpec) {
  ed.change((d) => (d.style = { ...s }));
  renderTopbar();
}

async function importText() {
  const names = await import("./names/resolve");
  const { suggest } = await import("./names/dictionary");
  let online = names.onlineEnabled();
  const res = await dialog(
    `<h2>Insert structure</h2>
     <label class="stack">Name, abbreviation or CAS number
       <input name="n" list="name-suggestions" placeholder="PLP, L-serine, MDA, 101-68-8, DMSO…" autocomplete="off" spellcheck="false">
       <datalist id="name-suggestions"></datalist>
     </label>
     <label class="check"><input type="checkbox" name="online"${online ? " checked" : ""}> Also look names up online (PubChem): IUPAC and trade names. The name is sent to the NCBI server.</label>
     <label class="stack">…or paste SMILES (one per line), a molfile, an SDF or InChI
       <textarea rows="6" name="t" placeholder="CC(=O)Oc1ccccc1C(=O)O"></textarea>
     </label>
     <div class="actions"><button value="">Cancel</button><button value="ok" class="primary">Insert</button></div>`,
    (d) => {
      const n = d.querySelector<HTMLInputElement>("[name=n]")!, list = d.querySelector("datalist")!;
      n.addEventListener("input", () => {
        list.innerHTML = suggest(n.value).map((e) => `<option value="${esc(e.name)}">${esc([e.cas, ...e.synonyms.slice(0, 3)].join(" · "))}</option>`).join("");
      });
      n.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); d.close("ok"); } });
      setTimeout(() => n.focus());
      d.addEventListener("close", () => {
        pendingText = d.querySelector("textarea")!.value;
        pendingName = n.value;
        online = d.querySelector<HTMLInputElement>("[name=online]")!.checked;
        names.setOnline(online);
      });
    },
  );
  if (res !== "ok") return;
  if (pendingName.trim()) {
    try {
      const r = await names.resolveName(pendingName, online);
      if (!r) return toast(online ? `PubChem doesn't know “${pendingName.trim()}”` : `“${pendingName.trim()}” isn't in the offline dictionary. Tick online lookup for IUPAC and trade names.`, 6000);
      await insertChemText(r.smiles);
      toast(`${r.name}${r.cas ? ` (CAS ${r.cas})` : ""} from ${r.source === "dictionary" ? "the offline dictionary" : "PubChem"}`);
    } catch (err) {
      toast("Name lookup failed: " + (err as Error).message, 6000);
    }
  }
  if (pendingText.trim()) await insertChemText(pendingText);
}
let pendingText = "";
let pendingName = "";

async function insertChemText(text: string) {
  try {
    const { insertText } = await chem();
    ed.history.push(ed.doc);
    const ids = await insertText(ed.doc, text);
    ed.afterDocChange();
    ed.selectAtoms(ids);
    ed.fitView();
  } catch (err) {
    toast(String((err as Error).message ?? err));
  }
}

async function cleanUp() {
  const ids = ed.hasSelection ? ed.selectedAtomIds() : new Set(ed.doc.atoms.map((a) => a.id));
  if (!ids.size) return;
  try {
    const { cleanUp } = await chem();
    const { rememberCurves, restoreCurves } = await import("./render/curves");
    ed.history.push(ed.doc);
    // curved arrows are stored as offsets: keep their shape relative to the atoms that move
    const centre = (id: number) => { const f = ed.idx.fragmentOf(id); if (f.length < 2) return null; const at = f.map((x) => ed.idx.atom.get(x)!); return { x: at.reduce((t, a) => t + a.x, 0) / at.length, y: at.reduce((t, a) => t + a.y, 0) / at.length }; };
    const saved = rememberCurves(ed.idx, centre);
    await cleanUp(ed.doc, ids);
    ed.idx = new Index(ed.doc);
    restoreCurves(ed.idx, saved, centre);
    ed.afterDocChange();
  } catch (err) {
    toast("Clean up failed: " + (err as Error).message);
  }
}

/** Follow the curved arrows on a species and draw the result beside it, after a reaction arrow. */
async function drawNextStep() {
  const [{ nextStep, linkedFragments, arrowAtoms }, { clusterSpecies }] = await Promise.all([import("./mechanism/next"), import("./mechanism/steps")]);
  if (!ed.doc.curves.length) return toast("Draw curved arrows on a structure first. They say where the electrons go.", 4500);
  const pushed = new Set(ed.doc.curves.flatMap((k) => arrowAtoms(ed.idx, k)));
  const groups = clusterSpecies(ed.doc).filter((g) => g.some((id) => pushed.has(id)));
  const sel = ed.selectedAtomIds();
  for (const k of ed.doc.curves) if (ed.sel.curves.has(k.id)) for (const id of arrowAtoms(ed.idx, k)) sel.add(id);
  const picked = sel.size ? groups.filter((g) => g.some((id) => sel.has(id))) : groups;
  if (!picked.length) return toast(sel.size ? "The selected structure has no curved arrows on it" : "The curved arrows aren't on any structure");
  if (picked.length > 1) return toast("Several structures have curved arrows: select the one to continue from", 4500);
  // with molecules picked by hand, take those (and what their arrows reach); otherwise everything drawn as this species
  const linked = linkedFragments(ed.doc, ed.idx);
  const chosen = sel.size ? linked.filter((f) => f.some((id) => sel.has(id))).flat() : [];
  const ids = new Set(chosen.some((id) => pushed.has(id)) && chosen.length > picked[0].length * 0.5 ? [...chosen, ...picked[0]] : picked[0]);
  try {
    const r = await nextStep(ed.doc, ids);
    if (r.problems.length) {
      const res = await dialog(
        `<h2>These arrows don't add up</h2><ul>${r.problems.map((m) => `<li>${esc(m)}</li>`).join("")}</ul>
         <div class="actions"><button value="draw">Draw it anyway</button><button value="" class="primary">Go back</button></div>`,
      );
      if (res !== "draw") return;
    }
    placeNext(ids, r.doc);
    const n = (k: number, w: string) => `${k} bond${k === 1 ? "" : "s"} ${w}`;
    toast(`Next step drawn: ${[r.formed && n(r.formed, "formed"), r.broken && n(r.broken, "broken")].filter(Boolean).join(", ") || "electrons moved, no bond formed or broken"}`, 4000);
  } catch (err) {
    toast("Couldn't work out the next step: " + (err as Error).message, 5000);
  }
}

/** Put the product where there is room next to its species: right, below, left, above, or under everything. */
function placeNext(from: Set<number>, product: Doc) {
  const L = ed.doc.style.bondLength, sized = (d: Doc) => { const b = renderDoc(d).bbox; return { x0: b.x0 / L, y0: b.y0 / L, x1: b.x1 / L, y1: b.y1 / L }; };
  const d = ed.doc, has = (x: { a: number; b: number }) => from.has(x.a) && from.has(x.b);
  const bare = { ...d, texts: [], arrows: [], arcs: [], curves: [], fills: [], rings: [], highlights: [], models: [] };
  const src = sized({ ...bare, atoms: d.atoms.filter((a) => from.has(a.id)), bonds: d.bonds.filter(has), curves: d.curves.filter((k) => [k.from, k.to].every((e) => e.kind !== "point" && (e.kind === "atom" ? from.has(e.id) : e.kind === "gap" ? has(e) : has(ed.idx.bond.get(e.id)!)))) });
  const p = sized({ ...product, style: d.style });
  // everything else on the page, piece by piece
  const rest = [
    ...ed.idx.fragments().filter((f) => !from.has(f[0])).map((f) => { const s = new Set(f); return sized({ ...bare, atoms: d.atoms.filter((a) => s.has(a.id)), bonds: d.bonds.filter((b) => s.has(b.a) && s.has(b.b)) }); }),
    ...d.texts.map((t) => sized({ ...bare, atoms: [], bonds: [], texts: [t] })),
    ...d.arrows.map((a) => sized({ ...bare, atoms: [], bonds: [], arrows: [a] })),
    ...d.arcs.flatMap((a) => Array.from({ length: 9 }, (_, i) => { const t = a.a0 + ((a.a1 - a.a0) * i) / 8, x = a.x + a.r * Math.cos(t), y = a.y + a.r * Math.sin(t); return { x0: x - 0.5, y0: y - 0.5, x1: x + 0.5, y1: y + 0.5 }; })),
  ];
  const len = 4, gap = 0.9, cx = (src.x0 + src.x1) / 2, cy = (src.y0 + src.y1) / 2, w = p.x1 - p.x0, h = p.y1 - p.y0;
  const spots = [
    { x: src.x1 + len + 2 * gap, y: cy - h / 2, a: [src.x1 + gap, cy, src.x1 + gap + len, cy] },
    { x: cx - w / 2, y: src.y1 + len + 2 * gap, a: [cx, src.y1 + gap, cx, src.y1 + gap + len] },
    { x: src.x0 - len - 2 * gap - w, y: cy - h / 2, a: [src.x0 - gap, cy, src.x0 - gap - len, cy] },
    { x: cx - w / 2, y: src.y0 - len - 2 * gap - h, a: [cx, src.y0 - gap, cx, src.y0 - gap - len] },
  ];
  const free = (s: (typeof spots)[number]) => {
    const all = { x0: Math.min(s.x, s.a[0], s.a[2]) - 0.5, y0: Math.min(s.y, s.a[1], s.a[3]) - 0.5, x1: Math.max(s.x + w, s.a[0], s.a[2]) + 0.5, y1: Math.max(s.y + h, s.a[1], s.a[3]) + 0.5 };
    return !rest.some((b) => b.x0 < all.x1 && all.x0 < b.x1 && b.y0 < all.y1 && all.y0 < b.y1);
  };
  let spot: { x: number; y: number; a?: number[] } | undefined = spots.find(free);
  if (!spot) spot = { x: src.x0, y: Math.max(src.y1, ...rest.map((b) => b.y1)) + 3 };
  const a = spot.a;
  ed.insertDoc(product, spot.x - p.x0, spot.y - p.y0, (doc) => {
    if (a) doc.arrows.push({ id: newId(doc), x1: a[0], y1: a[1], x2: a[2], y2: a[3], kind: "reaction", color: ed.arrowColor });
  });
  ed.setTool({ kind: "select" });
  ed.fitView();
}

async function checkStructure() {
  const { checkStructure } = await chem();
  const ids = ed.hasSelection ? ed.selectedAtomIds() : undefined;
  const issues = await checkStructure(ed.doc, ids);
  const local = [...new Set(ed.problems.values())];
  const all = [...new Set([...local, ...issues.map((i) => `Molecule ${i.fragment}: ${i.message}`)])];
  // a scheme or cycle is also followed from each species to the next
  const { checkSteps } = await import("./mechanism/steps");
  const path = await checkSteps(ed.doc).catch(() => null);
  const steps = !path?.steps ? "" : path.issues.length
    ? `<h3>From one step to the next</h3><ul class="steps">${path.issues.map((x, i) => `<li><b>${esc(x.step)}</b> ${esc(x.message)} <button type="button" class="link" data-step="${i}">Show</button></li>`).join("")}</ul><p style="color:var(--muted);font-size:12px">These steps are marked in violet on their arrows. Click a mark to read it again; it goes when the step adds up.</p>`
    : `<h3>From one step to the next</h3><p>${path.steps === 1 ? "The step adds" : `All ${path.steps} steps add`} up: atoms, charge and curved arrows agree with what comes in and goes out.</p>`;
  const st = await stereoLabels(ed.doc, ids).catch(() => null), open = st ? undefinedCentres(st) : [];
  const only = ids && new Set(ids);
  const notes = [...drawingNotes(ed.idx, only), ...(st ? idleWedges(ed.idx, new Set(st.atoms.map(([id]) => id)), only) : [])];
  const stereo = (notes.length ? `<h3>Easy to misread</h3><ul class="steps">${notes.map((x, i) => `<li>${esc(x.message)} <button type="button" class="link" data-note="${i}">Show</button></li>`).join("")}</ul>` : "") + (!open.length ? "" : `<h3>Stereochemistry</h3><p>${open.length === 1 ? "One stereocentre has" : `${open.length} stereocentres have`} no wedge, so ${open.length === 1 ? "its" : "their"} configuration isn't defined. That is fine for a racemate or when it doesn't matter. <button type="button" class="link" data-open>Show</button></p>`);
  markSteps(path);
  let showStep = -1;
  await dialog(
    `<h2>Structure check</h2>${all.length ? `<ul>${all.map((m) => `<li>${esc(m)}</li>`).join("")}</ul>` : `<p>No problems found in the structures. RDKit accepts every molecule.</p>`}${stereo}${steps}
     <p style="color:var(--muted);font-size:12px">Atoms marked “Don't check” (fragments, transition states, text labels) are skipped.</p>
     <div class="actions"><button value="ok" class="primary">OK</button></div>`,
    (d) => {
      if (steps) d.classList.add("wide");
      d.querySelector("[data-open]")?.addEventListener("click", () => { d.close(); ed.selectAtoms(open); });
      d.querySelectorAll<HTMLButtonElement>("[data-note]").forEach((b) => b.addEventListener("click", () => { d.close(); ed.selectAtoms(notes[Number(b.dataset.note)].atoms); }));
      d.querySelectorAll<HTMLButtonElement>("[data-step]").forEach((b) => b.addEventListener("click", () => { showStep = Number(b.dataset.step); d.close(); }));
    },
  );
  if (showStep >= 0) showStepIssue(showStep);
}

/** Steps that don't add up get a violet mark on their arrow, which goes once the step is right. */
let stepIssues: import("./mechanism/steps").StepIssue[] = [];
function markSteps(path: import("./mechanism/steps").StepCheck | null) {
  stepIssues = path?.issues ?? [];
  ed.stepMarks = stepIssues.map((x) => ({ n: Number(/\d+/.exec(x.step)?.[0] ?? 0), path: x.path, title: `${x.step}: ${x.message}` }));
  ed.render();
}
let stepTimer = 0;
function scheduleStepCheck() {
  clearTimeout(stepTimer);
  stepTimer = window.setTimeout(async () => {
    if (slotWork) return;
    const doc = ed.doc, had = stepIssues.length;
    const { checkSteps } = await import("./mechanism/steps");
    const path = await checkSteps(doc).catch(() => null);
    if (doc !== ed.doc || slotWork) return;
    markSteps(path);
    if (had && path?.steps && !path.issues.length) toast(path.steps === 1 ? "The step adds up now" : `All ${path.steps} steps add up now`);
  }, 400);
}

/** Bring a marked step into view and explain it beside its badge. */
function showStepIssue(i: number, at?: { x: number; y: number }) {
  const x = stepIssues[i];
  if (!x) return;
  const p = at ?? ed.stepMarkPoint(i);
  document.querySelector(".stepnote")?.remove();
  const el = document.createElement("div");
  el.className = "stepnote";
  el.innerHTML = `<b>${esc(x.step)}</b><p>${esc(x.message)}</p><div><button data-a="sel">Select both species</button><button data-a="hide">Hide marks</button></div>`;
  document.body.appendChild(el);
  el.style.left = Math.max(8, Math.min(p.x + 16, window.innerWidth - el.offsetWidth - 8)) + "px";
  el.style.top = Math.max(8, Math.min(p.y + 12, window.innerHeight - el.offsetHeight - 8)) + "px";
  const close = () => { el.remove(); document.removeEventListener("pointerdown", outside, true); document.removeEventListener("keydown", key, true); svg.removeEventListener("wheel", close); };
  const outside = (e: Event) => { if (!el.contains(e.target as Node)) close(); };
  const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
  document.addEventListener("pointerdown", outside, true);
  document.addEventListener("keydown", key, true);
  svg.addEventListener("wheel", close);
  el.querySelector('[data-a="sel"]')!.addEventListener("click", () => { close(); ed.selectAtoms(x.atomIds); });
  el.querySelector('[data-a="hide"]')!.addEventListener("click", () => { close(); markSteps(null); });
}
ed.onStepMark = showStepIssue;

// ---------------------------------------------------------------- files

function serialise(): string {
  return JSON.stringify({ app: "mechdraw", ...packPictures(wholeDoc()) }, null, 1);
}

function loadText(name: string, text: string): Doc | null {
  const ext = name.split(".").pop()?.toLowerCase();
  if (ext === "mechdraw" || text.trimStart().startsWith("{")) return parseDrawing(text);
  if (ext === "cdxml" || text.includes("<CDXML")) return readCDXML(text, ed.doc.style);
  return null;
}

/** Replace the drawing with a blank page, after offering to save unsaved work. False if cancelled. */
async function newDoc(): Promise<boolean> {
  if (!(await confirmUnsaved("close"))) return false;
  ed.setDoc(emptyDoc(ed.doc.style));
  filePath = undefined;
  fileName = "Untitled.mechdraw";
  ed.fitView();
  updateTitle();
  return true;
}

async function openDoc() {
  try {
    const f = await openFile();
    if (f) await openOpened(f);
  } catch (err) {
    toast(`Could not open the file: ${(err as Error).message}`, 6000);
  }
}

/** Open a file that was read: a drawing replaces this one; a plain picture is placed or read as a structure. */
async function openOpened(f: import("./io/files").OpenedFile) {
  if (f.picture) await usePicture(f.picture, f.name);
  else await openText(f.name, f.text, f.path);
}

async function openText(name: string, text: string, path?: string) {
  const f = { name, text, path };
  if (!(await confirmUnsaved("close"))) return;
  try {
    const { isScript } = await import("./mechanism/script");
    if (/\.mech$/i.test(f.name) || isScript(f.text)) {
      ed.setDoc(emptyDoc(ed.doc.style));
      filePath = undefined;
      fileName = f.name.replace(/\.[^.]+$/, "") + ".mechdraw";
      await drawScript(f.text);
      ed.dirty = false;
      updateTitle();
      return;
    }
    const d = loadText(f.name, f.text);
    if (d) {
      ed.setDoc(d);
      if (f.name.endsWith(".mechdraw")) {
        filePath = f.path;
        fileName = f.name;
        noteRecent(f.name, f.path);
      } else {
        filePath = undefined;
        fileName = f.name.replace(/\.[^.]+$/, "") + ".mechdraw";
      }
    } else {
      ed.setDoc(emptyDoc(ed.doc.style));
      filePath = undefined;
      fileName = f.name.replace(/\.[^.]+$/, "") + ".mechdraw";
      await insertChemText(f.text);
    }
    ed.dirty = false;
    ed.fitView();
    updateTitle();
  } catch (err) {
    toast(`Could not open ${f.name}: ${(err as Error).message}`, 5000);
  }
}

async function insertFile() {
  const f = await openFile().catch((err) => { toast(`Could not read the file: ${(err as Error).message}`, 6000); return null; });
  if (!f) return;
  if (f.picture) return usePicture(f.picture, f.name);
  try {
    const { isScript } = await import("./mechanism/script");
    if (/\.mech$/i.test(f.name) || isScript(f.text)) {
      ed.setDoc(emptyDoc(ed.doc.style));
      filePath = undefined;
      fileName = f.name.replace(/\.[^.]+$/, "") + ".mechdraw";
      await drawScript(f.text);
      ed.dirty = false;
      updateTitle();
      return;
    }
    const d = loadText(f.name, f.text);
    if (!d) return insertChemText(f.text);
    // merge another drawing into this one, to the right of what is there
    const right = ed.doc.atoms.length ? Math.max(...ed.doc.atoms.map((x) => x.x)) + 2 - Math.min(...d.atoms.map((x) => x.x), 0) : 0;
    ed.insertDoc(d, right, 0);
    ed.fitView();
  } catch (err) {
    toast(`Could not read ${f.name}: ${(err as Error).message}`, 5000);
  }
}

async function saveDoc(as: boolean) {
  const p = await saveFile(fileName, serialise(), [{ name: "mechdraw document", extensions: ["mechdraw"] }], as ? undefined : filePath);
  if (!p) return;
  if (isTauri) filePath = p;
  fileName = p.split(/[\\/]/).pop() ?? fileName;
  if (isTauri) noteRecent(fileName, p);
  ed.dirty = false;
  updateTitle();
  toast("Saved");
}

const base = () => fileName.replace(/\.mechdraw$/, "");

/** Does the canvas hold anything worth keeping? */
const hasDrawing = () => !!(slotWork || ed.doc.atoms.length || ed.doc.texts.length || ed.doc.arrows.length || ed.doc.curves.length || ed.doc.arcs.length);

/**
 * Before quitting with unsaved work: "Save changes?" with Save, Don't Save and Cancel.
 * Resolves true when it's fine to go on (saved, discarded or nothing to save).
 */
function confirmUnsaved(why: "quit" | "close"): Promise<boolean> {
  if (!ed.dirty || !hasDrawing()) return Promise.resolve(true);
  return new Promise((resolve) => {
    const dlg = document.createElement("dialog");
    dlg.className = "unsaved";
    dlg.innerHTML = `<h2>Save changes to “${esc(base())}” before ${why === "quit" ? "quitting" : "closing"}?</h2>
      <p class="hint">Your drawing has changes that aren't saved. If you don't save, they'll be lost.</p>
      <div class="actions"><button data-a="discard">Don't Save</button><span style="flex:1"></span><button data-a="cancel">Cancel</button><button data-a="save" class="primary">Save…</button></div>`;
    document.body.appendChild(dlg);
    const done = (v: boolean) => { dlg.close(); dlg.remove(); resolve(v); };
    dlg.addEventListener("cancel", (e) => { e.preventDefault(); done(false); });
    dlg.querySelectorAll<HTMLButtonElement>("button").forEach((b) => b.addEventListener("click", async () => {
      const a = b.dataset.a;
      if (a === "cancel") return done(false);
      if (a === "discard") return done(true);
      await saveDoc(false);
      done(!ed.dirty); // still dirty: the save dialog was cancelled, so stay
    }));
    dlg.showModal();
    dlg.querySelector<HTMLButtonElement>('[data-a="save"]')!.focus();
  });
}

/** File › Quit: the same "Save changes?" question as Cmd+Q, then close the app. */
async function quitApp() {
  if (!isTauri) { toast("Close the browser tab to quit."); return; }
  if (!(await confirmUnsaved("quit"))) return;
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke("quit_now");
}

/** What an export shows: the selection when something is selected, otherwise the whole drawing. */
function exportDoc() {
  return ed.hasSelection ? ed.selectionDoc() : wholeDoc();
}
/** Names the export file after the drawing, plus "selection" when only part of it goes out. */
const exportBase = () => base() + (ed.hasSelection ? " (selection)" : "");

async function exportSVG() {
  const doc = exportDoc(), figure = toSVG(doc);
  await saveFile(exportBase() + ".svg", editableFigures() ? intoSVG(figure, doc) : figure, [{ name: "SVG image", extensions: ["svg"] }]);
}

async function exportPDF() {
  try {
    const doc = exportDoc();
    const pdf = await svgToPDF(toSVG(doc), base(), editableFigures() ? drawingText(doc) : undefined);
    await saveFile(exportBase() + ".pdf", pdf, [{ name: "PDF document", extensions: ["pdf"] }]);
  } catch (err) {
    toast("PDF export failed: " + (err as Error).message, 5000);
  }
}

async function exportCDXML() {
  const doc = exportDoc();
  if (doc.arrows.some((a) => a.shape === "image")) toast("Pictures aren't included in the ChemDraw file", 4500);
  await saveFile(exportBase() + ".cdxml", writeCDXML(doc), [{ name: "ChemDraw XML", extensions: ["cdxml"] }]);
}

async function exportRaster(kind: "png" | "tiff") {
  const name = kind === "png" ? "PNG" : "TIFF";
  const res = await dialog(
    `<h2>Export ${name}</h2>
     <div class="grid">
       <label>Resolution<select name="dpi">${[300, 600, 1200].map((d) => `<option${d === pngOpts.dpi ? " selected" : ""}>${d}</option>`).join("")}</select></label>
       <label>Transparent background<input type="checkbox" name="tr"${pngOpts.tr ? " checked" : ""}></label>
     </div>
     <div class="actions"><button value="">Cancel</button><button value="ok" class="primary">Export</button></div>`,
    (d) => d.addEventListener("close", () => (pngOpts = { dpi: Number(d.querySelector<HTMLSelectElement>("[name=dpi]")!.value), tr: d.querySelector<HTMLInputElement>("[name=tr]")!.checked })),
  );
  if (res !== "ok") return;
  try {
    const doc = exportDoc(), svg = toSVG(doc);
    const png = async () => { const b = await svgToPNG(svg, pngOpts.dpi, pngOpts.tr); return editableFigures() ? intoPNG(b, doc) : b; };
    const data = kind === "png" ? await png() : await svgToTIFF(svg, pngOpts.dpi, pngOpts.tr);
    await saveFile(`${exportBase()}.${kind === "png" ? "png" : "tif"}`, data, [{ name: `${name} image`, extensions: kind === "png" ? ["png"] : ["tif", "tiff"] }]);
  } catch (err) {
    toast(`${name} export failed: ` + (err as Error).message, 5000);
  }
}
let pngOpts = { dpi: 600, tr: false };

async function exportChem(kind: "mol" | "sdf" | "smi") {
  const ids = ed.hasSelection ? ed.selectedAtomIds() : undefined;
  try {
    const c = await chem();
    if (kind === "smi") {
      const s = await c.smilesOf(ed.doc, ids);
      await navigator.clipboard.writeText(s).catch(() => {});
      await dialog(`<h2>SMILES</h2><textarea rows="3" readonly>${esc(s)}</textarea><p style="color:var(--muted)">Copied to the clipboard.</p><div class="actions"><button value="save">Save .smi…</button><button value="ok" class="primary">OK</button></div>`).then((r) => {
        if (r === "save") saveFile(base() + ".smi", s + "\n", [{ name: "SMILES", extensions: ["smi"] }]);
      });
    } else if (kind === "mol") {
      await saveFile(base() + ".mol", await c.molfileOf(ed.doc, ids), [{ name: "MDL molfile", extensions: ["mol"] }]);
    } else {
      await saveFile(base() + ".sdf", await c.sdfOf(ed.doc, ids), [{ name: "SDF", extensions: ["sdf"] }]);
    }
  } catch (err) {
    toast("Export failed: " + (err as Error).message, 5000);
  }
}

// ---------------------------------------------------------------- clipboard

/** What the system clipboard holds after our own copy: a figure (no text), or this text when a figure couldn't be put there. */
let copiedText: string | null = null, copying = false, copyFailed = false;

/** Copy for pasting in mechdraw, and as a picture for other apps. With nothing selected, the whole drawing as a picture. */
function copy() {
  const all = !ed.hasSelection;
  if (all && !hasDrawing()) return;
  if (!all) ed.copy();
  const part = exportDoc(), ids = ed.selectedAtomIds();
  copying = true;
  copyFailed = false;
  copiedText = null;
  copyFigure(toSVG(part))
    .then(() => { if (all) toast("Copied the whole drawing as a picture"); })
    .catch(async () => {
      // no pictures on this clipboard: SMILES is better than nothing
      const s = ids.size ? await (await chem()).smilesOf(part, new Set(part.atoms.map((a) => a.id))) : "";
      if (!s) throw new Error();
      await navigator.clipboard.writeText(s);
      copiedText = s;
    })
    .catch(() => { copyFailed = true; if (all) toast("Couldn't copy the drawing. Use File → Export instead."); })
    .finally(() => (copying = false));
}

/** SMILES of the selection (or of everything) as text, for databases and other chemistry programs. */
async function copySmiles() {
  try {
    const s = await (await chem()).smilesOf(ed.doc, ed.hasSelection ? ed.selectedAtomIds() : undefined);
    if (!s) return toast("Draw or select a molecule first");
    await navigator.clipboard.writeText(s);
    toast("SMILES copied");
  } catch { toast("RDKit could not interpret this structure (see Structure → Check)"); }
}

async function paste() {
  const text = await readClipboardText();
  if (!text.trim() && !copying && !copyFailed) {
    // a picture: our own figure comes back as the drawing it was, any other is placed as a picture
    const pic = await readClipboardPicture();
    const drawing = pic && drawingIn(pic.bytes);
    if (drawing) return void ed.insertDoc(parseDrawing(drawing), 1, 1);
    if (pic && !pic.own) {
      try { return await placePicture(await bytesToPicture(pic.bytes)); } catch { /* not a picture we can show */ }
    }
  }
  if (text && text.includes("<CDXML")) {
    const d = readCDXML(text, ed.doc.style);
    ed.history.push(ed.doc);
    const map = new Map<number, number>();
    const ids: number[] = [];
    for (const a of d.atoms) { const id = newId(ed.doc); map.set(a.id, id); ids.push(id); ed.doc.atoms.push({ ...a, id }); }
    for (const b of d.bonds) ed.doc.bonds.push({ ...b, id: newId(ed.doc), a: map.get(b.a)!, b: map.get(b.b)! });
    ed.afterDocChange();
    ed.selectAtoms(ids);
    return;
  }
  if (text) {
    const { isScript } = await import("./mechanism/script");
    if (isScript(text)) return void drawScript(text);
  }
  // text there came from another app after our own copy, unless that copy put it there (or couldn't put anything)
  const ours = !text.trim() || text === copiedText || copying || copyFailed;
  if (ours && ed.paste()) return;
  if (text.trim()) await insertChemText(text);
}

// ---------------------------------------------------------------- keyboard

window.addEventListener("keydown", (e) => {
  if (isTyping(e) || document.querySelector("dialog[open]")) return;
  const mod = e.metaKey || e.ctrlKey;
  const k = e.key.toLowerCase();
  if (mod) {
    const map: Record<string, () => void> = {
      z: () => (e.shiftKey ? ed.redo() : ed.undo()), y: () => ed.redo(), a: () => ed.selectAll(),
      c: copy, x: () => { copy(); ed.deleteSelection(); }, v: () => void paste(),
      s: () => void saveDoc(e.shiftKey), o: () => void openDoc(), n: () => (e.shiftKey ? void newDoc() : welcome()), i: () => void importText(), q: () => void quitApp(),
      "0": () => ed.fitView(), "=": () => ed.setZoom(ed.zoom * 1.25), "-": () => ed.setZoom(ed.zoom / 1.25),
      d: () => { ed.copy(); ed.paste(); },
      m: () => { if (e.shiftKey) void mechanismDialog(); },
      k: () => void (e.shiftKey ? cleanUp() : checkStructure()),
      l: () => void structureToName(),
      "3": () => void show3DSelection(),
      enter: () => void drawNextStep(),
    };
    if (map[k]) { e.preventDefault(); map[k](); }
    return;
  }
  if (ed.hoverKey(e.key.length === 1 ? (e.shiftKey && e.key === "+" ? "+" : k) : e.key)) {
    e.preventDefault();
    return;
  }
  if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); ed.deleteSelection(); return; }
  if (e.key === "Escape") { ed.clearSelection(); ed.setTool({ kind: "select" }); return; }
  const step = e.shiftKey ? 0.5 : 0.05;
  const arrows: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
  if (arrows[e.key] && ed.hasSelection) { e.preventDefault(); ed.nudge(...arrows[e.key]); return; }
  const tools: Record<string, Tool> = {
    v: { kind: "select" }, l: { kind: "select", lasso: true }, y: { kind: "tilt3d" }, e: { kind: "erase" }, t: { kind: "text" }, "1": { kind: "bond", order: 1, style: "plain" },
    "2": { kind: "bond", order: 2, style: "plain" }, "3": { kind: "bond", order: 3, style: "plain" },
    w: { kind: "bond", order: 1, style: "wedge" }, h: { kind: "bond", order: 1, style: "hash" },
    c: { kind: "chain" }, r: { kind: "ring", n: 6, aromatic: true }, a: { kind: "arrow", type: "reaction" },
  };
  if (tools[k]) ed.setTool(tools[k]);
});

// ---------------------------------------------------------------- wiring

function updateTitle() {
  void setWindowTitle(`${ed.dirty ? "• " : ""}${fileName} — mechdraw`);
  const d = document.querySelector("#titlebar .docname");
  if (d) d.innerHTML = `${esc(fileName.replace(/\.mechdraw$/, ""))}${ed.dirty ? `<i class="dot" title="Edited"></i>` : ""}`;
}

let autosaveTimer = 0;
/** Keep the session for File ▸ Reopen last session. When the pictures don't fit in the store, the rest is kept. */
function autosave() {
  const doc = wholeDoc(), put = (d: Doc) => localStorage.setItem(AUTOSAVE_KEY, JSON.stringify({ fileName, filePath, doc: d }));
  try { put(packPictures(doc)); } catch {
    try { put(doc); } catch { localStorage.removeItem(AUTOSAVE_KEY); }
  }
}
let chemTimer = 0, docVersion = 0;
/** After each change, let RDKit look for what valence counting misses (e.g. rings that can't be kekulised). */
function scheduleChemCheck() {
  clearTimeout(chemTimer);
  const v = ++docVersion;
  chemTimer = window.setTimeout(async () => {
    const doc = ed.doc;
    if (doc.stereo) void refreshStereo(doc, v);
    try {
      const { chemProblems } = await chem();
      const found = await chemProblems(doc);
      if (v !== docVersion) return; // changed meanwhile
      const same = found.size === ed.chemIssues.size && [...found].every(([k, v]) => ed.chemIssues.get(k) === v);
      if (!same) ed.setChemIssues(found);
    } catch { /* RDKit not ready */ }
  }, 350);
}

ed.onChange = (what) => {
  if (what === "doc") scheduleChemCheck();
  if (what === "view" || what === "doc") styleCaptionEditor();
  if (what === "doc") {
    if (slotWork) renderSlotBar();
    if (ed.stepMarks.length) scheduleStepCheck();
    renderTopbar();
    updateTitle();
    clearTimeout(autosaveTimer);
    autosaveTimer = window.setTimeout(autosave, 400);
  }
  if (what === "doc" || what === "sel") renderPanel();
  if (what === "tool") renderTools();
  $("#problems").textContent = ed.problems.size ? `⚠ ${ed.problems.size} atom${ed.problems.size > 1 ? "s" : ""} to check (hover for why)` : "";
  $("#zoom").textContent = `${Math.round((ed.zoom / 2.5) * 100)}%`;
};
ed.onContextMenu = contextMenu;
ed.onEditLabel = editLabel;
ed.onEditText = editText;
ed.onEditArrow = editConditions;
ed.onEditArc = editArcText;
ed.status = (m) => ($("#status").textContent = m);
$("#problems").addEventListener("click", () => ed.selectAtoms(ed.problems.keys()));

window.addEventListener("beforeunload", (e) => {
  if (ed.dirty && !isTauri) e.preventDefault();
});

// every launch starts with a blank drawing; the last session stays available under File ▸ Reopen last session
const AUTOSAVE_KEY = "mechdraw.autosave";
const lastSession = localStorage.getItem(AUTOSAVE_KEY);
if (lastSession) {
  // moved rather than copied: two sessions with pictures may not fit side by side
  localStorage.removeItem(AUTOSAVE_KEY);
  try { localStorage.setItem(AUTOSAVE_KEY + ".previous", lastSession); } catch { localStorage.removeItem(AUTOSAVE_KEY + ".previous"); }
}

async function reopenLastSession() {
  try {
    const saved = JSON.parse(localStorage.getItem(AUTOSAVE_KEY + ".previous") || "null");
    if (!saved?.doc) return toast("There is no earlier session to reopen");
    if (!(await confirmUnsaved("close"))) return;
    ed.setDoc(unpackPictures({ ...emptyDoc(), ...saved.doc }));
    fileName = saved.fileName ?? fileName;
    filePath = saved.filePath;
    ed.fitView();
    updateTitle();
  } catch {
    toast("The last session could not be read");
  }
}
applyAppearance();
if (isTauri && IS_MAC) document.body.classList.add("mac-app");
renderTopbar();
renderTools();
const edge = panelEdge($("#panel"));
renderPanel();
requestAnimationFrame(() => ed.fitView());
if (!new URLSearchParams(location.search).has("nowelcome") && !localStorage.getItem("mechdraw.noWelcome")) welcome();
updateTitle();
ed.onChange("view");
// warm up RDKit in the background so the first export is instant
setTimeout(() => void chem().then((c) => c.rdkit()), 500);

// files double-clicked in Finder, Explorer or a Linux file manager
if (isTauri) {
  void (async () => {
    const { invoke } = await import("@tauri-apps/api/core");
    const { listen } = await import("@tauri-apps/api/event");
    const openPaths = async (paths: string[]) => {
      const p = paths[paths.length - 1];
      if (!p) return;
      try { await openOpened(await readPath(p)); } catch (err) { toast(`Could not open the file: ${(err as Error).message}`, 6000); }
    };
    await listen<string[]>("open-files", (e) => void openPaths(e.payload));
    // quitting (Cmd+Q, Quit, the close button): ask about unsaved work first
    let asking = false;
    await listen("quit-requested", async () => {
      if (asking) return;
      asking = true;
      try {
        if (await confirmUnsaved("quit")) await invoke("quit_now");
      } finally {
        asking = false;
      }
    });
    await openPaths(await invoke<string[]>("take_pending_files"));
  })();
}

// exposed for scripting and tests
(window as any).mechdraw = { editor: ed, chem, confirmUnsaved };
