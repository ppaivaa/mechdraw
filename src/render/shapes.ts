/**
 * Drawn shapes that sit in a box: rectangles, brackets, chemical symbols and orbitals.
 * Each is drawn into the box (x0, y0)-(x1, y1) in SVG units, so the same code draws the
 * canvas, the exports and the tool icons.
 */

export type ShapeGroup = "rect" | "bracket" | "symbol" | "orbital";

export interface ShapeDef {
  id: string;
  name: string;
  group: ShapeGroup;
  /** Size when placed with a click, in bond lengths [w, h]. */
  size: [number, number];
  /** Keep width = height while drawing it. */
  square?: boolean;
  /** Stands on its own: not moved beside the atom it is clicked on. */
  free?: boolean;
}

const R = (id: string, name: string, square = false): ShapeDef => ({ id, name, group: "rect", size: square ? [2, 2] : [3, 2], square });
const B = (id: string, name: string): ShapeDef => ({ id, name, group: "bracket", size: [3, 2.2] });
const S = (id: string, name: string, w = 0.55, h = 0.55): ShapeDef => ({ id, name, group: "symbol", size: [w, h], square: w === h });
const O = (id: string, name: string, w = 1.1, h = 1.1): ShapeDef => ({ id, name, group: "orbital", size: [w, h] });

export const SHAPES: ShapeDef[] = [
  R("rect", "Outline rectangle"), R("rect-dash", "Dashed rectangle"), R("rect-fill", "Filled rectangle"),
  R("rrect", "Outline rounded rectangle"), R("rrect-dash", "Dashed rounded rectangle"), R("rrect-fill", "Filled rounded rectangle"),
  R("square", "Square", true),
  B("br-both", "Brackets, both sides"), B("br-left", "Bracket, left"), B("br-right", "Bracket, right"),
  B("par-both", "Parentheses, both sides"), B("par-left", "Parenthesis, left"), B("par-right", "Parenthesis, right"),
  B("brace-both", "Braces, both sides"), B("brace-left", "Brace, left"), B("brace-right", "Brace, right"),
  B("ts", "Transition state [ ]‡"),
  B("poly-sq", "Polymer brackets [ ]n"), B("poly-par", "Polymer parentheses ( )n"),
  S("sym-cplus", "Circled plus"), S("sym-cminus", "Circled minus"), S("sym-plus", "Plus"), S("sym-minus", "Minus", 0.55, 0.2),
  S("sym-dot", "Radical", 0.22, 0.22), S("sym-dots", "Diradical", 0.8, 0.22), S("sym-lp", "Lone pair", 0.5, 0.22), S("sym-lpbar", "Lone pair bar", 0.5, 0.12),
  S("sym-radcat", "Radical cation", 0.8, 0.45), S("sym-radan", "Radical anion", 0.8, 0.3), S("sym-hdot", "H with radical dot", 0.6, 0.5), S("sym-hdash", "H with bar", 0.7, 0.5),
  S("sym-diamond", "Attachment diamond", 0.4, 0.6), S("sym-star", "Attachment star"), S("sym-wavy", "Wavy attachment", 0.8, 0.25),
  S("sym-bead", "Polymer bead"), S("sym-dagger", "Dagger", 0.3, 0.6), S("sym-ddagger", "Double dagger", 0.3, 0.6),
  S("sym-dplus", "Partial positive δ+", 0.7, 0.5), S("sym-dminus", "Partial negative δ−", 0.7, 0.5),
  { ...S("sym-e", "Electron e⁻", 0.8, 0.8), free: true }, { ...S("sym-bolt", "Electricity", 0.7, 1.1), free: true }, { ...S("sym-hv", "Light hν", 1.9, 0.9), free: true },
  { ...S("sym-chelate", "Chelating ligand", 2.4, 1.2), free: true }, { ...S("sym-sphere", "Sphere (particle, support)", 1.6, 1.6), free: true },
  O("orb-s", "s orbital", 0.9, 0.9), O("orb-sigma", "σ orbital", 1.3, 0.7), O("orb-lobe", "Single lobe", 0.8, 0.8), O("orb-p", "p orbital", 1.6, 0.8),
  O("orb-sp3", "sp³ hybrid", 1.6, 0.8), O("orb-dxy", "dxy orbital", 1.2, 1.2), O("orb-dz2", "dz² orbital", 1.2, 1.2),
];
export const SHAPE = new Map(SHAPES.map((s) => [s.id, s]));

