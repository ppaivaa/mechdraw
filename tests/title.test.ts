import { expect, test, vi } from "vitest";

// an app shell where a request that is overtaken by a later one is handled last
let shown = "";
let running = 0, together = 0;
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({
    setTitle: async (t: string) => {
      together = Math.max(together, ++running);
      await new Promise((r) => setTimeout(r, t.startsWith("•") ? 20 : 1));
      shown = t;
      running--;
    },
  }),
}));

test("the window keeps the latest title when two are set at once", async () => {
  vi.stubGlobal("__TAURI_INTERNALS__", {});
  const { setWindowTitle } = await import("../src/io/files");
  await Promise.all([setWindowTitle("• a.mechdraw"), setWindowTitle("a.mechdraw")]);
  await new Promise((r) => setTimeout(r, 40));
  expect(shown).toBe("a.mechdraw");
  await Promise.all([setWindowTitle("a.mechdraw"), new Promise((r) => setTimeout(r, 0)).then(() => setWindowTitle("• a.mechdraw")), setWindowTitle("b.mechdraw")]);
  await new Promise((r) => setTimeout(r, 40));
  expect(shown).toBe("• a.mechdraw");
  expect(together).toBe(1);
});
