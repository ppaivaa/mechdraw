// Vector PDF export. The figure's SVG is drawn into a PDF page of exactly the figure's size with
// jsPDF + svg2pdf.js, so lines and text stay vector. Journals want every font embedded, and Arial is
// not ours to ship, so text is set in Liberation Sans, Serif or Mono (SIL OFL). They have the metrics of Arial/Helvetica,
// Times and Courier, so labels sit exactly where the editor measured them. Only the styles used are embedded.

type FontStyle = "normal" | "bold" | "italic" | "bolditalic";
const FAMILIES = ["LiberationSans", "LiberationSerif", "LiberationMono"] as const;
type Family = (typeof FAMILIES)[number];
const STYLE_FILE: Record<FontStyle, string> = { normal: "Regular", bold: "Bold", italic: "Italic", bolditalic: "BoldItalic" };

const fontCache = new Map<string, Promise<string>>();

function binary(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return s;
}

function loadFont(file: string): Promise<string> {
  let p = fontCache.get(file);
  if (!p) {
    p = (async () => {
      const r = await fetch(`${import.meta.env.BASE_URL}fonts/${file}`);
      if (!r.ok) throw new Error(`Font ${file} is missing`);
      return btoa(binary(await r.arrayBuffer()));
    })();
    p.catch(() => fontCache.delete(file));
    fontCache.set(file, p);
  }
  return p;
}

/** Which embedded family stands in for a CSS font family: serif and mono keep their look. */
export function pdfFamily(css: string): Family {
  const f = css.toLowerCase();
  if (/courier|mono/.test(f)) return "LiberationMono";
  if (/times|serif/.test(f.replace(/sans-serif/g, ""))) return "LiberationSerif";
  return "LiberationSans";
}

/** Every font family in the SVG becomes one of the embedded Liberation families. */
export function withPdfFont(svg: string): string {
  return svg.replace(/font-family="([^"]*)"/g, (_, css: string) => `font-family="${pdfFamily(css.replace(/&quot;/g, '"'))}"`);
}

/** The family and style pairs a converted SVG uses, so only those fonts are loaded and embedded. */
export function fontsUsed(svg: string): [Family, FontStyle][] {
  const seen = new Set<string>(["LiberationSans|normal"]);
  for (const m of svg.matchAll(/<text\b[^>]*>/g)) {
    const fam = /font-family="([^"]*)"/.exec(m[0])?.[1] ?? "LiberationSans";
    const b = /font-weight="bold"/.test(m[0]), i = /font-style="italic"/.test(m[0]);
    seen.add(`${fam}|${b && i ? "bolditalic" : b ? "bold" : i ? "italic" : "normal"}`);
  }
  return [...seen].map((k) => k.split("|") as [Family, FontStyle]).filter(([f]) => (FAMILIES as readonly string[]).includes(f));
}

/** The figure size in points, read from the SVG that toSVG made. */
export function svgSize(svg: string): { w: number; h: number } {
  const m = /width="([\d.]+)pt" height="([\d.]+)pt"/.exec(svg);
  if (!m) throw new Error("SVG has no size");
  return { w: parseFloat(m[1]), h: parseFloat(m[2]) };
}

export async function svgToPDF(svg: string, title = "mechdraw figure", drawing?: string): Promise<Uint8Array> {
  const converted = withPdfFont(svg);
  const used = fontsUsed(converted);
  const [{ jsPDF }, fonts] = await Promise.all([
    import("jspdf"),
    Promise.all(used.map(async ([fam, style]) => [fam, style, `${fam}-${STYLE_FILE[style]}.ttf`, await loadFont(`${fam}-${STYLE_FILE[style]}.ttf`)] as const)),
    import("svg2pdf.js"),
  ]);
  const { w, h } = svgSize(svg);
  const pdf = new jsPDF({ unit: "pt", format: [w, h], orientation: w > h ? "landscape" : "portrait", compress: true, putOnlyUsedFonts: true });
  for (const [fam, style, file, data] of fonts) {
    pdf.addFileToVFS(file, data);
    pdf.addFont(file, fam, style);
  }
  pdf.setFont("LiberationSans", "normal");
  pdf.setProperties({ title, creator: "mechdraw" });
  if (drawing) {
    // the drawing itself, as an object no page refers to: viewers skip it, mechdraw finds it again
    const internal = pdf.internal as unknown as { events: { subscribe(e: string, f: () => void): void }; newObject(): number; write(s: string): void };
    internal.events.subscribe("postPutResources", () => {
      internal.newObject();
      internal.write(`(${drawing})`);
      internal.write("endobj");
    });
  }
  const el = new DOMParser().parseFromString(converted, "image/svg+xml").documentElement;
  // svg2pdf reads computed styles, so the SVG must be in the document while it is converted
  const host = document.createElement("div");
  host.style.cssText = "position:fixed;left:-10000px;top:0;visibility:hidden";
  host.appendChild(document.importNode(el, true));
  document.body.appendChild(host);
  try {
    await pdf.svg(host.firstElementChild as Element, { x: 0, y: 0, width: w, height: h });
  } finally {
    host.remove();
  }
  return new Uint8Array(pdf.output("arraybuffer"));
}
