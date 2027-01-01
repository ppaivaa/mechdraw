import type { Arc, Arrow, Atom, Bond, CurvedArrow, Doc, TextBox } from "../model/types";
import { Index } from "../model/doc";
import { atomicNumber } from "../model/elements";
import { parseMarkup, type Span } from "../chem/labels";
import { arrowConditions, atomSpans, hasLabel, labelBoxes, labelDir, onWhite, textBoxBounds } from "../render/svg";
import { curveGeom, type LabelBox } from "../render/curves";
import { arcBranches, arrowBranches, branchStroke } from "../render/branches";
import { measure } from "../render/text";

// Writes ChemDraw CDXML. Coordinates are points (bond units × the style's bond length), y down,
// the same as ChemDraw. Molecules become fragments, labels keep their sub/superscripts, colours go
// into a colour table, straight arrows become <arrow>, and electron-pushing arrows and cycle arcs
// become Bézier <curve> objects with arrowheads, which ChemDraw opens as editable curved arrows.

const FONT_ID = 3;
const FACE = { n: 0, sub: 32, sup: 64 } as const;

class Writer {
  out: string[] = [];
  id = 1000;
  colors: string[] = [];
  constructor(readonly doc: Doc) {}
  get L() {
    return this.doc.style.bondLength;
  }
  next() {
    return ++this.id;
  }
  /** CDXML colour index: 0 black by default, table entries start at 2 (white, black, then ours). */
  color(c: string | undefined): string {
    if (!c) return "";
    const hex = normHex(c);
    if (!hex || hex === "#000000") return "";
    let i = this.colors.indexOf(hex);
    if (i < 0) i = this.colors.push(hex) - 1;
    return ` color="${i + 4}"`;
  }
  p(x: number, y: number) {
    return `${f(x * this.L)} ${f(y * this.L)}`;
  }
}

