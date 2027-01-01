import { encodeTIFF } from "./tiff";

// Raster export: draw the SVG onto a canvas at the requested resolution and stamp the DPI into
// the PNG (pHYs chunk) so journals and Word read the physical size correctly.

/** Draw the SVG onto a canvas at the requested resolution. */
export async function svgToCanvas(svg: string, dpi: number, transparent: boolean): Promise<HTMLCanvasElement> {
  const m = /width="([\d.]+)pt" height="([\d.]+)pt"/.exec(svg);
  if (!m) throw new Error("SVG has no size");
  const k = dpi / 72;
  const w = Math.max(1, Math.round(parseFloat(m[1]) * k)), h = Math.max(1, Math.round(parseFloat(m[2]) * k));
  const sized = svg.replace(/width="[\d.]+pt" height="[\d.]+pt"/, `width="${w}" height="${h}"`);
  const img = new Image();
  const url = URL.createObjectURL(new Blob([sized], { type: "image/svg+xml" }));
  try {
    await new Promise<void>((res, rej) => {
      img.onload = () => res();
      img.onerror = () => rej(new Error("Could not draw the figure"));
      img.src = url;
    });
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d")!;
    if (!transparent) {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, w, h);
    }
    ctx.drawImage(img, 0, 0, w, h);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function svgToPNG(svg: string, dpi: number, transparent: boolean): Promise<Uint8Array> {
  const canvas = await svgToCanvas(svg, dpi, transparent);
  const blob: Blob = await new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("PNG encoding failed"))), "image/png"));
  return withDPI(new Uint8Array(await blob.arrayBuffer()), dpi);
}

export async function svgToTIFF(svg: string, dpi: number, transparent: boolean): Promise<Uint8Array> {
  const canvas = await svgToCanvas(svg, dpi, transparent);
  const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
  return encodeTIFF(data, canvas.width, canvas.height, dpi, transparent);
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** A PNG chunk: length, type, data and checksum. */
export function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length), dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

/** Insert (or replace) a pHYs chunk right after IHDR. */
export function withDPI(png: Uint8Array, dpi: number): Uint8Array {
  const ppm = Math.round(dpi / 0.0254);
  const chunk = new Uint8Array(21);
  const dv = new DataView(chunk.buffer);
  dv.setUint32(0, 9);
  chunk.set([0x70, 0x48, 0x59, 0x73], 4); // "pHYs"
  dv.setUint32(8, ppm);
  dv.setUint32(12, ppm);
  chunk[16] = 1; // metres
  dv.setUint32(17, crc32(chunk.subarray(4, 17)));
  // strip an existing pHYs
  const parts: Uint8Array[] = [png.subarray(0, 33)];
  let i = 33;
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  parts.push(chunk);
  while (i < png.length) {
    const len = view.getUint32(i);
    const type = String.fromCharCode(...png.subarray(i + 4, i + 8));
    const end = i + 12 + len;
    if (type !== "pHYs") parts.push(png.subarray(i, end));
    i = end;
  }
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
