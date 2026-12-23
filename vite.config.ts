import { defineConfig } from "vite";
import { readFileSync } from "node:fs";

const pkg = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8"));

// Tauri expects a fixed port and no screen clearing during `tauri dev`.
export default defineConfig({
  clearScreen: false,
  // the Mac app build sets MECHDRAW_VERSION (e.g. 0.4.12, the last number = build run)
  define: { __APP_VERSION__: JSON.stringify(process.env.MECHDRAW_VERSION || pkg.version) },
  server: { port: 1420, strictPort: true },
  build: { target: "safari15", outDir: "dist", sourcemap: true },
  test: { environment: "jsdom" },
} as any);
