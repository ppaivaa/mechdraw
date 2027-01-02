import { isElement } from "../model/elements";
import type { Atom } from "../model/types";
import { condensed, turnedRound } from "./condensed";
import { ABBREVIATIONS } from "./abbreviations";

/**
 * What typing `text` onto an atom means: an element (with optional H count and charge, e.g. "NH3+"),
 * a known group abbreviation (CO2Me), or a free text label (Ser_nuc, His^41, "(...)").
 */
export function interpretLabel(raw: string): Partial<Atom> {
  const text = raw.trim();
  const reset: Partial<Atom> = { label: undefined, hCount: undefined, charge: undefined, el: "C", noCheck: undefined };
  if (!text) return reset;
  // lowercase single letters as element shortcuts (n, o, s...)
  if (/^[a-z]$/.test(text) && isElement(text.toUpperCase())) return { ...reset, el: text.toUpperCase() };
  // element, optional H count, optional charge: N, Cl, NH2, OH, NH3+, O-, Fe2+, Zn^{2+}
  const m = /^([A-Z][a-z]?)(H(\d*))?(?:\^?\{?(\d*)([+-])\}?)?$/.exec(text);
  if (m && isElement(m[1])) {
    const out: Partial<Atom> = { ...reset, el: m[1] };
    if (m[2]) out.hCount = m[3] ? parseInt(m[3], 10) : 1;
    if (m[5]) out.charge = (m[4] ? parseInt(m[4], 10) : 1) * (m[5] === "+" ? 1 : -1);
    if (m[1] === "H" && !m[2]) out.hCount = 0;
    return out;
  }
  // reversed hydrogens: HO, H2N, H3N+
  const r = /^H(\d*)([A-Z][a-z]?)([+-]?)$/.exec(text);
  if (r && isElement(r[2]) && r[2] !== "H") {
    const out: Partial<Atom> = { ...reset, el: r[2], hCount: r[1] ? parseInt(r[1], 10) : 1 };
    if (r[3]) out.charge = r[3] === "+" ? 1 : -1;
    return out;
  }
  if (ABBREVIATIONS[text]) return { ...reset, el: "C", label: text };
  for (const [k, v] of Object.entries(ABBREVIATIONS)) if (v.rev === text) return { ...reset, el: "C", label: k };
  // condensed formulas, as typed or from the far end (H3COOC)
  if (condensed(text)) return { ...reset, el: "C", label: text };
  const fwd = turnedRound(text);
  if (fwd) return { ...reset, el: "C", label: fwd };
  return { ...reset, el: "*", label: text, noCheck: true };
}

export interface Span {
  text: string;
  kind: "n" | "sub" | "sup";
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
}

/**
 * Split label markup into spans. `_x`/`_{xy}` subscript, `^x`/`^{xy}` superscript, `**b**` bold,
 * `__u__` underline and, outside chemical labels, `*i*` italic.
 * With `chemical` set (atom labels, formulas), bare digits after a letter or ")" become subscripts
 * and a trailing +/- becomes a superscript, so "CO2Me" reads CO₂Me and "NH3+" NH₃⁺.
 */
export function parseMarkup(src: string, chemical: boolean): Span[] {
  const out: Span[] = [];
  let bold = false, italic = false, underline = false;
  const push = (text: string, kind: Span["kind"]) => {
    if (!text) return;
    const last = out[out.length - 1];
    if (last && last.kind === kind && !!last.bold === bold && !!last.italic === italic && !!last.underline === underline) last.text += text;
    else out.push({ text, kind, bold: bold || undefined, italic: italic || undefined, underline: underline || undefined });
  };
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (src.startsWith("**", i)) {
      bold = !bold;
      i += 2;
      continue;
    }
    if (src.startsWith("__", i)) {
      underline = !underline;
      i += 2;
      continue;
    }
    if (c === "*" && !chemical && (italic || src.indexOf("*", i + 1) > i + 1)) {
      italic = !italic;
      i++;
      continue;
    }
    if ((c === "_" || c === "^") && i + 1 < src.length) {
      const kind = c === "_" ? "sub" : "sup";
      if (src[i + 1] === "{") {
        const j = src.indexOf("}", i + 2);
        const end = j < 0 ? src.length : j;
        push(src.slice(i + 2, end), kind);
        i = end + 1;
      } else {
        // a run of letters/digits or a single sign
        let j = i + 1;
        if (/[+\-−]/.test(src[j])) j++;
        else while (j < src.length && /[\p{L}\p{N}]/u.test(src[j])) j++;
        push(src.slice(i + 1, j), kind);
        i = j;
      }
      continue;
    }
    if (chemical && /\d/.test(c) && i > 0 && /[A-Za-z)\]]/.test(src[i - 1])) {
      let j = i;
      while (j < src.length && /\d/.test(src[j])) j++;
      // digits followed by a sign at the end are a charge: "Fe2+" -> Fe²⁺
      if (/^[+-]$/.test(src.slice(j))) {
        push(src.slice(i, j + 1).replace("-", "−"), "sup");
        i = j + 1;
      } else {
        push(src.slice(i, j), "sub");
        i = j;
      }
      continue;
    }
    if (chemical && /[+-]/.test(c) && i === src.length - 1 && i > 0) {
      push(c === "-" ? "−" : "+", "sup");
      i++;
      continue;
    }
    push(c, "n");
    i++;
  }
  return out;
}
