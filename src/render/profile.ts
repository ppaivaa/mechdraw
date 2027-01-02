import type { Arrow, Doc, Profile, TextBox } from "../model/types";
import { textBoxBounds } from "./svg";

// Reaction energy profiles: a list of states with their energies, drawn into a box.

export const PROFILE_COLOURS = ["#1F2A44", "#C0392B", "#2471A3", "#1E8449", "#AF601A"];

export interface ProfileDrawing {
  /** Bars of the states, connectors and the axis, in points. */
  lines: { pts: { x: number; y: number }[]; curve?: boolean; dash?: boolean; head?: boolean; color: string; w: number }[];
  texts: TextBox[];
}

/** Read "ES 0.0" lines; a blank line or a line without a number starts another path, and names it. */
export function parseProfile(src: string): { paths: Profile["paths"]; problems: string[] } {
  const paths: Profile["paths"] = [], problems: string[] = [];
  let cur: Profile["paths"][number] | null = null;
  for (const raw of src.split("\n")) {
    const ln = raw.trim();
    if (!ln) { cur = null; continue; }
    const m = /^(.*?)[\s:=;,|]*([-−–+]?\d+(?:[.,]\d+)?)$/.exec(ln);
    const gap = /^(?:-|–|—|\.\.\.)$/.test(ln);
    if (!m && !gap) { cur = { name: ln, states: [] }; paths.push(cur); continue; }
    if (!cur) { cur = { states: [] }; paths.push(cur); }
    if (gap) { cur.states.push(null); continue; }
    // a name that ends in a digit needs a space before the energy: "TS1" alone is a name
    if (m![1] && !/[\s:=;,|]/.test(ln.slice(m![1].length, ln.length - m![2].length)) && /[A-Za-z]$/.test(m![1])) { problems.push(`"${ln}" has no energy. Write the name, a space and the value.`); continue; }
    cur.states.push({ name: m![1].trim(), g: Number(m![2].replace(/[−–]/, "-").replace(",", ".")) });
  }
  return { paths: paths.filter((p) => p.states.some(Boolean)), problems };
}

export const profileText = (p: Profile): string =>
  p.paths.map((q) => [...(q.name ? [q.name] : []), ...q.states.map((s) => (s ? `${s.name} ${s.value ?? s.g.toFixed(1)}`.trim() : "-"))].join("\n")).join("\n\n");

/** A width that leaves each state room for its name, in bond lengths. */
export const profileSize = (p: Profile): { w: number; h: number } => ({ w: Math.max(6, Math.max(...p.paths.map((q) => q.states.length)) * 2.6 + 1), h: 8 });

