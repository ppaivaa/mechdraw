import { labelBoxes } from "../render/svg";
import type { Arrow, Atom, Bond, Doc } from "../model/types";
import { gapNear } from "../render/curves";
import { Index } from "../model/doc";
import { addAtom, addBond, emptyDoc, newId } from "../model/doc";
import { symbolOf } from "../model/elements";
import { interpretLabel } from "../chem/labels";
import { kekulise } from "../chem/rdkit";

// Reads ChemDraw CDXML: molecules (fragments, with nicknames/abbreviations), free text, reaction
// arrows and colours. CDXML coordinates are in points with y down; we divide by the document's
// BondLength so the drawing comes in at the right size for the current style.

interface Ctx {
  doc: Doc;
  L: number;
  colors: string[];
  map: Map<string, number>;
}

const num = (s: string | null | undefined, d = 0) => (s == null || s === "" ? d : parseFloat(s));

function colour(ctx: Ctx, el: Element): string | undefined {
  const c = el.getAttribute("color");
  if (c == null) return undefined;
  const v = ctx.colors[parseInt(c, 10)];
  return v && v !== "#000000" ? v : undefined;
}

function point(ctx: Ctx, el: Element): { x: number; y: number } | null {
  const p = el.getAttribute("p");
  if (!p) return null;
  const [x, y] = p.trim().split(/\s+/).map(Number);
  return { x: x / ctx.L, y: y / ctx.L };
}

/** Text of a <t> element with ChemDraw face="32" (subscript) / "64" (superscript) turned into markup. */
function textOf(t: Element): string {
  let out = "";
  const ss = Array.from(t.getElementsByTagName("s"));
  for (const [i, s] of ss.entries()) {
    // a bare _x only works when no letter or digit follows it
    const nextChar = (ss[i + 1]?.textContent ?? "")[0] ?? "";
    const bare = (x: string) => x.length === 1 && !/[\p{L}\p{N}]/u.test(nextChar);
    const face = parseInt(s.getAttribute("face") ?? "0", 10);
    let txt = s.textContent ?? "";
    if (face & 1 && txt.trim()) txt = `**${txt}**`;
    // face 96 = ChemDraw "Formula" style: plain text with its digits subscripted
    if ((face & 96) === 96) out += txt.replace(/\d+/g, (d) => `_{${d}}`);
    else if (face & 32) out += bare(txt) ? `_${txt}` : `_{${txt}}`;
    else if (face & 64) out += bare(txt) ? `^${txt}` : `^{${txt}}`;
    else out += txt;
  }
  return out.replace(/\r/g, "\n");
}

