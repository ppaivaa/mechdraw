import type { Doc, Model3D } from "../model/types";

/**
 * Molecules shown in 3D on the canvas: ball-and-stick (or stick, space-filling, wireframe)
 * drawn as plain SVG, so they export to PDF, PNG and SVG like the rest of the drawing.
 * `t` morphs from the 2D drawing (0) to the 3D model (1).
 */

const CPK: Record<string, string> = {
  H: "#f2f2f2", C: "#5a5a5a", N: "#3355e8", O: "#e8312a", S: "#e2b900", P: "#ee8a00", F: "#5fd35f", Cl: "#30c030",
  Br: "#a52a2a", I: "#8a2be2", B: "#ffb5b5", Si: "#c8a37a", Se: "#ffa100", Fe: "#e06633", Zn: "#7d80b0", Mg: "#3fa33f", Na: "#8f40d6", K: "#8f40d6", Ca: "#3fa33f",
};
const colourOf = (el: string) => CPK[el] ?? "#e070c0";
const RADIUS: Record<string, number> = { H: 0.11, C: 0.17, N: 0.165, O: 0.16, S: 0.2, P: 0.2, Cl: 0.19, Br: 0.21, I: 0.23 };
const VDW: Record<string, number> = { H: 0.78, C: 1.1, N: 1.05, O: 1.0, S: 1.17, P: 1.17, F: 0.95, Cl: 1.13, Br: 1.21, I: 1.32 };

const fmt = (n: number) => (Math.round(n * 100) / 100).toString();

export const IDENTITY = [1, 0, 0, 0, 1, 0, 0, 0, 1];

export function mul(a: number[], b: number[]): number[] {
  const r = new Array(9).fill(0);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) r[i * 3 + j] += a[i * 3 + k] * b[k * 3 + j];
  return r;
}
export function rotX(t: number) { const c = Math.cos(t), s = Math.sin(t); return [1, 0, 0, 0, c, -s, 0, s, c]; }
export function rotY(t: number) { const c = Math.cos(t), s = Math.sin(t); return [c, 0, s, 0, 1, 0, -s, 0, c]; }

function mix(hex: string, to: string, k: number): string {
  const p = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const a = p(hex), b = p(to);
  return "#" + a.map((v, i) => Math.round(v + (b[i] - v) * k).toString(16).padStart(2, "0")).join("");
}

/** Centre of the model on the page: the centroid of its drawn atoms (bond units). */
export function modelCentre(doc: Doc, m: Model3D): { x: number; y: number } {
  const set = new Set(m.atoms);
  const as = doc.atoms.filter((a) => set.has(a.id));
  if (!as.length) return { x: 0, y: 0 };
  return { x: as.reduce((s, a) => s + a.x, 0) / as.length, y: as.reduce((s, a) => s + a.y, 0) / as.length };
}

export interface Projected { x: number; y: number; z: number; r: number; el: string; visible: boolean }

/** Screen positions (bond units, page coordinates) of a model's atoms at morph stage t. */
export function project(doc: Doc, m: Model3D, t = 1): Projected[] {
  const c = modelCentre(doc, m);
  const byId = new Map(doc.atoms.map((a) => [a.id, a]));
  const R = m.rot;
  const style = m.style ?? "ball";
  const hyd = m.hydrogens ?? "all";
  const persp = 0.05;
  const out: Projected[] = m.pts.map((p) => {
    const x = R[0] * p.x + R[1] * p.y + R[2] * p.z, y = R[3] * p.x + R[4] * p.y + R[5] * p.z, z = R[6] * p.x + R[7] * p.y + R[8] * p.z;
    const k = 1 / (1 - z * persp);
    // 3D target on the page (y down)
    const tx = c.x + x * k, ty = c.y - y * k;
    // 2D start: the drawn atom, or the parent's for added hydrogens
    const src = p.src !== undefined ? byId.get(p.src) : p.parent !== undefined && m.pts[p.parent].src !== undefined ? byId.get(m.pts[p.parent].src!) : undefined;
    const sx = src ? src.x : tx, sy = src ? src.y : ty;
    const base = style === "space" ? (VDW[p.el] ?? 1.1) * 0.62 : style === "stick" ? 0.075 : style === "wire" ? 0 : RADIUS[p.el] ?? 0.18;
    const polarH = p.el === "H" && p.parent !== undefined && ["N", "O", "S"].includes(m.pts[p.parent].el);
    const visible = p.el !== "H" || hyd === "all" || (hyd === "polar" && polarH);
    return { x: sx + (tx - sx) * t, y: sy + (ty - sy) * t, z: z * t, r: base * k * t, el: p.el, visible };
  });
  return out;
}

