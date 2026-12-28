// ChemDraw binary (.cdx) → CDXML text, so .cdx files go through the same reader as .cdxml.
//
// A .cdx file is a 22-byte header followed by a tree of tagged records (little-endian):
//   object:   UINT16 tag (≥ 0x8000), UINT32 id, then its properties and child objects, then UINT16 0
//   property: UINT16 tag (< 0x8000), UINT16 length (0xFFFF → UINT32 length follows), data
// Tag numbers and enum values follow the published CDX format (CDXConstants.h). Only what the CDXML
// reader uses is translated; everything else is skipped.

const OBJECTS: Record<number, string> = {
  0x8000: "CDXML", 0x8001: "page", 0x8002: "group", 0x8003: "fragment", 0x8004: "n", 0x8005: "b",
  0x8006: "t", 0x8007: "graphic", 0x8008: "curve", 0x8027: "arrow", 0x8021: "arrow",
};

const NODE_TYPES = ["Unspecified", "Element", "ElementList", "ElementListNickname", "Nickname", "Fragment", "Formula", "GenericNickname", "AnonymousAlternativeGroup", "NamedAlternativeGroup", "MultiAttachment", "VariableAttachment", "ExternalConnectionPoint", "LinkNode"];
const RADICALS = ["None", "Singlet", "Doublet", "Triplet"];
const BOND_DISPLAY = ["Solid", "Dash", "Hash", "WedgedHashBegin", "WedgedHashEnd", "Bold", "WedgeBegin", "WedgeEnd", "Wavy", "HollowWedgeBegin", "HollowWedgeEnd", "WavyWedgeBegin", "WavyWedgeEnd", "Dot", "DashDot"];
const GRAPHIC_TYPES = ["Undefined", "Line", "Arc", "Rectangle", "Oval", "Orbital", "Bracket", "Symbol"];
const ARROWHEADS: Record<number, string> = { 2: "Full", 3: "HalfLeft", 4: "HalfRight" };
const ARROWHEAD_TYPES: Record<number, string> = { 1: "Solid", 2: "Hollow", 3: "Angled" };
const FILL_TYPES: Record<number, string> = { 0: "Unspecified", 1: "None", 2: "Solid", 4: "Shaded", 8: "Gradient", 16: "Pattern" };
const JUSTIFY: Record<number, string> = { [-1]: "Right", 0: "Left", 1: "Center", 2: "Full", 3: "Above", 4: "Below", 5: "Auto", 6: "BestInitial" };

function bondOrder(v: number): string {
  if (v & 0x4000) return "hydrogen";
  if (v & 0x1000) return "dative";
  if (v & 0x2000) return "ionic";
  if (v === 0x0080) return "1.5";
  if (v === 0x0004) return "3";
  if (v === 0x0002) return "2";
  if (v === 0x0040) return "0.5";
  return "1";
}

