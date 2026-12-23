// Copying a figure for other apps. The Mac app puts a PDF (sharp at any size) and a PNG on the
// clipboard; elsewhere the figure goes out as a PNG through the browser's clipboard. And reading text back.

import { isTauri } from "./files";
import { svgToPDF } from "./pdf";
import { svgToPNG } from "./png";
import { IS_MAC } from "../platform";

const DPI = 300;

/** Rejects when the clipboard can't take the figure. Call it straight from a click or key press. */
export async function copyFigure(svg: string): Promise<void> {
  if (isTauri && IS_MAC) {
    try {
      const [pdf, png] = await Promise.all([svgToPDF(svg), svgToPNG(svg, DPI, true)]);
      const both = new Uint8Array(pdf.length + png.length);
      both.set(pdf);
      both.set(png, pdf.length);
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("copy_figure", both, { headers: { "pdf-length": String(pdf.length) } });
      return;
    } catch (err) {
      console.warn("Native copy failed, using the browser clipboard", err);
    }
  }
  const png = svgToPNG(svg, DPI, true).then((b) => new Blob([b as BlobPart], { type: "image/png" }));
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
