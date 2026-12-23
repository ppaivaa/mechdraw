import { describe, expect, it } from "vitest";
import { SHAPES, shapeSVG } from "./shapes";

describe("shapes", () => {
  it("draws every shape as SVG", () => {
    for (const s of SHAPES) {
      const svg = shapeSVG(s.id, 0, 0, 30, 20, "#000000", 1);
      expect(svg, s.id).toMatch(/^<(rect|path|circle|ellipse|text)/);
      expect(svg, s.id).not.toContain("NaN");
    }
  });
});