function arrowType(v: number): string {
  if (v & 32) return "RetroSynthetic";
  if (v & 8) return "Equilibrium";
  if (v & 4) return "Resonance";
  if (v & 16) return "Hollow";
  if (v & 2) return "FullHead";
  if (v & 1) return "HalfHead";
  return "NoHead";
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const pt = (v: number) => +(v / 65536).toFixed(3);

interface El {
  tag: string;
  attrs: [string, string][];
  children: El[];
  inner?: string;
}

export function isCDX(bytes: Uint8Array): boolean {
  return bytes.length > 28 && String.fromCharCode(...bytes.subarray(0, 8)) === "VjCD0100";
}

/** Convert a ChemDraw .cdx file to CDXML text. */
export function cdxToCdxml(bytes: Uint8Array): string {
  if (!isCDX(bytes)) throw new Error("This is not a ChemDraw .cdx file.");
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // The document object's tag and id come right after the header. Some programs write zeros there, so
  // they are skipped and the root stands for the document.
  let pos = 28;
  const latin = new TextDecoder("windows-1252");
  const root: El = { tag: "CDXML", attrs: [], children: [] };
  const stack: El[] = [root];
  let colortable = "";
  let fonttable = "";

  const u16 = () => { const v = dv.getUint16(pos, true); pos += 2; return v; };
  const u32 = () => { const v = dv.getUint32(pos, true); pos += 4; return v; };

  while (pos + 2 <= bytes.length) {
    const tag = u16();
    if (tag === 0) {
      if (stack.length > 1) stack.pop();
      continue;
    }
    if (tag & 0x8000) {
      const id = u32();
      const name = OBJECTS[tag] ?? "unknown";
      const el: El = { tag: name, attrs: [["id", String(id)]], children: [] };
      stack[stack.length - 1].children.push(el);
      stack.push(el);
      continue;
    }
    let len = u16();
    if (len === 0xffff) len = u32();
    if (pos + len > bytes.length) break;
    const data = new DataView(bytes.buffer, bytes.byteOffset + pos, len);
    const raw = bytes.subarray(pos, pos + len);
    pos += len;
    const el = stack[stack.length - 1];
    const set = (k: string, v: string | number) => el.attrs.push([k, String(v)]);
    const int = () => (len >= 4 ? data.getInt32(0, true) : len === 2 ? data.getInt16(0, true) : len === 1 ? data.getInt8(0) : 0);
    const uint = () => (len >= 4 ? data.getUint32(0, true) : len === 2 ? data.getUint16(0, true) : len === 1 ? data.getUint8(0) : 0);
    const p3 = () => `${pt(data.getInt32(0, true))} ${pt(data.getInt32(4, true))} ${pt(data.getInt32(8, true))}`;
    switch (tag) {
      case 0x0013: set("SupersededBy", uint()); break;
      case 0x0100: { // font table: platform, count, then (id, charset, name length, name)
        try {
          let q = 4;
          const n = data.getUint16(2, true);
          const fonts: string[] = [];
          for (let i = 0; i < n; i++) {
            const id = data.getUint16(q, true), cs = data.getUint16(q + 2, true), nl = data.getUint16(q + 4, true);
            fonts.push(`<font id="${id}" charset="${cs}" name="${esc(latin.decode(raw.subarray(q + 6, q + 6 + nl)))}"/>`);
            q += 6 + nl;
          }
          fonttable = `<fonttable>${fonts.join("")}</fonttable>`;
        } catch { /* optional */ }
        break;
      }
      case 0x0200: if (len >= 8) set("p", `${pt(data.getInt32(4, true))} ${pt(data.getInt32(0, true))}`); break;
      case 0x0204: if (len >= 16) set("BoundingBox", `${pt(data.getInt32(4, true))} ${pt(data.getInt32(0, true))} ${pt(data.getInt32(12, true))} ${pt(data.getInt32(8, true))}`); break;
      case 0x0207: if (len >= 12) set("Head3D", p3()); break;
      case 0x0208: if (len >= 12) set("Tail3D", p3()); break;
      case 0x020d: if (len >= 12) set("Center3D", p3()); break;
      case 0x020e: if (len >= 12) set("MajorAxisEnd3D", p3()); break;
      case 0x020f: if (len >= 12) set("MinorAxisEnd3D", p3()); break;
      case 0x0300: { // colour table: count, then r g b as UINT16
        const n = data.getUint16(0, true);
        const cols: string[] = [];
        for (let i = 0; i < n && 2 + i * 6 + 6 <= len; i++) {
          const c = (k: number) => +(data.getUint16(2 + i * 6 + k * 2, true) / 65535).toFixed(4);
          cols.push(`<color r="${c(0)}" g="${c(1)}" b="${c(2)}"/>`);
        }
        colortable = `<colortable>${cols.join("")}</colortable>`;
        break;
      }
      case 0x0301: set("color", uint()); break;
      case 0x0400: set("NodeType", NODE_TYPES[uint()] ?? "Element"); break;
      case 0x0402: set("Element", uint()); break;
      case 0x0420: set("Isotope", int()); break;
      case 0x0421: set("Charge", int()); break;
      case 0x0422: set("Radical", RADICALS[uint()] ?? "None"); break;
      case 0x042b: set("NumHydrogens", uint()); break;
      case 0x0433: set("GenericNickname", latin.decode(stringBody(data, raw))); break;
      case 0x0600: set("Order", bondOrder(uint())); break;
      case 0x0601: set("Display", BOND_DISPLAY[uint()] ?? "Solid"); break;
      case 0x0603: { const v = uint() & 0xff; set("DoublePosition", v === 1 ? "Right" : v === 2 ? "Left" : "Center"); break; }
      case 0x0604: set("B", uint()); break;
      case 0x0605: set("E", uint()); break;
      case 0x0700: el.inner = textRuns(data, raw, latin); break;
      case 0x0701: set("Justification", JUSTIFY[int()] ?? "Left"); break;
      case 0x080c: set("CaptionJustification", JUSTIFY[int()] ?? "Left"); break;
      case 0x0805: if (el.tag === "CDXML") set("BondLength", pt(int())); break;
      case 0x0807: set("LineWidth", pt(int())); break;
      case 0x0a00: set("GraphicType", GRAPHIC_TYPES[uint()] ?? "Undefined"); break;
      case 0x0a01: { const v = uint(); set("LineType", v & 1 ? "Dashed" : v & 2 ? "Bold" : v & 4 ? "Wavy" : "Solid"); break; }
      case 0x0a02: set("ArrowType", arrowType(uint())); break;
      case 0x0a08: set("CurveType", uint()); break;
      case 0x0a21: set("AngularSize", int() / 10); break;
      case 0x0a23: { // curve points: count, then (y, x) pairs
        const n = data.getUint16(0, true);
        const out: string[] = [];
        for (let i = 0; i < n && 2 + i * 8 + 8 <= len; i++) out.push(`${pt(data.getInt32(2 + i * 8 + 4, true))} ${pt(data.getInt32(2 + i * 8, true))}`);
        set("CurvePoints", out.join(" "));
        break;
      }
      case 0x0a2f: set("ArrowheadType", ARROWHEAD_TYPES[uint()] ?? "Solid"); break;
      case 0x0a33: set("ArrowShaftSpacing", pt(int()) || 1); break;
      case 0x0a35: if (ARROWHEADS[uint()]) set("ArrowheadHead", ARROWHEADS[uint()]); break;
      case 0x0a36: if (ARROWHEADS[uint()]) set("ArrowheadTail", ARROWHEADS[uint()]); break;
      case 0x0a37: set("FillType", FILL_TYPES[uint()] ?? "Unspecified"); break;
      case 0x0a39: if (len === 0 || uint()) set("Closed", "yes"); break;
    }
  }

  const doc = root.children.find((c) => c.tag === "CDXML") ?? root;
  const write = (e: El): string => {
    if (e.tag === "unknown") return e.children.map(write).join("");
    const attrs = e.attrs.map(([k, v]) => ` ${k}="${esc(v)}"`).join("");
    const head = e.tag === "CDXML" ? colortable + fonttable : "";
    const body = head + (e.inner ?? "") + e.children.map(write).join("");
    return `<${e.tag}${attrs}>${body}</${e.tag}>`;
  };
  return `<?xml version="1.0" encoding="UTF-8"?>\n` + write(doc);
}

/** A CDXString without style runs: skip the run table, return the characters. */
function stringBody(data: DataView, raw: Uint8Array): Uint8Array {
  const runs = data.byteLength >= 2 ? data.getUint16(0, true) : 0;
  return raw.subarray(Math.min(raw.length, 2 + runs * 10));
}

/** A CDXString as CDXML <s> runs (face: 1 bold, 2 italic, 4 underline, 32 subscript, 64 superscript). */
function textRuns(data: DataView, raw: Uint8Array, dec: TextDecoder): string {
  const n = data.byteLength >= 2 ? data.getUint16(0, true) : 0;
  const text = dec.decode(raw.subarray(Math.min(raw.length, 2 + n * 10)));
  const runs: { start: number; face: number; size: number; color: number }[] = [];
  for (let i = 0; i < n && 2 + i * 10 + 10 <= data.byteLength; i++) {
    const o = 2 + i * 10;
    runs.push({ start: data.getUint16(o, true), face: data.getUint16(o + 4, true), size: data.getUint16(o + 6, true) / 20, color: data.getUint16(o + 8, true) });
  }
  if (!runs.length) return `<s>${esc(text)}</s>`;
  return runs
    .map((r, i) => {
      const s = text.slice(r.start, i + 1 < runs.length ? runs[i + 1].start : undefined);
      return s ? `<s face="${r.face}" size="${r.size}" color="${r.color}">${esc(s)}</s>` : "";
    })
    .join("");
}