/** SVG for a model (page units: L points per bond). */
export function modelSVG(doc: Doc, m: Model3D, L: number, t = 1): { svg: string; box: { x0: number; y0: number; x1: number; y1: number } } {
  const P = project(doc, m, t);
  const style = m.style ?? "ball";
  const fade = (m.fade ?? 0.35) * t;
  const zs = P.filter((p) => p.visible).map((p) => p.z);
  const zmin = Math.min(...zs, 0), zmax = Math.max(...zs, 0.001);
  const depth = (z: number) => (zmax - z) / (zmax - zmin || 1); // 0 near, 1 far
  const items: { z: number; s: string }[] = [];
  const lw2d = doc.style.lineWidth;
  const stickW = (style === "space" ? 0 : style === "wire" ? 0.05 : style === "stick" ? 0.15 : 0.075) * L;
  const bw = lw2d + (stickW - lw2d) * t;
  const colour = (el: string, z: number) => {
    const base = t < 1 ? mix("#000000", colourOf(el), t) : colourOf(el);
    return mix(base, "#ffffff", depth(z) * fade);
  };
  const id = `m3d${m.id}`;
  const defs: string[] = [];
  const grad = (el: string) => {
    const gid = `${id}-${el}`;
    if (!defs.some((d) => d.includes(`id="${gid}"`))) {
      const c = colourOf(el);
      defs.push(`<radialGradient id="${gid}" cx="0.36" cy="0.32" r="0.75"><stop offset="0" stop-color="${mix(c, "#ffffff", 0.55)}"/><stop offset="0.55" stop-color="${c}"/><stop offset="1" stop-color="${mix(c, "#000000", 0.35)}"/></radialGradient>`);
    }
    return gid;
  };
  if (style !== "space") {
    for (const [i, j, order] of m.bonds) {
      const a = P[i], b = P[j];
      if (!a.visible || !b.visible) continue;
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      const seg = (p: Projected, qx: number, qy: number) => `<line x1="${fmt(p.x * L)}" y1="${fmt(p.y * L)}" x2="${fmt(qx * L)}" y2="${fmt(qy * L)}" stroke="${colour(style === "ball" ? "C" : p.el, p.z)}" stroke-width="${fmt(bw)}" stroke-linecap="round"/>`;
      let s = seg(a, mx, my) + seg(b, mx, my);
      if (order >= 2 && style === "ball" && t > 0.5) {
        // a thinner second stick beside the first for double bonds
        const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1;
        const ox = (-dy / len) * 0.09, oy = (dx / len) * 0.09;
        s += `<line x1="${fmt((a.x + ox) * L)}" y1="${fmt((a.y + oy) * L)}" x2="${fmt((b.x + ox) * L)}" y2="${fmt((b.y + oy) * L)}" stroke="${colour("C", (a.z + b.z) / 2)}" stroke-width="${fmt(bw * 0.6)}" stroke-linecap="round"/>`;
      }
      items.push({ z: Math.min(a.z, b.z) - 0.01, s });
    }
  }
  if (style !== "wire") {
    P.forEach((p) => {
      if (!p.visible || p.r <= 0.001) return;
      const shade = t > 0.6 ? `url(#${grad(p.el)})` : colour(p.el, p.z);
      const op = depth(p.z) * fade;
      const stroke = mix(colourOf(p.el), "#000000", 0.45);
      items.push({ z: p.z, s: `<circle cx="${fmt(p.x * L)}" cy="${fmt(p.y * L)}" r="${fmt(p.r * L)}" fill="${shade}" stroke="${stroke}" stroke-width="${fmt(L * 0.012)}"${op > 0.01 ? ` opacity="${fmt(1 - op * 0.8)}"` : ""}/>` });
    });
  }
  items.sort((a, b) => a.z - b.z);
  const vis = P.filter((p) => p.visible);
  const pad = Math.max(0.25, ...vis.map((p) => p.r));
  const box = {
    x0: (Math.min(...vis.map((p) => p.x)) - pad) * L, y0: (Math.min(...vis.map((p) => p.y)) - pad) * L,
    x1: (Math.max(...vis.map((p) => p.x)) + pad) * L, y1: (Math.max(...vis.map((p) => p.y)) + pad) * L,
  };
  return { svg: `<g class="model3d" data-model="${m.id}">${defs.length ? `<defs>${defs.join("")}</defs>` : ""}${items.map((i) => i.s).join("")}</g>`, box };
}

