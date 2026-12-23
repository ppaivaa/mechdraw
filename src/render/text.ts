import { parseMarkup, type Span } from "../chem/labels";

// Text measurement and layout shared by atom labels and free text. Each span becomes its own
// positioned <text> element, so the output looks the same in browsers, PDF and CDXML.

let ctx: CanvasRenderingContext2D | null | undefined;
const cache = new Map<string, number>();

export function measure(text: string, size: number, font: string, bold = false, italic = false): number {
  const key = `${bold ? "b" : ""}${italic ? "i" : ""}${size}|${font}|${text}`;
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  if (ctx === undefined) {
    try {
      ctx = typeof document !== "undefined" ? document.createElement("canvas").getContext("2d") : null;
    } catch {
      ctx = null;
    }
  }
  let w: number;
  if (ctx) {
    ctx.font = `${italic ? "italic " : ""}${bold ? "bold " : ""}${size}px ${font}`;
    w = ctx.measureText(text).width;
  } else {
    // rough Helvetica metrics when no canvas is available (tests)
    w = [...text].reduce((s, c) => s + (/[il.,:;'|!]/.test(c) ? 0.28 : /[mwMW]/.test(c) ? 0.83 : /[A-Z]/.test(c) ? 0.67 : 0.55), 0) * size;
  }
  cache.set(key, w);
  return w;
}

export interface Run {
  text: string;
  x: number;
  /** baseline offset from the line baseline */
  dy: number;
  size: number;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  w: number;
}

export const SUB_SCALE = 0.7;

/** Lay out spans on one line starting at x = 0. */
export function layoutSpans(spans: Span[], size: number, font: string): { runs: Run[]; width: number } {
  const runs: Run[] = [];
  let x = 0;
  for (const s of spans) {
    const sz = s.kind === "n" ? size : size * SUB_SCALE;
    const dy = s.kind === "sub" ? size * 0.28 : s.kind === "sup" ? -size * 0.42 : 0;
    const w = measure(s.text, sz, font, s.bold, s.italic);
    runs.push({ text: s.text, x, dy, size: sz, bold: s.bold, italic: s.italic, underline: s.underline, w });
    x += w;
  }
  return { runs, width: x };
}

export function layoutMarkup(text: string, size: number, font: string, chemical: boolean) {
  return layoutSpans(parseMarkup(text, chemical), size, font);
}

export function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function runsSVG(runs: Run[], ox: number, oy: number, font: string, fill: string): string {
  return runs
    .map((r) => {
      // leading spaces become an offset: PDF and some renderers drop them from the start of a <text>
      const lead = /^\s+/.exec(r.text)?.[0] ?? "";
      const x = ox + r.x + (lead ? measure(lead, r.size, font, r.bold, r.italic) : 0);
      const t = `<text x="${x.toFixed(2)}" y="${(oy + r.dy).toFixed(2)}" font-family="${esc(font)}" font-size="${r.size.toFixed(2)}"${r.bold ? ' font-weight="bold"' : ""}${r.italic ? ' font-style="italic"' : ""} fill="${fill}">${esc(r.text.slice(lead.length))}</text>`;
      if (!r.underline) return t;
      // drawn as a line, not text-decoration, so PDF and PNG export show it too
      const y = oy + r.dy + r.size * 0.16;
      return t + `<line x1="${(ox + r.x).toFixed(2)}" y1="${y.toFixed(2)}" x2="${(ox + r.x + r.w).toFixed(2)}" y2="${y.toFixed(2)}" stroke="${fill}" stroke-width="${Math.max(0.4, r.size * 0.06).toFixed(2)}"/>`;
    })
    .join("");
}

export const SERIF = "'Times New Roman', Times, 'Liberation Serif', serif";
export const MONO = "'Courier New', Courier, 'Liberation Mono', monospace";

/** The CSS font family for a text box: the style's sans font unless the box asks for serif or mono. */
export function fontFamily(styleFont: string, which?: "sans" | "serif" | "mono"): string {
  return which === "serif" ? SERIF : which === "mono" ? MONO : styleFont;
}
