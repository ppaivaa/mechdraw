import type { Doc } from "./types";

// Pictures placed in a drawing (a PyMOL view, a photo). The drawing only holds a short key: it is
// copied on every undo step and mouse move, which would be slow with megabytes of picture inside.
// The data travels with the drawing when it is saved, exported or kept as a template.

const store = new Map<string, string>();
const live = new Map<string, string>();

/** Only plain PNG and JPEG data is accepted: the address goes into the figure as it is. */
const SAFE = /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+=*$/;

/** Keep a picture and return its key; the same picture always gets the same key. */
export function addPicture(uri: string): string {
  if (!SAFE.test(uri)) throw new Error("Only PNG and JPEG pictures can be used.");
  // FNV-1a over the data, plus its length
  let h = 0x811c9dc5;
  for (let i = 0; i < uri.length; i++) h = Math.imul(h ^ uri.charCodeAt(i), 0x01000193);
  let key = `${(h >>> 0).toString(36)}-${uri.length.toString(36)}`;
  while (store.has(key) && store.get(key) !== uri) key += "x";
  store.set(key, uri);
  return key;
}

/** The picture as a data URI, for files and exports. */
export const pictureData = (key: string | undefined): string | undefined => (key ? store.get(key) : undefined);

/** A short address for the screen, so the browser decodes the picture once and not on every redraw. */
export function pictureLive(key: string | undefined): string | undefined {
  const uri = pictureData(key);
  if (!uri || typeof URL.createObjectURL !== "function") return uri;
  let url = live.get(key!);
  if (!url) {
    const [head, b64] = uri.split(",");
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    url = URL.createObjectURL(new Blob([bytes], { type: head.slice(5, head.indexOf(";")) }));
    live.set(key!, url);
  }
  return url;
}

/** The drawing with the pictures it uses inside, ready to be written to a file. */
export function packPictures(doc: Doc): Doc {
  const used: Record<string, string> = {};
  for (const a of doc.arrows) { const d = pictureData(a.pic); if (d) used[a.pic!] = d; }
  const { pictures: _, ...rest } = doc;
  return Object.keys(used).length ? { ...rest, pictures: used } : rest;
}

/** Take the pictures out of a drawing that was read from a file. */
export function unpackPictures(doc: Doc): Doc {
  const { pictures, ...rest } = doc;
  const keys = new Map<string, string>();
  for (const [k, uri] of Object.entries(pictures ?? {})) {
    try { keys.set(k, addPicture(String(uri))); } catch { /* not a picture we can show */ }
  }
  if (keys.size) for (const a of rest.arrows) if (a.pic && keys.has(a.pic)) a.pic = keys.get(a.pic);
  return rest;
}