// ---------------------------------------------------------------- building a model

/** Atoms and bonds of a V2000 molfile (coordinates as written: Å, y up). */
export function parseMolfile(mol: string): { atoms: { el: string; x: number; y: number; z: number }[]; bonds: [number, number, number][] } {
  const lines = mol.split(/\r?\n/);
  const counts = lines[3];
  const na = parseInt(counts.slice(0, 3), 10), nb = parseInt(counts.slice(3, 6), 10);
  const atoms = [];
  for (let i = 0; i < na; i++) {
    const l = lines[4 + i];
    atoms.push({ x: parseFloat(l.slice(0, 10)), y: parseFloat(l.slice(10, 20)), z: parseFloat(l.slice(20, 30)), el: l.slice(31, 34).trim() });
  }
  const bonds: [number, number, number][] = [];
  for (let i = 0; i < nb; i++) {
    const l = lines[4 + na + i];
    bonds.push([parseInt(l.slice(0, 3), 10) - 1, parseInt(l.slice(3, 6), 10) - 1, parseInt(l.slice(6, 9), 10)]);
  }
  return { atoms, bonds };
}

/** Eigenvector of the largest eigenvalue of a symmetric 4×4 matrix (Jacobi). */
function topEigen4(A: number[][]): number[] {
  const a = A.map((r) => [...r]);
  const V: number[][] = [0, 1, 2, 3].map((i) => [0, 1, 2, 3].map((j) => (i === j ? 1 : 0)));
  for (let sweep = 0; sweep < 50; sweep++) {
    let off = 0;
    for (let p = 0; p < 4; p++) for (let q = p + 1; q < 4; q++) off += a[p][q] ** 2;
    if (off < 1e-14) break;
    for (let p = 0; p < 4; p++) for (let q = p + 1; q < 4; q++) {
      if (Math.abs(a[p][q]) < 1e-15) continue;
      const th = (a[q][q] - a[p][p]) / (2 * a[p][q]);
      const tt = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1));
      const c = 1 / Math.sqrt(tt * tt + 1), s = tt * c;
      for (let k = 0; k < 4; k++) { const akp = a[k][p], akq = a[k][q]; a[k][p] = c * akp - s * akq; a[k][q] = s * akp + c * akq; }
      for (let k = 0; k < 4; k++) { const apk = a[p][k], aqk = a[q][k]; a[p][k] = c * apk - s * aqk; a[q][k] = s * apk + c * aqk; }
      for (let k = 0; k < 4; k++) { const vkp = V[k][p], vkq = V[k][q]; V[k][p] = c * vkp - s * vkq; V[k][q] = s * vkp + c * vkq; }
    }
  }
  let best = 0;
  for (let i = 1; i < 4; i++) if (a[i][i] > a[best][best]) best = i;
  return [V[0][best], V[1][best], V[2][best], V[3][best]];
}

