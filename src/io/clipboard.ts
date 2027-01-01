// Copying a figure for other apps. The Mac app puts a PDF (sharp at any size) and a PNG on the
// clipboard; elsewhere the figure goes out as a PNG through the browser's clipboard. And reading text back.

import { isTauri } from "./files";
import { svgToPDF } from "./pdf";
import { svgToPNG } from "./png";
import { IS_MAC } from "../platform";

const DPI = 300;

/** Width and height of the figure we copied last, to know our own picture when it comes back. */
let ownSize = "";
const pngSize = (b: Uint8Array) => (b[0] === 0x89 ? Array.from(b.subarray(16, 24)).join() : "");

/** Rejects when the clipboard can't take the figure. Call it straight from a click or key press. */
export async function copyFigure(svg: string): Promise<void> {
  ownSize = "";
  if (isTauri && IS_MAC) {
    try {
      const [pdf, png] = await Promise.all([svgToPDF(svg), svgToPNG(svg, DPI, true)]);
      const both = new Uint8Array(pdf.length + png.length);
      ownSize = pngSize(png);
      both.set(pdf);
      both.set(png, pdf.length);
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("copy_figure", both, { headers: { "pdf-length": String(pdf.length) } });
      return;
    } catch (err) {
      console.warn("Native copy failed, using the browser clipboard", err);
    }
  }
  const png = svgToPNG(svg, DPI, true).then((b) => { ownSize = pngSize(b); return new Blob([b as BlobPart], { type: "image/png" }); });
  await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
}

/**
 * Text on the clipboard, or "" when there is none or it can't be read. The Mac app asks macOS itself:
 * the web view's own clipboard shows a "Paste" button to click before it hands over the text.
 */
export async function readClipboardText(): Promise<string> {
  try {
    if (isTauri && IS_MAC) {
      const { invoke } = await import("@tauri-apps/api/core");
      return await invoke<string>("clipboard_text");
    }
    return await navigator.clipboard.readText();
  } catch {
    return "";
  }
}

/**
 * A picture another app put on the clipboard, or null. `own` tells that it is the figure copied from
 * here, which should be pasted as a drawing instead.
 */
export async function readClipboardPicture(): Promise<{ bytes: Uint8Array; own: boolean } | null> {
  try {
    let bytes: Uint8Array;
    if (isTauri && IS_MAC) {
      const { invoke } = await import("@tauri-apps/api/core");
      bytes = new Uint8Array(await invoke<ArrayBuffer>("clipboard_picture"));
    } else {
      const item = (await navigator.clipboard.read()).find((i) => i.types.some((t) => t.startsWith("image/")));
      if (!item) return null;
      bytes = new Uint8Array(await (await item.getType(item.types.find((t) => t.startsWith("image/"))!)).arrayBuffer());
    }
    return bytes.length ? { bytes, own: !!ownSize && pngSize(bytes) === ownSize } : null;
  } catch {
    return null;
  }
}
