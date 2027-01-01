import { strFromU8, strToU8, unzlibSync, zlibSync } from "fflate";
import type { Doc } from "../model/types";
import { emptyDoc } from "../model/doc";
import { packPictures, unpackPictures } from "../model/pictures";
import { pngChunk } from "./png";

// The drawing inside its own exported figure. A PNG, SVG or PDF carries a compressed copy of the
// drawing where viewers ignore it, so the figure itself can be opened again and edited.

const MARK = "mechdraw-drawing:1:";
const FOUND = /mechdraw-drawing:1:([A-Za-z0-9+/]+=*)/;

function toBase64(b: Uint8Array): string {
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

/** The drawing as text that can sit in any file. */
export function drawingText(doc: Doc): string {
  return MARK + toBase64(zlibSync(strToU8(JSON.stringify({ app: "mechdraw", ...packPictures(doc) })), { level: 9 }));
}

/** The drawing's JSON from a figure's bytes, or null if the figure has none. */
export function drawingIn(bytes: Uint8Array): string | null {
  // the mark is plain ASCII in all three formats: look for it before turning the whole file into text
  const m = strToU8(MARK);
  for (let i = 0; i + m.length < bytes.length; i++) {
    if (bytes[i] !== m[0] || !m.every((c, k) => bytes[i + k] === c)) continue;
    let j = i + m.length;
    while (j < bytes.length && /[A-Za-z0-9+/=]/.test(String.fromCharCode(bytes[j]))) j++;
    const hit = FOUND.exec(strFromU8(bytes.subarray(i, j), true));
    if (!hit) continue;
    try {
      return strFromU8(unzlibSync(Uint8Array.from(atob(hit[1]), (c) => c.charCodeAt(0))));
    } catch { /* damaged: keep looking */ }
  }
  return null;
}

/** Put the drawing in an SVG's metadata. */
export const intoSVG = (svg: string, doc: Doc): string => svg.replace(/(<svg [^>]*>)/, `$1<metadata>${drawingText(doc)}</metadata>`);

/** Put the drawing in a PNG, as a text chunk before the picture data. */
export function intoPNG(png: Uint8Array, doc: Doc): Uint8Array {
  const chunk = pngChunk("tEXt", strToU8(`mechdraw\0${drawingText(doc)}`));
  const out = new Uint8Array(png.length + chunk.length);
  out.set(png.subarray(0, 33)); // signature and IHDR
  out.set(chunk, 33);
  out.set(png.subarray(33), 33 + chunk.length);
  return out;
}

const TEXT_KEYS = new Set(["text", "label", "tag", "name", "font", "sign", "fmt", "above", "below", "app"]);

/** Text fields are escaped when drawn; anything else has no business holding markup. */
function plain(x: unknown, key = ""): unknown {
  if (typeof x === "string") return TEXT_KEYS.has(key) ? x : x.replace(/[<>"&]/g, "");
  if (Array.isArray(x)) return x.map((y) => plain(y, key));
  if (x && typeof x === "object") return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, k === "pictures" ? v : plain(v, k)]));
  return x;
}

/** A drawing from the JSON of a .mechdraw file or of an exported figure. */
export function parseDrawing(text: string): Doc {
  const o = plain(JSON.parse(text)) as Doc & { app?: string };
  delete o.app;
  const d = { ...emptyDoc(), ...o } as Doc;
  d.style = { ...emptyDoc().style, ...o.style };
  return unpackPictures(d);
}
