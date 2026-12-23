// TIFF writer: 8-bit RGB (or RGBA) with LZW compression and the resolution stored in the file,
// the format many journals still ask for. Strips of about 64 KB are compressed one by one.

/** TIFF-flavoured LZW (MSB-first codes, 9–12 bits, the code width grows one code early). */
export function lzw(data: Uint8Array): Uint8Array {
  const CLEAR = 256, EOI = 257;
  const out: number[] = [];
  let acc = 0, nacc = 0;
  let width = 9;
  const put = (code: number) => {
    acc = (acc << width) | code;
    nacc += width;
    while (nacc >= 8) {
      nacc -= 8;
      out.push((acc >>> nacc) & 0xff);
    }
    acc &= (1 << nacc) - 1;
  };
  let dict = new Map<number, number>();
  let next = 258;
  const bump = () => {
    next++;
    if (next > (1 << width) - 1 && width < 12) width++;
  };
  put(CLEAR);
  if (data.length === 0) {
    put(EOI);
    if (nacc > 0) out.push((acc << (8 - nacc)) & 0xff);
    return new Uint8Array(out);
  }
  let w = data[0];
  for (let i = 1; i < data.length; i++) {
    const k = data[i];
    const key = w * 256 + k;
    const hit = dict.get(key);
    if (hit !== undefined) {
      w = hit;
      continue;
    }
    put(w);
    dict.set(key, next);
    bump();
    if (next >= 4094) {
      put(CLEAR);
      dict = new Map();
      next = 258;
      width = 9;
    }
    w = k;
  }
  put(w);
  bump();
  put(EOI);
  if (nacc > 0) out.push((acc << (8 - nacc)) & 0xff);
  return new Uint8Array(out);
}

/** Encode RGBA pixels (as from a canvas) into a TIFF file. */
export function encodeTIFF(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number, dpi: number, alpha: boolean): Uint8Array {
  const spp = alpha ? 4 : 3;
  const rowBytes = width * spp;
  const rowsPerStrip = Math.max(1, Math.floor(65536 / rowBytes));
  const strips: Uint8Array[] = [];
  for (let y0 = 0; y0 < height; y0 += rowsPerStrip) {
    const rows = Math.min(rowsPerStrip, height - y0);
    const raw = new Uint8Array(rows * rowBytes);
    let o = 0;
    for (let y = y0; y < y0 + rows; y++) {
      let p = y * width * 4;
      for (let x = 0; x < width; x++, p += 4) {
        raw[o++] = rgba[p];
        raw[o++] = rgba[p + 1];
        raw[o++] = rgba[p + 2];
        if (alpha) raw[o++] = rgba[p + 3];
      }
    }
    strips.push(lzw(raw));
  }

  // layout: header | IFD | extra values (bits per sample, offsets, counts, resolutions) | strips
  type Entry = [tag: number, type: number, count: number, value: number[] | number];
  const SHORT = 3, LONG = 4, RATIONAL = 5;
  const n = strips.length;
  const entries: Entry[] = [
    [256, LONG, 1, width],
    [257, LONG, 1, height],
    [258, SHORT, spp, Array(spp).fill(8)],
    [259, SHORT, 1, 5], // LZW
    [262, SHORT, 1, 2], // RGB
    [273, LONG, n, []], // strip offsets, filled below
    [277, SHORT, 1, spp],
    [278, LONG, 1, rowsPerStrip],
    [279, LONG, n, strips.map((s) => s.length)],
    [282, RATIONAL, 1, [Math.round(dpi), 1]],
    [283, RATIONAL, 1, [Math.round(dpi), 1]],
    [284, SHORT, 1, 1], // chunky
    [296, SHORT, 1, 2], // inches
  ];
  if (alpha) entries.push([338, SHORT, 1, 2]); // unassociated alpha
  const size = (t: number) => (t === SHORT ? 2 : t === LONG ? 4 : 8);
  const ifdOff = 8;
  const ifdLen = 2 + entries.length * 12 + 4;
  let extra = ifdOff + ifdLen;
  const placed = entries.map(([, t, c]) => {
    const bytes = size(t) * c;
    if (bytes <= 4) return -1;
    const at = extra;
    extra += bytes + (bytes & 1);
    return at;
  });
  let dataOff = extra;
  const offsets = strips.map((s) => {
    const at = dataOff;
    dataOff += s.length;
    return at;
  });
  entries[5][3] = offsets;

  const buf = new Uint8Array(dataOff);
  const dv = new DataView(buf.buffer);
  buf[0] = buf[1] = 0x49; // "II"
  dv.setUint16(2, 42, true);
  dv.setUint32(4, ifdOff, true);
  dv.setUint16(ifdOff, entries.length, true);
  const writeVals = (at: number, t: number, vals: number[]) => {
    vals.forEach((v, i) => {
      if (t === SHORT) dv.setUint16(at + i * 2, v, true);
      else dv.setUint32(at + i * 4, v, true);
    });
  };
  entries.forEach(([tag, t, c, v], i) => {
    const e = ifdOff + 2 + i * 12;
    dv.setUint16(e, tag, true);
    dv.setUint16(e + 2, t, true);
    dv.setUint32(e + 4, c, true);
    const vals = Array.isArray(v) ? v : [v];
    if (placed[i] < 0) writeVals(e + 8, t, vals);
    else {
      dv.setUint32(e + 8, placed[i], true);
      writeVals(placed[i], t === RATIONAL ? LONG : t, vals);
    }
  });
  dv.setUint32(ifdOff + 2 + entries.length * 12, 0, true);
  strips.forEach((s, i) => buf.set(s, offsets[i]));
  return buf;
}
