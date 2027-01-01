// Pictures brought into a drawing, as PNG or JPEG data URIs.

/** Longest side kept, in pixels: enough for a full page at 300 dpi without making huge files. */
const MAX_SIDE = 3000;
const MAX_BYTES = 6e6;

const blobToURI = (b: Blob): Promise<string> =>
  new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(new Error("The picture could not be read")); r.readAsDataURL(b); });

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("it is not a picture that can be shown")); i.src = src; });
}

/** Read a picture; very large ones are scaled down, and formats other than PNG and JPEG become PNG. */
export async function blobToPicture(blob: Blob): Promise<string> {
  const url = URL.createObjectURL(blob);
  try {
    const img = await loadImage(url);
    const k = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const jpeg = blob.type === "image/jpeg";
    if (k === 1 && blob.size < MAX_BYTES && (jpeg || blob.type === "image/png")) return await blobToURI(blob);
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(img.naturalWidth * k));
    c.height = Math.max(1, Math.round(img.naturalHeight * k));
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    return jpeg ? c.toDataURL("image/jpeg", 0.92) : c.toDataURL("image/png");
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function bytesToPicture(bytes: Uint8Array): Promise<string> {
  const type = bytes[0] === 0xff && bytes[1] === 0xd8 ? "image/jpeg" : bytes[0] === 0x89 ? "image/png" : bytes[0] === bytes[1] && (bytes[0] === 0x49 || bytes[0] === 0x4d) ? "image/tiff" : "";
  return blobToPicture(new Blob([bytes as BlobPart], { type }));
}

/** Width and height in pixels. */
export async function pictureSize(uri: string): Promise<{ w: number; h: number }> {
  const i = await loadImage(uri);
  return { w: i.naturalWidth, h: i.naturalHeight };
}