const f = (n: number) => (Math.round(n * 100) / 100).toString();

/** One lobe pointing along +x from the origin, length l, half-width h (teardrop). */
function lobe(cx: number, cy: number, ang: number, l: number, h: number): string {
  const c = Math.cos(ang), s = Math.sin(ang);
  const P = (x: number, y: number) => `${f(cx + x * c - y * s)} ${f(cy + x * s + y * c)}`;
  return `M${P(0, 0)} C${P(l * 0.25, h * 1.25)} ${P(l * 1.05, h * 1.15)} ${P(l, 0)} C${P(l * 1.05, -h * 1.15)} ${P(l * 0.25, -h * 1.25)} ${P(0, 0)} Z`;
}

/**
 * SVG for a shape in the box. `w` is the stroke width, `col` the colour, `font` the label font
 * (for H, δ). Filled lobes of orbitals use `col`; the other phase is white with an outline.
 */
export function shapeSVG(id: string, x0: number, y0: number, x1: number, y1: number, col: string, w: number, font = "Arial, Helvetica, sans-serif", fill?: string, label?: string): string {
  const L = Math.min(x0, x1), T = Math.min(y0, y1), W = Math.abs(x1 - x0) || 1, H = Math.abs(y1 - y0) || 1;
  const cx = L + W / 2, cy = T + H / 2, m = Math.min(W, H);
  const st = `stroke="${col}" stroke-width="${f(w)}" fill="none" stroke-linecap="round" stroke-linejoin="round"`;
  const solid = `fill="${col}" stroke="none"`;
  const fl = fill ?? col;
  const dash = ` stroke-dasharray="${f(w * 3.5)} ${f(w * 2.5)}"`;
  const rx = Math.min(W, H) * 0.18;
  switch (id) {
    case "rect": return `<rect x="${f(L)}" y="${f(T)}" width="${f(W)}" height="${f(H)}" ${st}/>`;
    case "rect-dash": return `<rect x="${f(L)}" y="${f(T)}" width="${f(W)}" height="${f(H)}" ${st}${dash}/>`;
    case "rect-fill": return `<rect x="${f(L)}" y="${f(T)}" width="${f(W)}" height="${f(H)}" fill="${fl}" stroke="${col}" stroke-width="${f(w)}"/>`;
    case "rrect": return `<rect x="${f(L)}" y="${f(T)}" width="${f(W)}" height="${f(H)}" rx="${f(rx)}" ${st}/>`;
    case "rrect-dash": return `<rect x="${f(L)}" y="${f(T)}" width="${f(W)}" height="${f(H)}" rx="${f(rx)}" ${st}${dash}/>`;
    case "rrect-fill": return `<rect x="${f(L)}" y="${f(T)}" width="${f(W)}" height="${f(H)}" rx="${f(rx)}" fill="${fl}" stroke="${col}" stroke-width="${f(w)}"/>`;
    case "square": return `<rect x="${f(cx - m / 2)}" y="${f(cy - m / 2)}" width="${f(m)}" height="${f(m)}" ${st}/>`;
  }
  // brackets: tick length relative to height
  const tk = Math.min(W * 0.12, H * 0.1);
  const sq = (x: number, dir: 1 | -1) => `<path d="M${f(x + dir * tk)} ${f(T)} L${f(x)} ${f(T)} L${f(x)} ${f(T + H)} L${f(x + dir * tk)} ${f(T + H)}" ${st}/>`;
  const par = (x: number, dir: 1 | -1) => `<path d="M${f(x + dir * tk * 1.2)} ${f(T)} Q${f(x - dir * tk * 0.6)} ${f(cy)} ${f(x + dir * tk * 1.2)} ${f(T + H)}" ${st}/>`;
  const brace = (x: number, dir: 1 | -1) => {
    const a = tk * 0.9;
    return `<path d="M${f(x + dir * a)} ${f(T)} Q${f(x)} ${f(T)} ${f(x)} ${f(T + H * 0.12)} L${f(x)} ${f(cy - H * 0.08)} Q${f(x)} ${f(cy)} ${f(x - dir * a)} ${f(cy)} Q${f(x)} ${f(cy)} ${f(x)} ${f(cy + H * 0.08)} L${f(x)} ${f(T + H * 0.88)} Q${f(x)} ${f(T + H)} ${f(x + dir * a)} ${f(T + H)}" ${st}/>`;
  };
  const R0 = L + W;
  switch (id) {
    case "br-both": return sq(L, 1) + sq(R0, -1);
    case "br-left": return sq(L, 1);
    case "br-right": return sq(R0, -1);
    case "par-both": return par(L, 1) + par(R0, -1);
    case "par-left": return par(L, 1);
    case "par-right": return par(R0, -1);
    case "brace-both": return brace(L, 1) + brace(R0, -1);
    case "brace-left": return brace(L, 1);
    case "brace-right": return brace(R0, -1);
    case "poly-sq":
    case "poly-par": {
      // repeat unit: the count (n, 3, 10–20…) as an italic subscript after the closing bracket
      const fs = Math.max(H * 0.2, w * 6);
      const txt = (label ?? "n").replace(/&/g, "&amp;").replace(/</g, "&lt;");
      const n = `<text x="${f(R0 + fs * 0.2)}" y="${f(T + H + fs * 0.25)}" font-size="${f(fs)}" font-family="${font}" font-style="${/^[a-z]$/i.test(txt) ? "italic" : "normal"}" fill="${col}">${txt}</text>`;
      return (id === "poly-sq" ? sq(L, 1) + sq(R0, -1) : par(L, 1) + par(R0, -1)) + n;
    }
    case "ts": {
      const fs = Math.max(H * 0.22, w * 6);
      return sq(L, 1) + sq(R0, -1) + `<text x="${f(R0 + fs * 0.15)}" y="${f(T + fs * 0.75)}" font-size="${f(fs)}" font-family="${font}" fill="${col}">‡</text>`;
    }
  }
  // symbols
  const r = m / 2;
  const text = (s: string, x: number, y: number, size: number, weight = "normal") => `<text x="${f(x)}" y="${f(y)}" font-size="${f(size)}" font-family="${font}" font-weight="${weight}" fill="${col}" text-anchor="middle">${s}</text>`;
  const dot = (x: number, y: number, rr: number) => `<circle cx="${f(x)}" cy="${f(y)}" r="${f(rr)}" ${solid}/>`;
  const plus = (x: number, y: number, s: number) => `<path d="M${f(x - s)} ${f(y)} H${f(x + s)} M${f(x)} ${f(y - s)} V${f(y + s)}" ${st}/>`;
  const minus = (x: number, y: number, s: number) => `<path d="M${f(x - s)} ${f(y)} H${f(x + s)}" ${st}/>`;
  switch (id) {
    case "sym-cplus": return `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(r - w / 2)}" ${st}/>` + plus(cx, cy, r * 0.55);
    case "sym-cminus": return `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(r - w / 2)}" ${st}/>` + minus(cx, cy, r * 0.55);
    case "sym-plus": return plus(cx, cy, r * 0.9);
    case "sym-minus": return minus(cx, cy, W / 2 * 0.9);
    case "sym-dot": return dot(cx, cy, r * 0.9);
    case "sym-dots": return dot(L + H / 2, cy, H * 0.45) + dot(R0 - H / 2, cy, H * 0.45);
    case "sym-lp": return dot(L + H / 2, cy, H * 0.45) + dot(R0 - H / 2, cy, H * 0.45);
    case "sym-lpbar": return `<path d="M${f(L)} ${f(cy)} H${f(R0)}" ${st} stroke-width="${f(Math.max(w, H * 0.5))}"/>`;
    case "sym-radcat": return dot(L + W * 0.12, cy, H * 0.14) + plus(L + W * 0.7, cy, H * 0.45);
    case "sym-radan": return dot(L + W * 0.12, cy, H * 0.22) + minus(L + W * 0.7, cy, W * 0.28);
    case "sym-hdot": return text("H", L + W * 0.38, T + H * 0.95, H * 1.15, "bold") + dot(L + W * 0.86, T + H * 0.18, H * 0.11);
    case "sym-hdash": return text("H", L + W * 0.33, T + H * 0.95, H * 1.15, "bold") + `<path d="M${f(L + W * 0.7)} ${f(T + H * 0.08)} H${f(R0)}" ${st}/>`;
    case "sym-diamond": return `<path d="M${f(cx)} ${f(T)} L${f(R0)} ${f(cy)} L${f(cx)} ${f(T + H)} L${f(L)} ${f(cy)} Z" ${st}/>`;
    case "sym-star": {
      let d = "";
      for (let i = 0; i < 5; i++) { const a = -Math.PI / 2 + (i * 2 * Math.PI) / 5; d += `M${f(cx)} ${f(cy)} L${f(cx + Math.cos(a) * r)} ${f(cy + Math.sin(a) * r)} `; }
      return `<path d="${d}" ${st}/>`;
    }
    case "sym-wavy": {
      const n = 3, seg = W / n;
      let d = `M${f(L)} ${f(cy)}`;
      for (let i = 0; i < n; i++) d += ` q${f(seg / 4)} ${f(-H / 2)} ${f(seg / 2)} 0 t${f(seg / 2)} 0`;
      return `<path d="${d}" ${st}/>`;
    }
    case "sym-bead": { const k = r * 0.68; return `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(r - w / 2)}" ${st}/><path d="M${f(cx - k)} ${f(cy - k)} L${f(cx + k)} ${f(cy + k)} M${f(cx + k)} ${f(cy - k)} L${f(cx - k)} ${f(cy + k)}" ${st}/>`; }
    case "sym-dagger": return `<path d="M${f(cx)} ${f(T)} V${f(T + H)} M${f(L)} ${f(T + H * 0.3)} H${f(R0)}" ${st}/>`;
    case "sym-ddagger": return `<path d="M${f(cx)} ${f(T)} V${f(T + H)} M${f(L)} ${f(T + H * 0.3)} H${f(R0)} M${f(L)} ${f(T + H * 0.6)} H${f(R0)}" ${st}/>`;
    case "sym-dplus": return text("δ+", cx, T + H * 0.85, H * 1.05);
    case "sym-e": {
      const s = H * 0.62;
      return `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(r - w / 2)}" ${st}/>` + text("e", cx - s * 0.17, cy + s * 0.27, s) + minus(cx + s * 0.33, cy - s * 0.28, s * 0.17);
    }
    case "sym-bolt": {
      const p = BOLT.map(([x, y]) => `${f(L + x * W)} ${f(T + y * H)}`);
      return `<path d="M${p.join(" L")} Z" ${solid}/>`;
    }
    case "sym-hv": {
      const d = hvWave(L, T, W, H).map((q, i) => (i ? `C${q.map((p) => `${f(p[0])} ${f(p[1])}`).join(" ")}` : `M${f(q[0][0])} ${f(q[0][1])}`)).join(" "), y = T + H * 0.74, h = Math.min(H * 0.34, W * 0.18);
      return `<path d="${d}" ${st}/><path d="M${f(R0)} ${f(y)} L${f(R0 - h)} ${f(y - h * 0.45)} L${f(R0 - h)} ${f(y + h * 0.45)} Z" ${solid}/>` + text("hν", cx, T + H * 0.38, H * 0.5);
    }
    case "sym-chelate": {
      const { size, ends, arc } = chelate(L, T, W, H, label);
      return `<path d="M${f(arc[0][0])} ${f(arc[0][1])} C${arc.slice(1).map((p) => `${f(p[0])} ${f(p[1])}`).join(" ")}" ${st}/>` + ends.map((e) => text(e.text.replace(/&/g, "&amp;").replace(/</g, "&lt;"), e.x, e.y + size * 0.36, size)).join("");
    }
    case "sym-sphere": return sphereSteps(col).map(({ c, k }) => `<circle cx="${f(cx - r * 0.3 * (1 - k))}" cy="${f(cy - r * 0.34 * (1 - k))}" r="${f(r * k)}" fill="${c}"/>`).join("");
    case "sym-dminus": return text("δ−", cx, T + H * 0.85, H * 1.05);
  }
  // orbitals: filled phase in the colour, the other phase white with an outline
  const filled = `fill="${col}" stroke="${col}" stroke-width="${f(w)}" stroke-linejoin="round"`;
  const open = `fill="#ffffff" stroke="${col}" stroke-width="${f(w)}" stroke-linejoin="round"`;
  const ang = Math.atan2(H, W) * 0; // axis along the box's width
  switch (id) {
    case "orb-s": return `<ellipse cx="${f(cx)}" cy="${f(cy)}" rx="${f(W / 2 - w)}" ry="${f(H / 2 - w)}" ${filled}/>`;
    case "orb-sigma": return `<ellipse cx="${f(cx)}" cy="${f(cy)}" rx="${f(W / 2 - w)}" ry="${f(H / 2 - w)}" ${filled}/>`;
    case "orb-lobe": return `<path d="${lobe(L + w, cy, ang, W - 2 * w, H * 0.42)}" ${filled}/>`;
    case "orb-p": return `<path d="${lobe(cx, cy, Math.PI, W / 2 - w, H * 0.42)}" ${open}/><path d="${lobe(cx, cy, 0, W / 2 - w, H * 0.42)}" ${filled}/>`;
    case "orb-sp3": return `<path d="${lobe(L + W * 0.3, cy, Math.PI, W * 0.3 - w, H * 0.22)}" ${open}/><path d="${lobe(L + W * 0.3, cy, 0, W * 0.7 - w, H * 0.45)}" ${filled}/>`;
    case "orb-dxy": {
      const l = m / 2 - w, h = m * 0.17;
      return [0, 1, 2, 3].map((i) => `<path d="${lobe(cx, cy, (i * Math.PI) / 2 - Math.PI / 2, l, h)}" ${i % 2 ? open : filled}/>`).join("");
    }
    case "orb-dz2": {
      const l = m / 2 - w, h = m * 0.2;
      return `<path d="${lobe(cx, cy, Math.PI / 4 + Math.PI, l, h)}" ${filled}/><path d="${lobe(cx, cy, Math.PI / 4, l, h)}" ${filled}/>`
        + `<ellipse cx="${f(cx)}" cy="${f(cy)}" rx="${f(m * 0.32)}" ry="${f(m * 0.12)}" transform="rotate(-45 ${f(cx)} ${f(cy)})" ${open}/>`;
    }
  }
  return `<rect x="${f(L)}" y="${f(T)}" width="${f(W)}" height="${f(H)}" ${st}${dash}/>`;
}

