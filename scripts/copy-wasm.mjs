// Copies RDKit's WebAssembly file and OpenChemLib's force-field tables into public/ so the app
// can load them offline.
import { copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const require = createRequire(import.meta.url);
const dir = dirname(require.resolve("@rdkit/rdkit"));
mkdirSync("public", { recursive: true });
copyFileSync(join(dir, "RDKit_minimal.wasm"), join("public", "RDKit_minimal.wasm"));
const ocl = dirname(require.resolve("openchemlib"));
copyFileSync(join(ocl, "resources.json"), join("public", "openchemlib-resources.json"));