function readFragment(ctx: Ctx, frag: Element): void {
  const nodes = Array.from(frag.children).filter((c) => c.tagName === "n");
  for (const n of nodes) {
    const p = point(ctx, n);
    if (!p) continue;
    const type = n.getAttribute("NodeType") ?? "Element";
    const z = parseInt(n.getAttribute("Element") ?? "6", 10);
    const extra: Partial<Atom> = {};
    const charge = n.getAttribute("Charge");
    if (charge) extra.charge = parseInt(charge, 10) || undefined;
    const iso = n.getAttribute("Isotope");
    if (iso) extra.isotope = parseInt(iso, 10);
    const rad = n.getAttribute("Radical");
    if (rad && rad !== "None") extra.radical = rad === "Doublet" ? 1 : 2;
    const h = n.getAttribute("NumHydrogens");
    const col = colour(ctx, n);
    if (col) extra.color = col;
    const t = Array.from(n.children).find((c) => c.tagName === "t");
    let el = symbolOf(z);
    if (type === "Fragment" || type === "Nickname" || type === "Unspecified" || type === "GenericNickname" || type === "ExternalConnectionPoint") {
      const label = t ? textOf(t).replace(/[_^]\{?([^}]*)\}?/g, "$1") : n.getAttribute("GenericNickname") ?? "R";
      Object.assign(extra, interpretLabel(label));
      el = extra.el ?? "*";
      if (extra.label && type === "Fragment") extra.noCheck = false;
    } else if (t) {
      // element node with a displayed label, e.g. "OH" or "NH2": implicit Hs come from valence
      const txt = textOf(t);
      const bare = txt.replace(/[_^]\{?([^}]*)\}?/g, "$1").replace(/(\d*[+\-−•·]+\d*)$/, "");
      const interp = interpretLabel(bare);
      // "NH4+", "O−", "CH2•": the element itself with its Hs; charge and radical come from the node
      const simple = new RegExp(`^(H\\d*)?${el}(H\\d*)?$`).test(bare);
      if (simple) {
        if (h != null) extra.hCount = parseInt(h, 10);
      } else if (interp.label && interp.el === "*") {
        Object.assign(extra, { label: txt, noCheck: true });
        el = "*";
      }
      if (!simple && h != null && interp.hCount !== undefined) extra.hCount = parseInt(h, 10);
    }
    if (h != null && extra.hCount === undefined && el !== "C" && !extra.label) extra.hCount = parseInt(h, 10);
    if (extra.el) delete extra.el;
    const a = addAtom(ctx.doc, p.x, p.y, el, extra);
    for (const k of Object.keys(a) as (keyof Atom)[]) if (a[k] === undefined) delete a[k];
    ctx.map.set(n.getAttribute("id") ?? String(a.id), a.id);
  }
  for (const b of Array.from(frag.children).filter((c) => c.tagName === "b")) {
    const A = ctx.map.get(b.getAttribute("B") ?? ""), B = ctx.map.get(b.getAttribute("E") ?? "");
    if (A == null || B == null) continue;
    const o = b.getAttribute("Order") ?? "1";
    const order: Bond["order"] = o === "2" ? 2 : o === "3" ? 3 : o === "1.5" ? 1.5 : o === "hydrogen" ? 1 : o === "dative" ? 1 : 1;
    const disp = b.getAttribute("Display") ?? "";
    let style: Bond["style"] = "plain";
    if (o === "hydrogen") style = "hbond";
    else if (o === "dative") style = "dative";
    else if (/^WedgeBegin|^WedgeEnd/.test(disp)) style = "wedge";
    else if (/Hash|^WedgedHash/.test(disp)) style = "hash";
    else if (disp === "Wavy") style = "wavy";
    else if (disp === "Bold") style = "bold";
    else if (disp === "Dash") style = "dashed";
    const bond = addBond(ctx.doc, disp.endsWith("End") ? B : A, disp.endsWith("End") ? A : B, order, style);
    const pos = b.getAttribute("DoublePosition");
    if (pos === "Center") bond.dbl = "center";
    else if (pos === "Left") bond.dbl = "left";
    else if (pos === "Right") bond.dbl = "right";
    const col = colour(ctx, b);
    if (col) bond.color = col;
  }
  // nested fragments (inside nickname nodes) are not drawn: the label stands for them
}

