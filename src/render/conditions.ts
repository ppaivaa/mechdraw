import type { Arrow, Doc, StyleSpec } from "../model/types";
import { newId } from "../model/doc";
import { arrowBranches, branchStroke } from "./branches";
import { formulaMarkup } from "../chem/formula";
import { layoutMarkup, type Run } from "./text";

// Reaction conditions: text that belongs to an arrow, centred on it, one block on each side.

export interface ConditionBox {
  which: "above" | "below";
  /** The markup shown, with the numbers of formulas lowered. */
  text: string;
  size: number;
  align: "left" | "center" | "right";
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  lines: { runs: Run[]; x: number; y: number }[];
}

/** Where an arrow's conditions go, in points. Steep arrows have them to the right ("above") and left. */
export function conditionBoxes(st: StyleSpec, a: Arrow): ConditionBox[] {
  if (a.kind === "shape" || (!a.above && !a.below)) return [];
  const L = st.bondLength, size = (a.ts ?? st.captionSize) * (a.s ?? 1), lh = size * 1.2;
  const len = Math.hypot(a.x2 - a.x1, a.y2 - a.y1) || 1;
  const t = { x: (a.x2 - a.x1) / len, y: (a.y2 - a.y1) / len };
  const steep = Math.abs(t.y) > 0.5;
  // the normal that points up the page, or right for a steep arrow
  let n = { x: t.y, y: -t.x };
  if (steep ? n.x < 0 : n.y > 0) n = { x: -n.x, y: -n.y };
  // on a forked arrow they name the two ways, so they sit over the branches
  const fork = a.kind === "fork" ? Math.abs(a.bend ?? 0.25) * len : 0, along = fork ? 0.78 : 0.5;
  const mx = a.x1 + (a.x2 - a.x1) * along, my = a.y1 + (a.y2 - a.y1) * along;
  // the corner of a bent arrow counts as the arrow
  const bent = a.kind === "bent" ? (a.bend ?? 0.45) * len : 0, corner = { x: -t.y * bent, y: t.x * bent };
  const { hl } = branchStroke(st, a);
  const branches = arrowBranches(a);
  const out: ConditionBox[] = [];
  for (const which of ["above", "below"] as const) {
    const raw = a[which]?.trim();
    if (!raw) continue;
    const text = formulaMarkup(raw), f = which === "above" ? 1 : -1, N = { x: n.x * f, y: n.y * f };
    const laid = text.split("\n").map((ln) => layoutMarkup(ln, size, st.font, false));
    const w = Math.max(...laid.map((l) => l.width)), h = lh * laid.length;
    // clear of the head, of the bend and of a side branch on the same face
    const reach = Math.max(fork, corner.x * N.x + corner.y * N.y, ...branches.filter((b) => b.n.x * N.x + b.n.y * N.y > 0.5).map((b) => (b.far.x - b.on.x) * N.x + (b.far.y - b.on.y) * N.y));
    const gap = reach * L + hl * 0.36 * (a.kind === "equilibrium" || a.kind === "unequal" ? 2 : 1) + size * 0.25;
    const k = gap + (Math.abs(N.x) * w) / 2 + (Math.abs(N.y) * h) / 2;
    const cx = mx * L + N.x * k, cy = my * L + N.y * k;
    const align = steep ? (N.x > 0 ? "left" : "right") : "center";
    const x0 = cx - w / 2, y0 = cy - h / 2;
    out.push({
      which, text, size, align, x0, y0, x1: x0 + w, y1: y0 + h,
      lines: laid.map((l, i) => ({ runs: l.runs, x: align === "left" ? x0 : align === "right" ? x0 + w - l.width : cx - l.width / 2, y: y0 + lh * i + size * 0.95 })),
    });
  }
  return out;
}

/** Turn the conditions of these arrows (or of every arrow) into captions of their own. Returns their ids. */
export function detachConditions(doc: Doc, arrows: Arrow[] = doc.arrows): number[] {
  const L = doc.style.bondLength, ids: number[] = [];
  for (const a of arrows) {
    for (const b of conditionBoxes(doc.style, a)) {
      const id = newId(doc);
      ids.push(id);
      doc.texts.push({ id, x: (b.align === "left" ? b.x0 : b.align === "right" ? b.x1 : (b.x0 + b.x1) / 2) / L, y: (b.y0 + b.size * 0.6) / L, text: b.text, size: b.size, align: b.align });
    }
    delete a.above;
    delete a.below;
  }
  return ids;
}