export function drawProfile(doc: Doc, a: Arrow): ProfileDrawing {
  const p = a.profile, out: ProfileDrawing = { lines: [], texts: [] };
  if (!p?.paths.length) return out;
  const L = doc.style.bondLength, size = (a.ts ?? doc.style.captionSize) * (a.s ?? 1), lw = doc.style.lineWidth * (a.s ?? 1) * (a.w ?? 1);
  const X0 = Math.min(a.x1, a.x2) * L, X1 = Math.max(a.x1, a.x2) * L, Y0 = Math.min(a.y1, a.y2) * L, Y1 = Math.max(a.y1, a.y2) * L;
  const all = p.paths.flatMap((q) => q.states.flatMap((s) => (s ? [s.g] : [])));
  const lo = Math.min(...all), hi = Math.max(...all), n = Math.max(...p.paths.map((q) => q.states.length));
  const named = p.paths.filter((q) => q.name).length;
  // room for two lines of text above the highest state and below the lowest
  const room = Math.min(size * 2.9, (Y1 - Y0) * 0.3);
  const left = X0 + (p.axis ? size * 1.2 : 0), top = Y0 + room + Math.max(named, p.axis ? 1 : 0) * size * 1.3, bottom = Y1 - room;
  const slot = (X1 - left) / n, half = slot * 0.27;
  const x = (i: number) => left + slot * (i + 0.5), y = (g: number) => (hi === lo ? (top + bottom) / 2 : bottom - ((g - lo) / (hi - lo)) * (bottom - top));
  if (p.axis) {
    out.lines.push({ pts: [{ x: X0, y: Y1 }, { x: X0, y: Y0 }], head: true, color: "#000000", w: lw });
    out.texts.push({ id: 0, x: (X0 + size * 0.6) / L, y: (Y0 + size * 0.6) / L, text: p.axis, size, align: "left" });
  }
  type Box = { x0: number; y0: number; x1: number; y1: number };
  const taken: Box[] = [];
  const hit = (b: Box) => taken.some((t) => b.x0 < t.x1 && b.x1 > t.x0 && b.y0 < t.y1 && b.y1 > t.y0);
  const colour = (k: number) => p.paths[k].color ?? (k === 0 ? a.color : undefined) ?? PROFILE_COLOURS[k % PROFILE_COLOURS.length];
  p.paths.forEach((q, k) => {
    const color = colour(k), at = q.states.flatMap((s, i) => (s ? [{ s, x: x(i), y: y(s.g) }] : []));
    if (p.smooth) {
      at.slice(1).forEach((t, i) => { const f = at[i], d = (t.x - f.x) * 0.45; out.lines.push({ pts: [{ x: f.x, y: f.y }, { x: f.x + d, y: f.y }, { x: t.x - d, y: t.y }, { x: t.x, y: t.y }], curve: true, color, w: lw * 1.6 }); });
      for (const t of at) taken.push({ x0: t.x - size * 0.3, x1: t.x + size * 0.3, y0: t.y - lw, y1: t.y + lw });
    } else {
      at.slice(1).forEach((t, i) => out.lines.push({ pts: [{ x: at[i].x + half, y: at[i].y }, { x: t.x - half, y: t.y }], dash: true, color, w: lw }));
      for (const t of at) { out.lines.push({ pts: [{ x: t.x - half, y: t.y }, { x: t.x + half, y: t.y }], color, w: lw * 2.6 }); taken.push({ x0: t.x - half, x1: t.x + half, y0: t.y - lw * 1.3, y1: t.y + lw * 1.3 }); }
    }
  });
  // names, column by column: above a summit and below a valley, where the connectors leave room
  type Label = { k: number; text: string; x: number; y: number; g: number; up: boolean; both?: boolean };
  for (let i = 0; i < n; i++) {
    const col: Label[] = [];
    p.paths.forEach((q, k) => {
      const t = q.states[i];
      if (!t) return;
      const around = [q.states.slice(0, i).reverse().find(Boolean), q.states.slice(i + 1).find(Boolean)].flatMap((s) => (s ? [s.g] : []));
      const text = [t.name, t.value ?? t.g.toFixed(1).replace("-", "−")].filter(Boolean).join("\n");
      const same = col.find((c) => c.text === text);
      if (same) { same.both = true; return; }
      col.push({ k, text, x: x(i), y: y(t.g), g: t.g, up: around.length ? t.g > around.reduce((s, g) => s + g, 0) / around.length : true });
    });
    // the highest summit and the lowest valley choose first
    const up = col.filter((c) => c.up).length * 2 >= col.length;
    col.sort((a, b) => (up ? b.g - a.g : a.g - b.g));
    for (const t of col) {
      const two = t.text.includes("\n"), color = !t.both && (p.paths.length > 1 || p.paths[0].color || a.color) ? colour(t.k) : undefined;
      const box = (above: boolean, far: number): TextBox => ({ id: 0, x: t.x / L, y: (above ? t.y - lw * 2 - size * (two ? 1.95 : 0.75) - far : t.y + lw * 2 + size * 0.85 + far) / L, text: t.text, size, align: "center", color });
      let pick: TextBox | null = null;
      for (const far of [0, size * 1.3, size * 2.6, size * 3.9]) for (const above of [t.up, !t.up]) {
        const c = box(above, far);
        if (!pick && !hit(textBoxBounds(doc, c))) pick = c;
      }
      pick ??= box(t.up, 0);
      taken.push(textBoxBounds(doc, pick));
      out.texts.push(pick);
    }
  }
  // a key for named paths, at the top right
  p.paths.filter((q) => q.name).forEach((q, i) => {
    const t: TextBox = { id: 0, x: X1 / L, y: (Y0 + size * (0.6 + i * 1.3)) / L, text: q.name!, size, align: "right", color: colour(p.paths.indexOf(q)) };
    const b = textBoxBounds(doc, t);
    out.texts.push(t);
    out.lines.push({ pts: [{ x: b.x0 - size * 1.8, y: (b.y0 + b.y1) / 2 }, { x: b.x0 - size * 0.5, y: (b.y0 + b.y1) / 2 }], color: t.color!, w: lw * 2.6 });
  });
  return out;
}