export function readCDXML(xml: string, style?: Doc["style"]): Doc {
  const dom = new DOMParser().parseFromString(xml, "application/xml");
  const err = dom.getElementsByTagName("parsererror")[0];
  if (err) throw new Error("This CDXML file could not be read: " + (err.textContent ?? "").slice(0, 120));
  const root = dom.documentElement;
  const doc = emptyDoc(style);
  const ctx: Ctx = { doc, L: num(root.getAttribute("BondLength"), 14.4), colors: ["#000000", "#FFFFFF", "#FFFFFF", "#000000"], map: new Map() };
  const ct = root.getElementsByTagName("colortable")[0];
  if (ct) {
    // CDXML colour indices: 0 black, 1 white, then the table starting at 2
    ctx.colors = ["#000000", "#FFFFFF"];
    for (const c of Array.from(ct.getElementsByTagName("color"))) {
      const to = (v: string | null) => Math.round(num(v) * 255).toString(16).padStart(2, "0");
      ctx.colors.push(`#${to(c.getAttribute("r"))}${to(c.getAttribute("g"))}${to(c.getAttribute("b"))}`.toUpperCase());
    }
  }
  const boxes: Box[] = [];
  const pages = Array.from(root.getElementsByTagName("page"));
  const containers = pages.length ? pages : [root];
  for (const page of containers) {
    const walk = (parent: Element) => {
      for (const el of Array.from(parent.children)) {
        if (el.tagName === "fragment") readFragment(ctx, el);
        else if (el.tagName === "group") walk(el);
        else if (el.tagName === "t") {
          const p = point(ctx, el);
          const text = textOf(el);
          if (p && text.trim()) {
            const just = el.getAttribute("Justification") ?? el.getAttribute("CaptionJustification");
            const align = just === "Center" ? "center" : just === "Right" ? "right" : "left";
            // CDXML text positions are the baseline-left of the first line
            doc.texts.push({ id: newId(doc), x: p.x, y: p.y - 0.25, text, align, color: colour(ctx, el) });
          }
        } else if (el.tagName === "arrow") {
          const h = el.getAttribute("Head3D")?.trim().split(/\s+/).map(Number);
          const t = el.getAttribute("Tail3D")?.trim().split(/\s+/).map(Number);
          if (h && t && el.getAttribute("ArrowShaftSpacing") == null && !el.getAttribute("AngularSize")) {
            const head = el.getAttribute("ArrowheadHead"), tail = el.getAttribute("ArrowheadTail");
            const kind = !head && !tail ? "line" : el.getAttribute("ArrowheadType") === "Hollow" ? "retro" : head && tail ? "resonance" : "reaction";
            const arrow: Arrow = { id: newId(doc), x1: t[0] / ctx.L, y1: t[1] / ctx.L, x2: h[0] / ctx.L, y2: h[1] / ctx.L, kind, color: colour(ctx, el) };
            if (/Dash/.test(el.getAttribute("LineType") ?? "")) arrow.dash = true;
            if (!arrow.color) delete arrow.color;
            doc.arrows.push(arrow);
          } else if (h && t && el.getAttribute("ArrowShaftSpacing") != null) {
            doc.arrows.push({ id: newId(doc), x1: t[0] / ctx.L, y1: t[1] / ctx.L, x2: h[0] / ctx.L, y2: h[1] / ctx.L, kind: "equilibrium", color: colour(ctx, el) });
          }
        } else if (el.tagName === "curve") {
          readCurve(ctx, el, boxes);
        } else if (el.tagName === "graphic" && el.getAttribute("GraphicType") === "Line" && (el.getAttribute("ArrowType") ?? "NoHead") !== "NoHead") {
          if (el.getAttribute("SupersededBy")) continue;
          const bb = el.getAttribute("BoundingBox")?.trim().split(/\s+/).map(Number);
          if (bb) doc.arrows.push({ id: newId(doc), x1: bb[2] / ctx.L, y1: bb[3] / ctx.L, x2: bb[0] / ctx.L, y2: bb[1] / ctx.L, kind: /Equilibrium/.test(el.getAttribute("ArrowType")!) ? "equilibrium" : /Resonance/.test(el.getAttribute("ArrowType")!) ? "resonance" : /Retro/.test(el.getAttribute("ArrowType")!) ? "retro" : "reaction" });
        }
      }
    };
    walk(page);
  }
  // filled polygons whose corners are all atoms of one ring: ring shading
  for (const b of boxes) {
    if (!b.anchors || b.anchors.length < 3) continue;
    const ids = b.anchors.map((p) => doc.atoms.find((a) => Math.hypot(a.x - p.x, a.y - p.y) < 0.05)?.id);
    if (ids.every((id) => id !== undefined) && new Set(ids).size === ids.length) {
      b.used = true;
      (doc.fills ??= []).push({ id: newId(doc), atoms: ids as number[], color: b.fill ?? "#B0B0B0", opacity: 1 });
    }
  }
  // filled closed curves behind a caption become that caption's background pill
  for (const t of doc.texts) {
    const b = boxes.find((b) => !b.used && t.x >= b.x0 && t.x <= b.x1 && t.y >= b.y0 && t.y <= b.y1);
    if (b) {
      t.box = b.pill ? "pill" : "rect";
      if (b.fill) t.fill = b.fill;
    }
  }
  attachCurves(doc);
  // aromatic (order 1.5) rings, as other programs often save them: draw them as alternating bonds
  if (doc.bonds.some((b) => b.order === 1.5)) {
    const { doubles, unmatched } = kekulise(doc);
    if (!unmatched.length) for (const b of doc.bonds) {
      if (b.order !== 1.5) continue;
      b.order = doubles.has(b.id) ? 2 : 1;
      if (b.style === "dashed") b.style = "plain"; // the dashes only drew the aromatic half-bond
    }
  }
  return doc;
}