const BOLT: [number, number][] = [[0.62, 0], [0.08, 0.56], [0.44, 0.56], [0.3, 1], [0.92, 0.38], [0.54, 0.38]];
export const boltPoints = (L: number, T: number, W: number, H: number) => BOLT.map(([x, y]) => ({ x: L + x * W, y: T + y * H }));

/** The wave of hν: a start point, then Bézier segments. */
export function hvWave(L: number, T: number, W: number, H: number): [number, number][][] {
  const n = 3, y = T + H * 0.74, seg = (W * 0.84) / n / 2, out: [number, number][][] = [[[L, y]]];
  for (let i = 0; i < n * 2; i++) { const x = L + i * seg, h = (i % 2 ? 1 : -1) * H * 0.3; out.push([[x + seg * 0.36, y + h], [x + seg * 0.64, y + h], [x + seg, y]]); }
  return out;
}

/** A chelating ligand: two donor atoms joined by an arch. `label` holds the donors, e.g. "N,O". */
export function chelate(L: number, T: number, W: number, H: number, label?: string) {
  const [a, b] = (label ?? "N,N").split(/[,;/ ]+/).filter(Boolean), size = Math.min(H * 0.5, W * 0.3), y = T + H - size / 2;
  return {
    size, ends: [{ text: a ?? "N", x: L + size * 0.4, y }, { text: b ?? a ?? "N", x: L + W - size * 0.4, y }],
    arc: [[L + size * 0.5, y - size * 0.6], [L + W * 0.2, T - H * 0.08], [L + W * 0.8, T - H * 0.08], [L + W - size * 0.5, y - size * 0.6]] as [number, number][],
  };
}

/** Discs from dark to light that shade a sphere without gradients, which some formats lose. */
export function sphereSteps(col: string): { c: string; k: number }[] {
  const base = /^#(000000|000)$/.test(col) || !/^#[0-9a-f]{6}$/i.test(col) ? "#8296AD" : col, v = [1, 3, 5].map((i) => parseInt(base.slice(i, i + 2), 16));
  return Array.from({ length: 12 }, (_, i) => {
    const t = (i / 11) * 0.8, c = "#" + v.map((x) => Math.round(x * (0.82 + 0.18 * Math.min(1, i / 4)) + (255 - x) * t * t).toString(16)).map((x) => x.slice(-2).padStart(2, "0")).join("");
    return { c, k: 1 - (i / 11) * 0.88 };
  });
}

/** A 24×24 tool icon for a shape. */
export function shapeIcon(id: string): string {
  const d = SHAPE.get(id)!;
  const [w, h] = d.size;
  const k = 18 / Math.max(w, h);
  const W = w * k, H = h * k;
  return shapeSVG(id, 12 - W / 2, 12 - H / 2, 12 + W / 2, 12 + H / 2, "currentColor", 1.5, "system-ui, sans-serif");
}