const f = (v: number) => (Math.round(v * 100) / 100).toString();
const c4 = (h: string, i: number) => (Math.round((parseInt(h.slice(i, i + 2), 16) / 255) * 10000) / 10000).toString();
const xmlEsc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function normHex(c: string): string | null {
  let m = /^#([0-9a-f]{6})$/i.exec(c);
  if (m) return "#" + m[1].toUpperCase();
  m = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(c);
  if (m) return ("#" + m[1] + m[1] + m[2] + m[2] + m[3] + m[3]).toUpperCase();
  m = /^rgba?\((\d+),\s*(\d+),\s*(\d+)/i.exec(c);
  if (m) return "#" + [m[1], m[2], m[3]].map((v) => Number(v).toString(16).padStart(2, "0")).join("").toUpperCase();
  return null;
}

function runs(spans: Span[], size: number, w: Writer, color?: string, bold = false, italic = false, underline = false): string {
  return spans
    .map((s) => `<s font="${FONT_ID}" size="${f(size)}" face="${FACE[s.kind] | (s.bold || bold ? 1 : 0) | (s.italic || italic ? 2 : 0) | (s.underline || underline ? 4 : 0)}"${w.color(color)}>${xmlEsc(s.text.replace(/−/g, "-"))}</s>`)
    .join("");
}

function writeAtom(w: Writer, idx: Index, a: Atom, nodeId: number) {
  const st = w.doc.style;
  const attrs: string[] = [`id="${nodeId}"`, `p="${w.p(a.x, a.y)}"`];
  const isLabel = a.el === "*" || a.stub;
  if (isLabel) attrs.push(`NodeType="Unspecified"`);
  else if (a.el !== "C") attrs.push(`Element="${atomicNumber(a.el)}"`);
  if (a.charge) attrs.push(`Charge="${a.charge}"`);
  if (a.isotope) attrs.push(`Isotope="${a.isotope}"`);
  if (a.radical) attrs.push(`Radical="${a.radical === 1 ? "Doublet" : "Triplet"}"`);
  if (a.hCount !== undefined && !isLabel) attrs.push(`NumHydrogens="${a.hCount}"`);
  let inner = "";
  if (hasLabel(idx, a) || a.stub) {
    const { spans, anchor } = a.stub ? { spans: parseMarkup(a.label ?? "R", false), anchor: 0 } : atomSpans(idx, a);
    const size = (a.fs ?? st.fontSize) * (a.s ?? 1);
    const right = labelDir(idx, a) < 0 && anchor > 0;
    // ChemDraw puts a label's text origin at the baseline-left of the atom's own symbol
    const symW = measure(spans[anchor]?.text.slice(0, 1) ?? "C", size, st.font);
    const tx = a.x * w.L - symW / 2, ty = a.y * w.L + size * 0.35;
    inner = `<t p="${f(tx)} ${f(ty)}" LabelJustification="${right ? "Right" : "Left"}"${right ? ' LabelAlignment="Right"' : ""}>${runs(spans, size, w, a.color, a.bold, a.italic, a.underline)}</t>`;
  }
  return `<n ${attrs.join(" ")}${w.color(a.color)}${inner ? `>${inner}</n>` : "/>"}`;
}

function writeBond(w: Writer, b: Bond, ids: Map<number, number>) {
  const attrs = [`id="${w.next()}"`, `B="${ids.get(b.a)}"`, `E="${ids.get(b.b)}"`];
  if (b.style === "hbond") attrs.push(`Order="hydrogen"`);
  else if (b.style === "dative") attrs.push(`Order="dative"`);
  else if (b.order !== 1) attrs.push(`Order="${b.order === 0 ? "0.5" : b.order}"`);
  const disp: Record<string, string> = { wedge: "WedgeBegin", hash: "WedgedHashBegin", wavy: "Wavy", bold: "Bold", dashed: "Dash" };
  if (disp[b.style]) attrs.push(`Display="${disp[b.style]}"`);
  if (b.order === 2 || b.order === 1.5) {
    if (b.dbl === "center") attrs.push(`DoublePosition="Center"`);
    else if (b.dbl === "left") attrs.push(`DoublePosition="Left"`);
    else if (b.dbl === "right") attrs.push(`DoublePosition="Right"`);
  }
  return `<b ${attrs.join(" ")}${w.color(b.color)}/>`;
}

function writeText(w: Writer, t: TextBox) {
  const st = w.doc.style;
  const size = t.size ?? st.captionSize;
  const lines = t.text.split("\n");
  const parts: string[] = [];
  if (t.box) {
    const b = textBoxBounds(w.doc, t);
    const padX = size * 0.5, padY = size * 0.25;
    parts.push(rectCurve(w, b.x0 - padX, b.y0 - padY, b.x1 + padX, b.y1 + padY, t.box === "pill" ? (b.y1 - b.y0 + 2 * padY) / 2 : size * 0.15, t.fill ?? "#D9D9D9"));
  }
  const spans = lines.flatMap((ln, i) => {
    const s = parseMarkup(ln, false);
    if (i < lines.length - 1) s.push({ text: "\n", kind: "n" });
    return s;
  });
  const just = t.align === "center" ? "Center" : t.align === "right" ? "Right" : "Left";
  const bb = textBoxBounds(w.doc, t);
  parts.push(
    `<t id="${w.next()}" p="${f(t.x * w.L)} ${f(t.y * w.L + size * 0.35)}" BoundingBox="${f(bb.x0)} ${f(bb.y0)} ${f(bb.x1)} ${f(bb.y1)}" Justification="${just}" CaptionJustification="${just}" LineHeight="auto">${runs(spans, size, w, t.color, t.bold, t.italic, t.underline)}</t>`,
  );
  return parts.join("");
}

/** Reaction conditions as captions above and below the arrow. */
function writeConditions(w: Writer, a: Arrow) {
  return arrowConditions(w.doc, a).map((b) =>
    writeText(w, { id: 0, x: (b.align === "left" ? b.x0 : b.align === "right" ? b.x1 : (b.x0 + b.x1) / 2) / w.L, y: (b.y0 + b.size * 0.6) / w.L, text: b.text, size: b.size, align: b.align }));
}

/** A filled rounded rectangle as a closed Bézier curve (background pill behind a caption). */
function rectCurve(w: Writer, x0: number, y0: number, x1: number, y1: number, r: number, fill: string) {
  r = Math.min(r, (x1 - x0) / 2, (y1 - y0) / 2);
  const k = 0.5523 * r;
  // anchors with their in/out handles, clockwise from the top-left corner's end
  const pts: [number, number][][] = [
    [[x0 + r - k, y0], [x0 + r, y0], [x0 + r, y0]],
    [[x1 - r, y0], [x1 - r, y0], [x1 - r + k, y0]],
    [[x1, y0 + r - k], [x1, y0 + r], [x1, y0 + r]],
    [[x1, y1 - r], [x1, y1 - r], [x1, y1 - r + k]],
    [[x1 - r + k, y1], [x1 - r, y1], [x1 - r, y1]],
    [[x0 + r, y1], [x0 + r, y1], [x0 + r - k, y1]],
    [[x0, y1 - r + k], [x0, y1 - r], [x0, y1 - r]],
    [[x0, y0 + r], [x0, y0 + r], [x0, y0 + r - k]],
  ];
  const cp = pts.flat().map(([x, y]) => `${f(x)} ${f(y)}`).join(" ");
  return `<curve id="${w.next()}" Closed="yes" FillType="Solid" LineType="None"${w.color(fill) || ' color="2"'} CurvePoints="${cp}" Z="1"/>`;
}

const HEAD = `ArrowheadType="Solid" HeadSize="1000" ArrowheadCenterSize="875" ArrowheadWidth="250"`;

/** Shapes as ChemDraw graphics (rectangles, brackets, symbols, orbitals). */
const CDX_GRAPHIC: Record<string, string> = {
  rect: `GraphicType="Rectangle"`, "rect-dash": `GraphicType="Rectangle" RectangleType="Dashed"`, "rect-fill": `GraphicType="Rectangle" RectangleType="Filled"`,
  rrect: `GraphicType="Rectangle" RectangleType="RoundEdge"`, "rrect-dash": `GraphicType="Rectangle" RectangleType="RoundEdge Dashed"`, "rrect-fill": `GraphicType="Rectangle" RectangleType="RoundEdge Filled"`,
  square: `GraphicType="Rectangle"`,
  "br-both": `GraphicType="Bracket" BracketType="SquarePair"`, "br-left": `GraphicType="Bracket" BracketType="Square"`, "br-right": `GraphicType="Bracket" BracketType="Square"`,
  "par-both": `GraphicType="Bracket" BracketType="RoundPair"`, "par-left": `GraphicType="Bracket" BracketType="Round"`, "par-right": `GraphicType="Bracket" BracketType="Round"`,
  "brace-both": `GraphicType="Bracket" BracketType="CurlyPair"`, "brace-left": `GraphicType="Bracket" BracketType="Curly"`, "brace-right": `GraphicType="Bracket" BracketType="Curly"`,
  ts: `GraphicType="Bracket" BracketType="SquarePair"`,
  "sym-cplus": `GraphicType="Symbol" SymbolType="CirclePlus"`, "sym-cminus": `GraphicType="Symbol" SymbolType="CircleMinus"`,
  "sym-plus": `GraphicType="Symbol" SymbolType="Plus"`, "sym-minus": `GraphicType="Symbol" SymbolType="Minus"`,
  "sym-dot": `GraphicType="Symbol" SymbolType="Electron"`, "sym-lp": `GraphicType="Symbol" SymbolType="LonePair"`, "sym-lpbar": `GraphicType="Symbol" SymbolType="LonePairBar"`,
  "sym-radcat": `GraphicType="Symbol" SymbolType="RadicalCation"`, "sym-radan": `GraphicType="Symbol" SymbolType="RadicalAnion"`,
  "sym-dagger": `GraphicType="Symbol" SymbolType="Dagger"`, "sym-ddagger": `GraphicType="Symbol" SymbolType="DoubleDagger"`,
  "orb-s": `GraphicType="Orbital" OrbitalType="s"`, "orb-sigma": `GraphicType="Orbital" OrbitalType="oval"`, "orb-lobe": `GraphicType="Orbital" OrbitalType="lobe"`,
  "orb-p": `GraphicType="Orbital" OrbitalType="p"`, "orb-sp3": `GraphicType="Orbital" OrbitalType="hybridPlus"`, "orb-dxy": `GraphicType="Orbital" OrbitalType="dxy"`, "orb-dz2": `GraphicType="Orbital" OrbitalType="dz2Plus"`,
};

function writeArrow(w: Writer, a: Arrow) {
  if (a.kind === "shape") {
    const g = CDX_GRAPHIC[a.shape ?? ""];
    if (!g) return "";
    const box = `BoundingBox="${f(Math.max(a.x1, a.x2) * w.L)} ${f(Math.max(a.y1, a.y2) * w.L)} ${f(Math.min(a.x1, a.x2) * w.L)} ${f(Math.min(a.y1, a.y2) * w.L)}"`;
    return `<graphic id="${w.next()}" ${box} ${g}${w.color(a.color)}/>`;
  }
  const t = w.p(a.x1, a.y1), h = w.p(a.x2, a.y2);
  const box = `BoundingBox="${f(Math.min(a.x1, a.x2) * w.L)} ${f(Math.min(a.y1, a.y2) * w.L)} ${f(Math.max(a.x1, a.x2) * w.L)} ${f(Math.max(a.y1, a.y2) * w.L)}"`;
  const extra = [a.dash ? `LineType="Dashed"` : "", a.s && a.s !== 1 ? `LineWidth="${f(w.doc.style.arrowWidth * a.s)}"` : ""].filter(Boolean).join(" ");
  const both = a.heads === "both" ? ` ArrowheadTail="Full"` : "";
  const heads: Record<Exclude<Arrow["kind"], "shape">, string> = {
    reaction: `ArrowheadHead="Full"${both} ${HEAD}`,
    noreaction: `ArrowheadHead="Full" NoGo="Cross" ${HEAD}`,
    unequal: `ArrowheadHead="HalfLeft" ArrowheadTail="HalfLeft" ArrowShaftSpacing="${f(w.doc.style.arrowHead * 0.6)}" ${HEAD}`,
    dipole: `ArrowheadHead="Full" ${HEAD}`,
    half: `ArrowheadHead="HalfLeft" ${HEAD}`,
    bent: `ArrowheadHead="Full" ${HEAD}`,
    resonance: `ArrowheadHead="Full" ArrowheadTail="Full" ${HEAD}`,
    equilibrium: `ArrowheadHead="HalfLeft" ArrowheadTail="HalfLeft" ArrowShaftSpacing="${f(w.doc.style.arrowHead * 0.6)}" ${HEAD}`,
    retro: `ArrowheadHead="Full" ArrowheadType="Hollow" HeadSize="1000" ArrowheadCenterSize="875" ArrowheadWidth="250"`,
    line: `FillType="None"`,
  };
  return `<arrow id="${w.next()}" ${box} FillType="None" ${heads[a.kind as Exclude<Arrow["kind"], "shape">]} Head3D="${h} 0" Tail3D="${t} 0" ${extra}${w.color(a.color)}/>`.replace(/\s+\//, "/");
}

/** ChemDraw lists each anchor with its in and out handles: in0 A0 out0 in1 A1 out1 … */
function bezierAttrs(w: Writer, pts: { x: number; y: number }[]) {
  return pts.map((p) => w.p(p.x, p.y)).join(" ");
}

function writeCurve(w: Writer, idx: Index, k: CurvedArrow, boxes: Map<number, LabelBox>) {
  const g = curveGeom(idx, k, (id) => boxes.get(id));
  if (!g) return "";
  const cp = bezierAttrs(w, [g.p0, g.p0, g.c1, g.c2, g.p3, g.p3]);
  const lw = w.doc.style.arrowWidth * (k.s ?? 1);
  const head = k.head === "half" ? "HalfRight" : "Full";
  return `<curve id="${w.next()}" CurvePoints="${cp}" FillType="None" LineWidth="${f(lw)}" ArrowheadHead="${head}" ${HEAD}${w.color(k.color)}/>`;
}

/** The branches of an arrow or arc (reagent in, by-product out) as curves of their own. */
function writeBranches(w: Writer, a: Arc | Arrow) {
  const { w: lw } = branchStroke(w.doc.style, a), color = a.color ?? ("r" in a ? "#808080" : undefined);
  return ("r" in a ? arcBranches(a) : arrowBranches(a)).map((b) => {
    const [p, q] = b.kind === "in" ? [b.far, b.on] : [b.on, b.far];
    const third = (e: { x: number; y: number }) => ({ x: e.x + (2 / 3) * (b.ctrl.x - e.x), y: e.y + (2 / 3) * (b.ctrl.y - e.y) });
    return `<curve id="${w.next()}" CurvePoints="${bezierAttrs(w, [p, p, third(p), third(q), q, q])}" FillType="None" LineWidth="${f(lw)}"${b.kind === "out" ? ` ArrowheadHead="Full" ${HEAD}` : ""}${w.color(color)}/>`;
  });
}

/** A cycle arc as a Bézier curve made of segments of at most 90°. */
function writeArc(w: Writer, a: Arc) {
  const span = ((a.a1 - a.a0) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) || 2 * Math.PI;
  const n = Math.max(1, Math.ceil(span / (Math.PI / 2)));
  const d = span / n, k = (4 / 3) * Math.tan(d / 4) * a.r;
  const at = (t: number) => ({ x: a.x + a.r * Math.cos(t), y: a.y + a.r * Math.sin(t) });
  const tan = (t: number) => ({ x: -Math.sin(t), y: Math.cos(t) });
  const pts: { x: number; y: number }[] = [];
  for (let i = 0; i <= n; i++) {
    const t = a.a0 + i * d, p = at(t), u = tan(t);
    const inH = i === 0 ? p : { x: p.x - u.x * k, y: p.y - u.y * k };
    const outH = i === n ? p : { x: p.x + u.x * k, y: p.y + u.y * k };
    pts.push(inH, p, outH);
  }
  const lw = a.w ?? w.doc.style.arrowWidth * 5;
  const head = a.head !== false ? `${a.rev ? "ArrowheadTail" : "ArrowheadHead"}="Full" ${HEAD}` : "";
  return `<curve id="${w.next()}" CurvePoints="${bezierAttrs(w, pts)}" FillType="None" LineWidth="${f(lw)}" ${head}${w.color(a.color ?? "#808080")}/>`;
}

/** A polygon as a closed curve with sharp corners (each anchor's handles sit on the anchor). */
function polygonCurve(w: Writer, pts: { x: number; y: number }[], fill: string) {
  const cp = pts.flatMap((p) => [p, p, p]);
  return `<curve id="${w.next()}" Closed="yes" FillType="Solid" LineType="None"${w.color(fill)} CurvePoints="${bezierAttrs(w, cp)}" Z="1"/>`;
}

/** Highlight halo: a filled rounded band along each bond and a disc on each atom. */
function haloCurves(w: Writer, idx: Index, atoms: number[], bonds: number[], fill: string) {
  const r = 0.25;
  const out: string[] = [];
  for (const id of bonds) {
    const b = idx.bond.get(id), A = b && idx.atom.get(b.a), B = b && idx.atom.get(b.b);
    if (!A || !B) continue;
    const dx = B.x - A.x, dy = B.y - A.y, l = Math.hypot(dx, dy) || 1, nx = (-dy / l) * r, ny = (dx / l) * r;
    out.push(polygonCurve(w, [{ x: A.x + nx, y: A.y + ny }, { x: B.x + nx, y: B.y + ny }, { x: B.x - nx, y: B.y - ny }, { x: A.x - nx, y: A.y - ny }], fill));
  }
  for (const id of atoms) {
    const a = idx.atom.get(id);
    if (!a) continue;
    const R = r * 1.2, k = 0.5523 * R;
    const ring: { x: number; y: number }[] = [];
    for (const [ux, uy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
      const px = a.x + ux * R, py = a.y + uy * R, tx = -uy * k, ty = ux * k;
      ring.push({ x: px - tx, y: py - ty }, { x: px, y: py }, { x: px + tx, y: py + ty });
    }
    out.push(`<curve id="${w.next()}" Closed="yes" FillType="Solid" LineType="None"${w.color(fill)} CurvePoints="${bezierAttrs(w, ring)}" Z="1"/>`);
  }
  return out.join("");
}

export function writeCDXML(doc: Doc): string {
  const w = new Writer(doc);
  const idx = new Index(doc);
  const st = doc.style;
  const body: string[] = [];
  // background shapes first so they sit behind everything
  for (const h of doc.highlights ?? []) body.push(haloCurves(w, idx, h.atoms, h.bonds, onWhite(h.color, h.opacity ?? 0.45)));
  for (const fl of doc.fills ?? []) {
    const pts = fl.atoms.map((id) => idx.atom.get(id)).filter((a): a is Atom => !!a);
    if (pts.length >= 3) body.push(polygonCurve(w, pts, onWhite(fl.color, fl.gradient ? 0.5 : fl.opacity ?? 0.3)));
  }
  for (const a of doc.arcs ?? []) body.push(writeArc(w, a), ...writeBranches(w, a));
  for (const t of doc.texts) body.push(writeText(w, t));
  for (const frag of idx.fragments()) {
    const ids = new Map<number, number>();
    for (const id of frag) ids.set(id, w.next());
    const parts: string[] = [];
    for (const id of frag) parts.push(writeAtom(w, idx, idx.atom.get(id)!, ids.get(id)!));
    const set = new Set(frag);
    for (const b of doc.bonds) if (set.has(b.a) && set.has(b.b)) parts.push(writeBond(w, b, ids));
    body.push(`<fragment id="${w.next()}">${parts.join("")}</fragment>`);
    // hydrogen bonds join fragments, so write the ones leaving this fragment after it
  }
  // bonds between fragments (H-bonds) need both ends' node ids: ChemDraw only allows bonds within a
  // fragment, so they are drawn as dashed lines instead
  const frags = idx.fragments();
  const fragOf = new Map<number, number>();
  frags.forEach((fr, i) => fr.forEach((id) => fragOf.set(id, i)));
  for (const b of doc.bonds) {
    if (fragOf.get(b.a) === fragOf.get(b.b)) continue;
    const A = idx.atom.get(b.a)!, B = idx.atom.get(b.b)!;
    body.push(writeArrow(w, { id: 0, x1: A.x, y1: A.y, x2: B.x, y2: B.y, kind: "line", dash: true, color: b.color }));
  }
  for (const a of doc.arrows) body.push(writeArrow(w, a), ...writeBranches(w, a), ...writeConditions(w, a));
  const boxes = doc.curves?.length ? labelBoxes(doc, idx) : new Map<number, LabelBox>();
  for (const k of doc.curves ?? []) body.push(writeCurve(w, idx, k, boxes));
  const table = ["#FFFFFF", "#000000", ...w.colors]
    .map((h) => `<color r="${c4(h, 1)}" g="${c4(h, 3)}" b="${c4(h, 5)}"/>`)
    .join("");
  const fontName = st.font.split(",")[0].replace(/['"]/g, "").trim();
  return `<?xml version="1.0" encoding="UTF-8" ?>
<!DOCTYPE CDXML SYSTEM "http://www.cambridgesoft.com/xml/cdxml.dtd" >
<CDXML CreationProgram="mechdraw" BondLength="${f(st.bondLength)}" LineWidth="${f(st.lineWidth)}" BoldWidth="${f(st.boldWidth)}" BondSpacing="${f(st.bondSpacing * 100)}" HashSpacing="${f(st.hashSpacing)}" MarginWidth="${f(st.labelMargin)}" LabelFont="${FONT_ID}" LabelSize="${f(st.fontSize)}" LabelFace="96" CaptionFont="${FONT_ID}" CaptionSize="${f(st.captionSize)}" ChainAngle="120" color="0" bgcolor="1">
<colortable>${table}</colortable>
<fonttable><font id="${FONT_ID}" charset="iso-8859-1" name="${xmlEsc(fontName)}"/></fonttable>
<page id="${w.next()}" HeaderPosition="36" FooterPosition="36" PrintTrimMarks="yes">
${body.join("\n")}
</page>
</CDXML>
`;
}