type Box = { x0: number; y0: number; x1: number; y1: number; fill?: string; pill: boolean; anchors?: P[]; used?: boolean };
type P = { x: number; y: number };

/** Curves: electron-pushing arrows (one Bézier segment with a head), cycle arcs, caption backgrounds. */
function readCurve(ctx: Ctx, el: Element, boxes: Box[]): void {
  const raw = (el.getAttribute("CurvePoints") ?? "").trim().split(/\s+/).map(Number);
  if (raw.length < 8 || raw.some((v) => !isFinite(v))) return;
  const pts: P[] = [];
  for (let i = 0; i + 1 < raw.length; i += 2) pts.push({ x: raw[i] / ctx.L, y: raw[i + 1] / ctx.L });
  const closed = el.getAttribute("Closed") === "yes" || ((parseInt(el.getAttribute("CurveType") ?? "0", 10) || 0) & 1) === 1;
  const color = colour(ctx, el);
  if (closed) {
    if ((el.getAttribute("FillType") ?? "") === "None") return;
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
    const b = { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
    // round ends: the corner anchors sit half the height in from the sides
    const anchors = pts.filter((_, i) => i % 3 === 1);
    const pill = anchors.some((p) => Math.abs(p.y - (b.y0 + b.y1) / 2) < 0.02 && Math.abs(p.x - b.x0) < 0.02);
    boxes.push({ ...b, fill: color ?? "#FFFFFF", pill, anchors });
    return;
  }
  const anchors = pts.filter((_, i) => i % 3 === 1);
  const head = el.getAttribute("ArrowheadHead");
  const width = num(el.getAttribute("LineWidth"), 0);
  // many anchors on one circle: a catalytic-cycle arc
  if (anchors.length >= 3) {
    const c = circle(anchors[0], anchors[Math.floor(anchors.length / 2)], anchors[anchors.length - 1]);
    if (c && anchors.every((p) => Math.abs(Math.hypot(p.x - c.x, p.y - c.y) - c.r) < 0.03 * c.r)) {
      const a0 = Math.atan2(anchors[0].y - c.y, anchors[0].x - c.x);
      // direction: the first segment's out handle says which way round the arc goes
      const o = pts[2];
      const cw = (anchors[0].x - c.x) * (o.y - anchors[0].y) - (anchors[0].y - c.y) * (o.x - anchors[0].x) > 0;
      const last = anchors[anchors.length - 1];
      const aEnd = Math.atan2(last.y - c.y, last.x - c.x);
      const real = (h: string | null) => !!h && h !== "None", atEnd = real(head), atStart = real(el.getAttribute("ArrowheadTail"));
      const [s, e] = cw ? [a0, aEnd] : [aEnd, a0];
      ctx.doc.arcs.push({ id: newId(ctx.doc), x: c.x, y: c.y, r: c.r, a0: s, a1: e < s ? e + 2 * Math.PI : e, color: color ?? "#000000", w: width || undefined, head: !!(atEnd || atStart), rev: (atEnd ? !cw : cw && !!atStart) || undefined });
      return;
    }
  }
  if (!head && !el.getAttribute("ArrowheadTail")) return;
  // one Bézier segment → our quadratic curve; the control point that best matches the cubic
  const p0 = pts[1], p3 = pts[pts.length - 2], c1 = pts[2], c2 = pts[pts.length - 3];
  const reversed = !head;
  const [from, to] = reversed ? [p3, p0] : [p0, p3];
  const cp = { x: (3 * (c1.x + c2.x) - (p0.x + p3.x)) / 4, y: (3 * (c1.y + c2.y) - (p0.y + p3.y)) / 4 };
  const kind = (head ?? el.getAttribute("ArrowheadTail") ?? "").startsWith("Half") ? "half" : "full";
  const curve = { id: newId(ctx.doc), from: { kind: "point" as const, ...from }, to: { kind: "point" as const, ...to }, cx: cp.x - (from.x + to.x) / 2, cy: cp.y - (from.y + to.y) / 2, head: kind as "half" | "full", color };
  if (!curve.color) delete curve.color;
  ctx.doc.curves.push(curve);
}

function circle(a: P, b: P, c: P): { x: number; y: number; r: number } | null {
  const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
  if (Math.abs(d) < 1e-9) return null;
  const a2 = a.x * a.x + a.y * a.y, b2 = b.x * b.x + b.y * b.y, c2 = c.x * c.x + c.y * c.y;
  const x = (a2 * (b.y - c.y) + b2 * (c.y - a.y) + c2 * (a.y - b.y)) / d;
  const y = (a2 * (c.x - b.x) + b2 * (a.x - c.x) + c2 * (b.x - a.x)) / d;
  return { x, y, r: Math.hypot(a.x - x, a.y - y) };
}

/** Curve ends that land on an atom or a bond's middle are tied to it, so they follow when moved. */
function attachCurves(doc: Doc): void {
  if (!doc.curves.length) return;
  const idx = new Index(doc), boxes = labelBoxes(doc, idx);
  for (const c of doc.curves) {
    const P0 = { x: c.from.kind === "point" ? c.from.x : 0, y: c.from.kind === "point" ? c.from.y : 0 };
    const Q0 = { x: c.to.kind === "point" ? c.to.x : 0, y: c.to.kind === "point" ? c.to.y : 0 };
    const cp = { x: (P0.x + Q0.x) / 2 + c.cx, y: (P0.y + Q0.y) / 2 + c.cy };
    const snap = (p: P): Doc["curves"][number]["from"] => {
      // ends are trimmed back from the atom towards the control point, so look a little past them
      const dx = p.x - cp.x, dy = p.y - cp.y, l = Math.hypot(dx, dy) || 1;
      const probe = { x: p.x + (dx / l) * 0.3, y: p.y + (dy / l) * 0.3 };
      let best: Doc["curves"][number]["from"] | null = null, bd = 0.32;
      for (const a of doc.atoms) {
        const d = Math.min(Math.hypot(a.x - p.x, a.y - p.y), Math.hypot(a.x - probe.x, a.y - probe.y));
        if (d < bd) { bd = d; best = { kind: "atom", id: a.id }; }
      }
      for (const b of doc.bonds) {
        const A = idx.atom.get(b.a), B = idx.atom.get(b.b);
        if (!A || !B) continue;
        const m = { x: (A.x + B.x) / 2, y: (A.y + B.y) / 2 };
        const d = Math.min(Math.hypot(m.x - p.x, m.y - p.y), Math.hypot(m.x - probe.x, m.y - probe.y));
        if (d < bd) { bd = d; best = { kind: "bond", id: b.id }; }
      }
      // an arrow on the H of "OH" is further from the O
      if (!best) for (const [id, b] of boxes) {
        const out = b.h && Math.hypot(Math.max(b.h.x0 - p.x, p.x - b.h.x1, 0), Math.max(b.h.y0 - p.y, p.y - b.h.y1, 0));
        if (out !== undefined && out < 0.15) best = { kind: "atom", id, h: true };
      }
      return best ?? { kind: "point", x: p.x, y: p.y };
    };
    c.from = snap(P0);
    c.to = snap(Q0);
    if (c.to.kind === "point") c.to = gapNear(idx, c.from, Q0, 0.3) ?? c.to;
    const at = (a: Doc["curves"][number]["from"], fallback: P): P => {
      if (a.kind === "point") return a;
      if (a.kind === "atom") { const t = idx.atom.get(a.id)!; return { x: t.x, y: t.y }; }
      const b = a.kind === "gap" ? a : idx.bond.get(a.id)!, A = idx.atom.get(b.a)!, B = idx.atom.get(b.b)!;
      return A && B ? { x: (A.x + B.x) / 2, y: (A.y + B.y) / 2 } : fallback;
    };
    const P = at(c.from, P0), Q = at(c.to, Q0);
    c.cx = cp.x - (P.x + Q.x) / 2;
    c.cy = cp.y - (P.y + Q.y) / 2;
  }
}
