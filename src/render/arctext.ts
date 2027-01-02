import type { Arc, Doc, TextBox } from "../model/types";
import { newId } from "../model/doc";
import { arcBranches } from "./branches";
import { formulaMarkup } from "../chem/formula";
import { norm } from "./curves";
import { textBoxBounds } from "./svg";

// The words of a cycle arc: a step's name outside or inside the circle, or a tag such as SET on the line.

export const TAG_FILL = "#FFD9A3";

/** How far the two lines of a reversible arc sit from its circle, and their width, in points. */
export function reversible(w: number): { off: number; w: number; short: number } {
  return { off: w * 0.95, w: w * 0.6, short: 0.22 };
}

/** An arc's text as a text box of its own, clear of the arc and its branches. */
export function arcCaption(doc: Doc, a: Arc): TextBox | null {
  const raw = a.text?.trim();
  if (!raw) return null;
  const text = formulaMarkup(raw);
  const L = doc.style.bondLength, size = a.ts ?? doc.style.captionSize, w = a.w ?? doc.style.arrowWidth * 5;
  const face = a.textAt === "in" ? -1 : 1, span = norm(a.a1 - a.a0);
  // a branch on the same side pushes the words to the free end of the arc
  const mid = a.a0 + span / 2, near = arcBranches(a).find((b) => a.textAt === "on" || (b.n.x * Math.cos(mid) + b.n.y * Math.sin(mid)) * face > 0);
  const where = near ? (near.kind === "in" ? 0.72 : 0.2) : 0.5;
  const t = a.a0 + span * (a.rev ? 1 - where : where), u = { x: Math.cos(t), y: Math.sin(t) };
  const box: TextBox = { id: 0, x: 0, y: 0, text, size, align: "center" };
  if (a.textAt === "on") Object.assign(box, { box: "pill", fill: a.textFill ?? TAG_FILL, bold: true });
  const b = textBoxBounds(doc, box), hw = (b.x1 - b.x0) / 2, hh = (b.y1 - b.y0) / 2, dy = (b.y0 + b.y1) / 2;
  const put = (r: number) => ({ ...box, x: a.x + (r * u.x) / L, y: a.y + (r * u.y - dy) / L });
  const R = a.r * L;
  if (a.textAt === "on") return put(R);
  const gap = w * (a.eq ? 2.2 : 1.7) + size * 0.35;
  let r = R + face * gap;
  for (let i = 0; i < 400; i++, r += face) {
    const cx = r * u.x, cy = r * u.y;
    const nearest = Math.hypot(Math.max(cx - hw, -cx - hw, 0), Math.max(cy - hh, -cy - hh, 0)), farthest = Math.hypot(Math.abs(cx) + hw, Math.abs(cy) + hh);
    if (face > 0 ? nearest >= R + gap : farthest <= R - gap || r <= 0) break;
  }
  return put(Math.max(0, r));
}

/** Turn the names beside the arcs into captions of their own (tags on the line stay). */
export function detachArcText(doc: Doc): void {
  for (const a of doc.arcs) {
    const t = a.textAt !== "on" && arcCaption(doc, a);
    if (!t) continue;
    doc.texts.push({ ...t, id: newId(doc) });
    delete a.text;
  }
}
