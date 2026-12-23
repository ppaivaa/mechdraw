import { parseMarkup, type Span } from "../chem/labels";

/**
 * A small WYSIWYG editor for labels and captions: the person sees subscripts, superscripts,
 * bold, italic and underline while typing, and the text is stored as mechdraw markup
 * (`_{sub}`, `^{sup}`, `**bold**`, `*italic*`, `__underline__`).
 */

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Markup to editor HTML. Only explicit markup is formatted, so "CO2Me" stays as typed. */
export function markupToHtml(src: string, italic = true): string {
  return src.split("\n").map((line) => {
    // keep a literal "*" in labels where it is not italic markup
    const spans = parseMarkup(italic ? line : line.replace(/(?<!\*)\*(?!\*)/g, "\u0000"), false);
    return spans.map((s) => {
      let h = esc(s.text.replace(/\u0000/g, "*"));
      if (s.kind === "sub") h = `<sub>${h}</sub>`;
      if (s.kind === "sup") h = `<sup>${h}</sup>`;
      if (s.underline) h = `<u>${h}</u>`;
      if (s.italic) h = `<i>${h}</i>`;
      if (s.bold) h = `<b>${h}</b>`;
      return h;
    }).join("");
  }).join("<br>");
}

interface Style { kind: Span["kind"]; bold: boolean; italic: boolean; underline: boolean }

/** Editor DOM back to markup. */
export function htmlToMarkup(root: Node): string {
  const runs: (Span | "\n")[] = [];
  const walk = (n: Node, st: Style) => {
    if (n.nodeType === Node.TEXT_NODE) {
      const text = (n.textContent ?? "").replace(/\u00a0/g, " ").replace(/\u200b/g, "");
      if (text) runs.push({ text, kind: st.kind, bold: st.bold || undefined, italic: st.italic || undefined, underline: st.underline || undefined });
      return;
    }
    if (!(n instanceof HTMLElement)) return;
    const tag = n.tagName;
    if (tag === "BR") { runs.push("\n"); return; }
    const s = { ...st };
    if (tag === "B" || tag === "STRONG") s.bold = true;
    if (tag === "I" || tag === "EM") s.italic = true;
    if (tag === "U") s.underline = true;
    if (tag === "SUB") s.kind = "sub";
    if (tag === "SUP") s.kind = "sup";
    const cs = n.style;
    if (cs.fontWeight === "bold" || parseInt(cs.fontWeight, 10) >= 600) s.bold = true;
    if (cs.fontWeight === "normal") s.bold = false;
    if (cs.fontStyle === "italic") s.italic = true;
    if (/underline/.test(cs.textDecoration || cs.textDecorationLine)) s.underline = true;
    if (cs.verticalAlign === "sub") s.kind = "sub";
    if (cs.verticalAlign === "super") s.kind = "sup";
    const block = (tag === "DIV" || tag === "P") && n !== root;
    if (block && runs.length && runs[runs.length - 1] !== "\n") runs.push("\n");
    n.childNodes.forEach((c) => walk(c, s));
  };
  walk(root, { kind: "n", bold: false, italic: false, underline: false });
  // merge neighbours with the same style, then write markup
  let out = "";
  let prev: Span | null = null;
  const merged: (Span | "\n")[] = [];
  for (const r of runs) {
    if (r !== "\n" && prev && prev.kind === r.kind && !!prev.bold === !!r.bold && !!prev.italic === !!r.italic && !!prev.underline === !!r.underline) { prev.text += r.text; continue; }
    const c = r === "\n" ? r : { ...r };
    merged.push(c);
    prev = c === "\n" ? null : c;
  }
  for (const r of merged) {
    if (r === "\n") { out += "\n"; continue; }
    let t = r.kind === "sub" ? `_{${r.text}}` : r.kind === "sup" ? `^{${r.text}}` : r.text;
    if (r.underline) t = `__${t}__`;
    if (r.italic) t = `*${t}*`;
    if (r.bold) t = `**${t}**`;
    out += t;
  }
  return out.replace(/\n+$/, "");
}

export type RichCommand = "bold" | "italic" | "underline" | "subscript" | "superscript";

/** A contenteditable box showing `markup` formatted. */
export function createRichEditor(markup: string, opts: { multiline: boolean; italic?: boolean; placeholder?: string }) {
  const el = document.createElement("div");
  el.className = "label-editor rich";
  el.contentEditable = "true";
  el.spellcheck = false;
  el.innerHTML = markupToHtml(markup, opts.italic ?? true);
  if (opts.placeholder) el.dataset.placeholder = opts.placeholder;
  const sync = () => el.classList.toggle("empty", !el.textContent);
  sync();
  el.addEventListener("input", sync);
  // paste as plain text
  el.addEventListener("paste", (e) => {
    e.preventDefault();
    const t = e.clipboardData?.getData("text/plain") ?? "";
    document.execCommand("insertText", false, opts.multiline ? t : t.replace(/\s*\n\s*/g, " "));
  });
  el.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.shiftKey && opts.multiline) { e.preventDefault(); document.execCommand("insertLineBreak"); }
    const mod = e.metaKey || e.ctrlKey;
    if (mod && /^[biu]$/i.test(e.key)) { e.preventDefault(); document.execCommand({ b: "bold", i: "italic", u: "underline" }[e.key.toLowerCase()]!); }
    if (mod && e.key === "=") { e.preventDefault(); document.execCommand(e.shiftKey ? "superscript" : "subscript"); }
  });
  return {
    el,
    value: () => htmlToMarkup(el),
    hasSelection: () => {
      const s = window.getSelection();
      return !!s && !s.isCollapsed && el.contains(s.anchorNode);
    },
    command: (c: RichCommand) => { el.focus(); document.execCommand(c); sync(); },
    selectAll: () => {
      const r = document.createRange();
      r.selectNodeContents(el);
      const s = window.getSelection()!;
      s.removeAllRanges();
      s.addRange(r);
    },
    caretToEnd: () => {
      const r = document.createRange();
      r.selectNodeContents(el);
      r.collapse(false);
      const s = window.getSelection()!;
      s.removeAllRanges();
      s.addRange(r);
    },
  };
}
export type RichEditor = ReturnType<typeof createRichEditor>;
