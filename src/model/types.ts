// The document model. Coordinates are in bond-length units (one standard bond = 1.0), y pointing down,
// so switching drawing style (bond length in points) rescales the whole figure at once.

export type BondOrder = 1 | 2 | 3 | 1.5 | 0;
/** Stereo / display variant of a bond. */
export type BondStyle = "plain" | "wedge" | "hash" | "wavy" | "bold" | "dative" | "hbond" | "dashed";
/** Which side the second line of a double bond goes: auto picks the ring interior or the busier side. */
export type DoublePos = "auto" | "left" | "right" | "center";

export interface Atom {
  id: number;
  x: number;
  y: number;
  /** Element symbol, or "*" for a pure text label (residue names, "(...)", R groups). */
  el: string;
  charge?: number;
  /** The charge is shown by a sign inside its ring (delocalised), not next to the atom. */
  hideCharge?: boolean;
  /** Number of unpaired electrons (1 = radical dot). */
  radical?: number;
  isotope?: number;
  /** Explicit hydrogen count; undefined means "work it out from valence". */
  hCount?: number;
  /** Lone pairs drawn as dot pairs. */
  lonePairs?: number;
  /** Text shown instead of the element (abbreviations such as CO2Me, or free labels such as Ser_nuc). */
  label?: string;
  /** Skip valence checks for this atom (fragments, transition states). */
  noCheck?: boolean;
  color?: string;
  /** Size multiplier for the label (set when a selection is scaled "as a picture"). */
  s?: number;
  /** Label font size in points (default: the style's label size). */
  fs?: number;
  /** Whole-label bold / italic / underline (residue names, text labels). */
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  /** Atom-name tag drawn small next to the atom (C1, O1, Nε). */
  tag?: string;
  /** Drawn as a wavy "rest of the molecule" stub (protein backbone) instead of a label. */
  stub?: boolean;
}

export interface Bond {
  id: number;
  a: number;
  b: number;
  order: BondOrder;
  style: BondStyle;
  dbl?: DoublePos;
  color?: string;
  /** Line width multiplier. */
  s?: number;
}

export interface TextBox {
  id: number;
  x: number;
  y: number;
  /** Text with light markup: _sub, _{sub}, ^sup, ^{sup}, **bold**, *italic*, __underline__. Newlines allowed. */
  text: string;
  size?: number;
  color?: string;
  align?: "left" | "center" | "right";
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  /** Typeface: the drawing style's sans font (default), a serif (Times) or a monospace (Courier). */
  font?: "sans" | "serif" | "mono";
  /** Background shape behind the text (e.g. a grey pill for "TURN-OVER"). */
  box?: "pill" | "rect";
  fill?: string;
  /** A compound number: its text is worked out from the order of the numbers on the page. */
  cpd?: CompoundRef;
}

/** Which compound a number stands for. Numbers with the same `n` share a number; `v` tells 2a from 2b. */
export interface CompoundRef {
  n: number;
  v?: number;
  /** An atom of the numbered molecule: the number moves and goes with it. */
  atom?: number;
  /** What is written around the number, with "#" where it goes, e.g. "**#** (92%)". */
  fmt: string;
}

