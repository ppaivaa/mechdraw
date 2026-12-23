// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { htmlToMarkup, markupToHtml } from "./richtext";

const round = (m: string, italic = true) => {
  const d = document.createElement("div");
  d.innerHTML = markupToHtml(m, italic);
  return htmlToMarkup(d);
};

describe("rich text editor markup", () => {
  it("shows sub/superscripts formatted", () => {
    expect(markupToHtml("Ser_{175}")).toBe("Ser<sub>175</sub>");
    expect(markupToHtml("His^41")).toBe("His<sup>41</sup>");
  });
  it("round-trips styled text", () => {
    expect(round("Ser_{nuc}")).toBe("Ser_{nuc}");
    expect(round("**bold** and *it* and __u__")).toBe("**bold** and *it* and __u__");
    expect(round("line one\nline two")).toBe("line one\nline two");
  });
  it("leaves chemical shorthand as typed", () => {
    expect(round("CO2Me", false)).toBe("CO2Me");
    expect(round("NH3+", false)).toBe("NH3+");
  });
  it("reads formatting the browser added", () => {
    const d = document.createElement("div");
    d.innerHTML = 'Ser<sub>195</sub> <span style="font-weight: bold">x</span>';
    expect(htmlToMarkup(d)).toBe("Ser_{195} **x**");
  });
});
