import type { Arc } from "../model/types";
import { hits } from "./cycle";
import { SLOT, slotBox } from "./slots";

// Two cycles that turn together, touching where one hands electrons or hydrogen to the other.

/** The arcs of two linked cycles, the left one around the origin. Spaces to draw in sit between the arcs; the tag goes where the circles touch. */
export function twinCycles(left: number, right: number, tag?: string): { arcs: Omit<Arc, "id">[]; r: [number, number] } {
  const one = (n: number, mirror: boolean): { r: number; arcs: Omit<Arc, "id">[] } => {
    // the middle of one arc faces the other cycle, and the species sit evenly around the rest
    const angles = Array.from({ length: n }, (_, i) => ((i + 0.5) * 2 * Math.PI) / n).map((t) => (mirror ? Math.PI - t : t));
    const { w, h } = { w: SLOT.w * 0.8, h: SLOT.h * 0.8 };
    const inBox = (r: number, t: number, s: number) => Math.abs(r * Math.cos(s) - r * Math.cos(t)) < w / 2 + 0.5 && Math.abs(r * Math.sin(s) - r * Math.sin(t)) < h / 2 + 0.5;
    const leave = (r: number, t: number, dir: number) => { let d = 0; while (d < Math.PI && inBox(r, t, t + dir * d)) d += 0.1 / r; return d; };
    for (let r = 5; ; r += 0.25) {
      // clockwise from station to station: a0 < a1 always, and the mirrored cycle runs the other way
      const sorted = [...angles].sort((a, b) => a - b);
      const arcs = sorted.map((t, i) => {
        const next = i + 1 < n ? sorted[i + 1] : sorted[0] + 2 * Math.PI, out = leave(r, t, 1);
        return { x: 0, y: 0, r, a0: t + out, a1: next - leave(r, next, -1), head: true, ...(mirror ? { rev: true } : {}), slot: { w: w / r, h: h / r, back: out } } as Omit<Arc, "id">;
      });
      const boxes = arcs.map((a, i) => slotBox({ ...a, id: i })!);
      // the spaces stay on their own side of the line between the circles
      const free = (b: { x0: number; x1: number }) => (mirror ? b.x0 >= -r + 0.3 : b.x1 <= r - 0.3);
      if (r > 60 || (boxes.every(free) && arcs.every((a) => (a.a1 - a.a0) * r > 3.5) && boxes.every((b, i) => boxes.every((c, j) => j <= i || !hits(b, c, 0.5))))) return { r, arcs };
    }
  };
  const a = one(left, false), b = one(right, true), gap = 0.35;
  for (const x of b.arcs) x.x = a.r + gap + b.r;
  if (tag) {
    // the arc of the left cycle that passes through angle 0
    const touch = a.arcs.find((x) => x.a0 < 2 * Math.PI && x.a1 > 2 * Math.PI) ?? a.arcs[a.arcs.length - 1];
    Object.assign(touch, { text: tag, textAt: "on" });
  }
  return { arcs: [...a.arcs, ...b.arcs], r: [a.r, b.r] };
}