export interface Arrow {
  id: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  kind: "reaction" | "equilibrium" | "resonance" | "retro" | "line" | "noreaction" | "unequal" | "dipole" | "half" | "bent" | "fork" | "shape";
  color?: string;
  /** Overall size (line width and head) as a multiple of the style's arrow. */
  s?: number;
  /** Line thickness as a multiple of the style's (on top of s). */
  w?: number;
  dash?: boolean;
  /** Which ends carry a head (reaction-type arrows); default "end". */
  heads?: "end" | "start" | "both" | "none";
  /** Head look: filled (default), open (two lines) or half (one barb). */
  hs?: "full" | "open" | "half";
  /** Bent arrows: how far the corner sits from the straight line, as a fraction of its length. Forked arrows: how far each head does. */
  bend?: number;
  /** kind "shape": a drawing in the box (x1,y1)-(x2,y2), e.g. "rect", "br-both", "sym-plus", "orb-p". */
  shape?: string;
  /** Text on a shape: the repeat count of polymer brackets ("n", "3"). */
  text?: string;
  /** Reaction conditions beside the arrow, in TextBox markup: reagents above, solvent and temperature below. */
  above?: string;
  below?: string;
  /** shape "pocket": its outline as points in the unit square of the box, and its fill. */
  pts?: [number, number][];
  fill?: string;
  /** shape "profile": the energy diagram drawn in the box. */
  profile?: Profile;
  /** Font size of the conditions in points (default: the style's caption size). */
  ts?: number;
  /** shape "image": which picture (see model/pictures), how opaque, and whether clicks go through it. */
  pic?: string;
  opacity?: number;
  lock?: boolean;
  /** A side branch for a molecule that joins (in) or leaves (out) the step, e.g. H₂O in, EtOH out. */
  side?: SideBranch;
  /** Put the branches on the other side of the arrow. */
  sideFlip?: boolean;
}

/** An energy diagram: one or more paths through states at relative energies. null leaves a place empty. */
export interface Profile {
  paths: { name?: string; color?: string; states: ({ name: string; g: number; value?: string } | null)[] }[];
  /** Label of the energy axis; no axis without it. */
  axis?: string;
  /** One smooth line instead of bars with dashed connectors. */
  smooth?: boolean;
}

export type SideBranch = "in" | "out" | "both";

/** What a curved arrow starts or ends on; arrows on atoms and bonds follow them when moved. */
export type Anchor =
  /** `h`: on the H of the atom's label (the O–H electrons of "OH") or not (its lone pair); absent = worked out. */
  | { kind: "atom"; id: number; h?: boolean }
  | { kind: "bond"; id: number }
  /** Halfway between two atoms that are not bonded: the bond about to form. */
  | { kind: "gap"; a: number; b: number }
  | { kind: "point"; x: number; y: number };

/** Electron-pushing arrow: a curve from an electron source to where the electrons go. */
export interface CurvedArrow {
  id: number;
  from: Anchor;
  to: Anchor;
  /** Control point, as an offset from the midpoint of the two ends (bond units). */
  cx: number;
  cy: number;
  /** full = electron pair, half = one electron (fishhook). */
  head: "full" | "half";
  color?: string;
  s?: number;
}

/** A thick arc of a catalytic cycle, centred at (x, y), angles in radians, clockwise from +x, going clockwise from a0 to a1. */
export interface Arc {
  id: number;
  x: number;
  y: number;
  r: number;
  a0: number;
  a1: number;
  color?: string;
  /** Line width in points (defaults to 3 × the arrow width). */
  w?: number;
  head?: boolean;
  /** The arrow points the other way, from a1 back to a0. */
  rev?: boolean;
  /** A reversible step: two opposite half-headed lines, the reverse one shorter when "unequal". */
  eq?: "even" | "unequal";
  /** The step's name, in TextBox markup: outside the circle, inside it, or as a tag on the line (SET, HAT). */
  text?: string;
  textAt?: "in" | "on";
  textFill?: string;
  /** Font size of the text in points (default: the style's caption size). */
  ts?: number;
  /** A molecule joining (in) or leaving (out) the cycle at this step, drawn as a branch; with both, on opposite faces of the arc. */
  side?: SideBranch;
  /** Swap the faces: in from inside the circle. */
  sideFlip?: boolean;
  /**
   * The space for the species at this arc's a0 end (where it starts, unless reversed): its size and how far before a0 its middle sits.
   * Lengths are fractions of the radius, so it follows the cycle when that is moved or resized.
   */
  slot?: { w: number; h: number; back: number };
}

