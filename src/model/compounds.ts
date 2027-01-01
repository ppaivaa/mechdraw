import type { Doc, TextBox } from "./types";

// Compound numbers (1, 2a, 2b). A number is a caption that knows which compound it stands for; what it
// reads is worked out from the order of the numbers on the page, left to right and top to bottom.

type Numbered = TextBox & { cpd: NonNullable<TextBox["cpd"]> };

/** Numbers whose heights differ by less than this (bond lengths) are on the same row. */
const ROW = 2.5;

/** The compound numbers in reading order. */
export function numbered(doc: Doc): Numbered[] {
  const all = doc.texts.filter((t): t is Numbered => !!t.cpd).sort((a, b) => a.y - b.y || a.x - b.x);
  const rows: Numbered[][] = [];
  for (const t of all) {
    const row = rows[rows.length - 1];
    if (row && t.y - row[0].y < ROW) row.push(t);
    else rows.push([t]);
  }
  return rows.flatMap((r) => r.sort((a, b) => a.x - b.x));
}

/** 0, 1, … 25, 26 as a, b, … z, aa. */
const letters = (i: number): string => (i >= 26 ? letters(Math.floor(i / 26) - 1) : "") + String.fromCharCode(97 + (i % 26));

/** What each number reads, by caption id. */
export function compoundNumbers(doc: Doc): Map<number, string> {
  const numbers = new Map<number, number>(), variants = new Map<number, number[]>();
  const out = new Map<number, string>();
  for (const t of numbered(doc)) {
    const { n, v } = t.cpd;
    if (!numbers.has(n)) numbers.set(n, (doc.firstCpd ?? 1) + numbers.size);
    let s = String(numbers.get(n));
    if (v !== undefined) {
      const seen = variants.get(n) ?? [];
      if (!seen.includes(v)) seen.push(v);
      variants.set(n, seen);
      s += letters(seen.indexOf(v));
    }
    out.set(t.id, s);
  }
  return out;
}

/** Write the current numbers into the captions; drop the numbers of molecules that are gone. */
export function renumber(doc: Doc): void {
  if (!doc.texts.some((t) => t.cpd)) return;
  const atoms = new Set(doc.atoms.map((a) => a.id));
  doc.texts = doc.texts.filter((t) => t.cpd?.atom === undefined || atoms.has(t.cpd.atom));
  const now = compoundNumbers(doc);
  for (const t of doc.texts) if (t.cpd) t.text = t.cpd.fmt.replace("#", now.get(t.id)!);
}

/** A new compound (or variant) id, unlike any other, so numbers copied between drawings stay apart. */
export const newCompound = (): number => 1 + Math.floor(Math.random() * 2 ** 40);

/** Make `t` a variant of the compound `of`: both then carry letters (2a, 2b). */
export function makeVariant(doc: Doc, t: TextBox, of: TextBox): void {
  if (!t.cpd || !of.cpd) return;
  if (of.cpd.v === undefined) {
    const v = newCompound();
    for (const x of doc.texts) if (x.cpd?.n === of.cpd.n && x.cpd.v === undefined) x.cpd.v = v;
  }
  t.cpd.n = of.cpd.n;
  t.cpd.v = newCompound();
}

/** After a caption was retyped: keep the number if it is still in there, else it becomes plain text. */
export function retyped(t: TextBox, text: string, current: string): void {
  t.text = text;
  if (!t.cpd) return;
  const at = new RegExp(`(?<![\\w])${current}(?![\\w])`).exec(text);
  if (at) t.cpd.fmt = text.slice(0, at.index).replace(/#/g, "") + "#" + text.slice(at.index + current.length).replace(/#/g, "");
  else delete t.cpd;
}