/** Rotation (row-major) that best turns points P onto Q (both centred), Horn's method. */
export function bestRotation(P: number[][], Q: number[][]): number[] {
  const S = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (let n = 0; n < P.length; n++) for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) S[i][j] += P[n][i] * Q[n][j];
  const [[xx, xy, xz], [yx, yy, yz], [zx, zy, zz]] = S;
  const N = [
    [xx + yy + zz, yz - zy, zx - xz, xy - yx],
    [yz - zy, xx - yy - zz, xy + yx, zx + xz],
    [zx - xz, xy + yx, -xx + yy - zz, yz + zy],
    [xy - yx, zx + xz, yz + zy, -xx - yy + zz],
  ];
  const [w, x, y, z] = topEigen4(N);
  return [
    w * w + x * x - y * y - z * z, 2 * (x * y - w * z), 2 * (x * z + w * y),
    2 * (x * y + w * z), w * w - x * x + y * y - z * z, 2 * (y * z - w * x),
    2 * (x * z - w * y), 2 * (y * z + w * x), w * w - x * x - y * y + z * z,
  ];
}

/**
 * A model from a 3D molfile whose first heavy atoms are, in order, the drawn atoms `srcIds`
 * (null where an abbreviation was expanded). It is scaled to the drawing's bond length and
 * turned to match the 2D layout as closely as possible.
 */
export function buildModel(doc: Doc, id: number, atomIds: number[], molfile3d: string, srcIds: (number | null)[]): Model3D {
  const { atoms, bonds } = parseMolfile(molfile3d);
  const heavy = bonds.filter(([i, j]) => atoms[i].el !== "H" && atoms[j].el !== "H");
  const mean = heavy.length ? heavy.reduce((s, [i, j]) => s + Math.hypot(atoms[i].x - atoms[j].x, atoms[i].y - atoms[j].y, atoms[i].z - atoms[j].z), 0) / heavy.length : 1.5;
  const k = 1 / mean;
  const parent = new Map<number, number>();
  for (const [i, j] of bonds) { if (atoms[i].el === "H") parent.set(i, j); if (atoms[j].el === "H") parent.set(j, i); }
  const byId = new Map(doc.atoms.map((a) => [a.id, a]));
  // centre on the matched atoms (or all heavy atoms)
  const matched = atoms.map((_, i) => (i < srcIds.length ? srcIds[i] : null)).map((s, i) => ({ s, i })).filter((m) => m.s !== null && byId.has(m.s!));
  const ref = matched.length >= 3 ? matched.map((m) => m.i) : atoms.map((a, i) => (a.el !== "H" ? i : -1)).filter((i) => i >= 0);
  const c3 = [0, 1, 2].map((d) => ref.reduce((s, i) => s + [atoms[i].x, atoms[i].y, atoms[i].z][d], 0) / ref.length);
  const pts = atoms.map((a, i) => ({ el: a.el, x: (a.x - c3[0]) * k, y: (a.y - c3[1]) * k, z: (a.z - c3[2]) * k, ...(i < srcIds.length && srcIds[i] !== null ? { src: srcIds[i]! } : {}), ...(parent.has(i) ? { parent: parent.get(i)! } : {}) }));
  let rot = IDENTITY;
  if (matched.length >= 3) {
    const set = new Set(atomIds);
    const drawn = doc.atoms.filter((a) => set.has(a.id));
    const cx = drawn.reduce((s, a) => s + a.x, 0) / drawn.length, cy = drawn.reduce((s, a) => s + a.y, 0) / drawn.length;
    const P = matched.map((m) => [pts[m.i].x, pts[m.i].y, pts[m.i].z]);
    const Q = matched.map((m) => { const a = byId.get(m.s!)!; return [a.x - cx, -(a.y - cy), 0]; });
    rot = bestRotation(P, Q);
  }
  return { id, atoms: atomIds, pts, bonds, rot };
}