/** Shading inside a ring (atom ids in ring order). */
/**
 * Delocalised electrons drawn inside a ring: a circle (benzene), a dashed circle, or a dashed arc over
 * part of the ring (N–C–N of an imidazolium, e.g. protonated His), with an optional charge sign.
 */
export interface RingMark {
  id: number;
  atoms: number[];
  dashed?: boolean;
  /** Ring atoms the arc spans, in ring order; absent = the whole ring (a closed circle). */
  span?: number[];
  /** "+", "−" or "δ+" drawn in the ring. */
  sign?: string;
  /** The ring atom that carries the charge the sign stands for (its own charge is then hidden). */
  chargeAtom?: number;
  /** That atom had the charge before the mark, so it keeps it when the mark goes. */
  ownCharge?: boolean;
  color?: string;
}

export interface RingFill {
  id: number;
  atoms: number[];
  color: string;
  /** 0–1; defaults to 0.3 for flat fills. */
  opacity?: number;
  /** Radial shading from the centre of the ring, darker towards the bonds. */
  gradient?: boolean;
}

/** A soft halo behind a set of atoms and bonds (a highlighted substructure). */
export interface Highlight {
  id: number;
  atoms: number[];
  bonds: number[];
  color: string;
  opacity?: number;
}

export interface StyleSpec {
  name: string;
  /** Bond length in points. */
  bondLength: number;
  lineWidth: number;
  boldWidth: number;
  /** Double bond spacing as a fraction of bond length. */
  bondSpacing: number;
  hashSpacing: number;
  /** Width of the wide end of a wedge, in points. */
  wedgeWidth: number;
  /** Gap between a bond end and an atom label, in points. */
  labelMargin: number;
  font: string;
  fontSize: number;
  captionSize: number;
  arrowWidth: number;
  arrowHead: number;
  colorHetero: boolean;
  /** Hand-sketched look: random jitter applied to strokes (0 = off). */
  sketch: number;
}

/** A molecule shown in 3D in place of its 2D drawing. */
export interface Model3D {
  id: number;
  /** The drawn atoms this model stands in for (hidden while it is shown). */
  atoms: number[];
  /** 3D atoms in bond-length units, centred on 0, y up; src = the drawn atom it came from. */
  pts: { el: string; x: number; y: number; z: number; src?: number; parent?: number }[];
  /** [i, j, order] into pts. */
  bonds: [number, number, number][];
  /** Rotation (row-major 3×3) applied to pts. */
  rot: number[];
  style?: "ball" | "stick" | "space" | "wire";
  hydrogens?: "all" | "polar" | "none";
  /** 0–1: how much far atoms fade (default 0.35). */
  fade?: number;
}

export interface StereoLabels {
  atoms: [number, string][];
  bonds: [number, string][];
}

export interface Doc {
  version: 1;
  atoms: Atom[];
  bonds: Bond[];
  texts: TextBox[];
  arrows: Arrow[];
  curves: CurvedArrow[];
  arcs: Arc[];
  fills?: RingFill[];
  rings?: RingMark[];
  highlights?: Highlight[];
  models?: Model3D[];
  /** Stereo labels to draw, by atom and bond id: "R", "S", "E", "Z", or "?" when undefined. Absent = not shown. */
  stereo?: StereoLabels;
  /** The number the first numbered compound gets (default 1). */
  firstCpd?: number;
  /** Pictures as data URIs, by key. Only in saved files; in memory they live in model/pictures. */
  pictures?: Record<string, string>;
  style: StyleSpec;
  /** Column width preview in points (0 = none). */
  column: number;
  nextId: number;
}

export type ItemRef =
  | { kind: "atom"; id: number }
  | { kind: "bond"; id: number }
  | { kind: "text"; id: number }
  | { kind: "arrow"; id: number }
  | { kind: "curve"; id: number }
  | { kind: "arc"; id: number };

export const HALO_COLOURS = ["#FFD000", "#7FD3FF", "#9BE38B", "#FF9C9C", "#D4A8FF", "#FFB866"];
