// File access. Inside the Mac app (Tauri) files are read and written directly through native
// Open/Save dialogs; in a browser (development, or a quick look) we fall back to a file input and downloads.

export const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export interface OpenedFile {
  name: string;
  path?: string;
  text: string;
}

export interface Filter {
  name: string;
  extensions: string[];
}

export const OPEN_FILTERS: Filter[] = [
  { name: "All supported", extensions: ["mechdraw", "cdx", "cdxml", "mol", "sdf", "smi", "mech", "txt"] },
  { name: "mechdraw document", extensions: ["mechdraw"] },
  { name: "ChemDraw (.cdx, .cdxml)", extensions: ["cdx", "cdxml"] },
  { name: "Molfile / SDF", extensions: ["mol", "sdf"] },
  { name: "SMILES", extensions: ["smi", "txt"] },
  { name: "Mechanism script", extensions: ["mech", "txt"] },
];

/** Binary ChemDraw files (.cdx) are turned into CDXML text as they are read. */
const isBinaryCDX = (name: string) => /\.cdx$/i.test(name);

async function cdxText(bytes: Uint8Array): Promise<string> {
  const { cdxToCdxml } = await import("./cdx");
  return cdxToCdxml(bytes);
}

export async function openFile(filters = OPEN_FILTERS): Promise<OpenedFile | null> {
  if (isTauri) {
    const { open } = await import("@tauri-apps/plugin-dialog");
    const path = await open({ multiple: false, filters });
    if (!path || Array.isArray(path)) return null;
    return readPath(path);
  }
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = filters.flatMap((f) => f.extensions.map((e) => "." + e)).join(",");
    input.onchange = async () => {
      const f = input.files?.[0];
      if (!f) return resolve(null);
      resolve({ name: f.name, text: isBinaryCDX(f.name) ? await cdxText(new Uint8Array(await f.arrayBuffer())) : await f.text() });
    };
    input.click();
  });
}

/** Save data; returns the path written (Tauri) or the file name (browser), or null if cancelled. */
export async function saveFile(name: string, data: string | Uint8Array, filters: Filter[], path?: string): Promise<string | null> {
  if (isTauri) {
    const { save } = await import("@tauri-apps/plugin-dialog");
    const fs = await import("@tauri-apps/plugin-fs");
    const target = path ?? (await save({ defaultPath: name, filters }));
    if (!target) return null;
    if (typeof data === "string") await fs.writeTextFile(target, data);
    else await fs.writeFile(target, data);
    return target;
  }
  const mime = typeof data === "string" ? (name.endsWith(".svg") ? "image/svg+xml" : "text/plain") : name.endsWith(".png") ? "image/png" : name.endsWith(".pdf") ? "application/pdf" : name.endsWith(".tif") ? "image/tiff" : "application/octet-stream";
  const blob = new Blob([data as BlobPart], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return name;
}

let wantedTitle = "";
let settingTitle: Promise<void> | null = null;

/** Name the window. The app shell may handle two quick requests in either order, so send one at a time
 *  and finish with the latest; otherwise an old title ("• name", edited) could stay. */
export function setWindowTitle(title: string): Promise<void> {
  document.title = wantedTitle = title;
  if (!isTauri) return Promise.resolve();
  settingTitle ??= (async () => {
    try {
      const { getCurrentWindow } = await import("@tauri-apps/api/window");
      let shown: string | undefined;
      while (shown !== wantedTitle) await getCurrentWindow().setTitle((shown = wantedTitle));
    } catch { /* not fatal */ } finally {
      settingTitle = null;
    }
  })();
  return settingTitle;
}

/** Read a file again by its path (recent files). Only inside the Mac app. */
export async function readPath(path: string): Promise<OpenedFile> {
  const fs = await import("@tauri-apps/plugin-fs");
  const name = path.split(/[\\/]/).pop() ?? path;
  return { name, path, text: isBinaryCDX(name) ? await cdxText(await fs.readFile(path)) : await fs.readTextFile(path) };
}

const RECENT_KEY = "mechdraw.recent";

export interface Recent {
  name: string;
  path: string;
  when: number;
}

export function recentFiles(): Recent[] {
  try {
    return (JSON.parse(localStorage.getItem(RECENT_KEY) || "[]") as Recent[]).filter((r) => r && r.path);
  } catch {
    return [];
  }
}

/** Remember a file opened or saved, newest first, at most 8. */
export function noteRecent(name: string, path?: string): void {
  if (!path) return;
  const list = [{ name, path, when: Date.now() }, ...recentFiles().filter((r) => r.path !== path)].slice(0, 8);
  localStorage.setItem(RECENT_KEY, JSON.stringify(list));
}
