// Draws the letters that appear in chemical labels in a few common faces and writes them as small
// grey-level grids to src/ocsr/glyphs.ts, for reading structures from pictures.
// Run with a browser at hand: node scripts/make-glyphs.mjs
import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";

const { chromium } = createRequire(import.meta.url)("playwright");
const face = (f) => readFileSync(new URL(`../public/fonts/${f}.ttf`, import.meta.url)).toString("base64");
const FACES = [["LiberationSans-Regular", "normal"], ["LiberationSans-Bold", "bold"], ["LiberationSans-Italic", "italic"], ["LiberationSerif-Regular", "serif"]];
const CHARS = "ABCDEFGHIKLMNOPRSTUVWXYZabcdefghilmnoprstuy0123456789+()";

const browser = await chromium.launch();
const page = await browser.newPage();
const out = await page.evaluate(async ({ faces, chars }) => {
  const N = 12, res = [];
  for (const [name, data] of faces) {
    const f = new FontFace(name, `url(data:font/ttf;base64,${data})`);
    await f.load();
    document.fonts.add(f);
    for (const ch of chars) {
      const c = Object.assign(document.createElement("canvas"), { width: 400, height: 400 }), g = c.getContext("2d", { willReadFrequently: true });
      g.fillStyle = "#fff"; g.fillRect(0, 0, 400, 400);
      g.fillStyle = "#000"; g.font = `200px "${name}"`;
      const cap = (() => { const m = g.measureText("H"); return m.actualBoundingBoxAscent; })();
      g.fillText(ch, 80, 280);
      const d = g.getImageData(0, 0, 400, 400).data, on = (x, y) => d[(y * 400 + x) * 4] < 128;
      let x0 = 400, y0 = 400, x1 = -1, y1 = -1;
      for (let y = 0; y < 400; y++) for (let x = 0; x < 400; x++) if (on(x, y)) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      x1++; y1++;
      const w = x1 - x0, h = y1 - y0;
      let s = "";
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
        let n = 0, t = 0;
        for (let y = Math.floor(y0 + (j * h) / N); y < y0 + ((j + 1) * h) / N; y++) for (let x = Math.floor(x0 + (i * w) / N); x < x0 + ((i + 1) * w) / N; x++) { t++; if (on(x, y)) n++; }
        s += Math.round((n / t) * 15).toString(16);
      }
      res.push([ch, +(w / h).toFixed(3), +(h / cap).toFixed(3), s]);
    }
  }
  return res;
}, { faces: FACES.map(([f, n]) => [n, face(f)]), chars: CHARS });
await browser.close();
writeFileSync(new URL("../src/ocsr/glyphs.ts", import.meta.url), `// Made by scripts/make-glyphs.mjs from the Liberation fonts (SIL Open Font License). Do not edit.
// [character, width / height, height / capital height, 12 × 12 grid of ink, 0–f]

export const GRID = 12;
export const GLYPHS: [string, number, number, string][] = [
${out.map((g) => "  " + JSON.stringify(g)).join(",\n")},
];
`);
