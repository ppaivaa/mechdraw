import type { StyleSpec } from "../model/types";

// Drawing styles. Values follow the published journal templates (ACS Document 1996 is the one most
// journals ask for); all are editable in the Style dialog and can be saved under a new name.

export const PRESETS: StyleSpec[] = [
  {
    name: "ACS Document 1996",
    bondLength: 14.4, lineWidth: 0.6, boldWidth: 2.0, bondSpacing: 0.18, hashSpacing: 2.5,
    wedgeWidth: 4.0, labelMargin: 1.6, font: "Arial, Helvetica, sans-serif", fontSize: 10,
    captionSize: 10, arrowWidth: 0.6, arrowHead: 5, colorHetero: false, sketch: 0,
  },
  {
    name: "RSC",
    bondLength: 14.4, lineWidth: 0.6, boldWidth: 2.0, bondSpacing: 0.2, hashSpacing: 2.2,
    wedgeWidth: 4.2, labelMargin: 1.6, font: "Arial, Helvetica, sans-serif", fontSize: 8,
    captionSize: 9, arrowWidth: 0.6, arrowHead: 5, colorHetero: false, sketch: 0,
  },
  {
    name: "Wiley",
    bondLength: 17, lineWidth: 0.75, boldWidth: 2.4, bondSpacing: 0.18, hashSpacing: 2.6,
    wedgeWidth: 4.6, labelMargin: 1.8, font: "Arial, Helvetica, sans-serif", fontSize: 10,
    captionSize: 10, arrowWidth: 0.75, arrowHead: 6, colorHetero: false, sketch: 0,
  },
  {
    name: "Colour figure",
    bondLength: 20, lineWidth: 1.0, boldWidth: 3.0, bondSpacing: 0.18, hashSpacing: 3,
    wedgeWidth: 5.5, labelMargin: 2.2, font: "Helvetica, Arial, sans-serif", fontSize: 13,
    captionSize: 13, arrowWidth: 1.2, arrowHead: 7, colorHetero: true, sketch: 0,
  },
  {
    name: "Presentation",
    bondLength: 30, lineWidth: 2.0, boldWidth: 5.0, bondSpacing: 0.18, hashSpacing: 4.5,
    wedgeWidth: 8, labelMargin: 3, font: "Helvetica, Arial, sans-serif", fontSize: 20,
    captionSize: 20, arrowWidth: 2.0, arrowHead: 11, colorHetero: true, sketch: 0,
  },
  {
    name: "Hand-sketched",
    bondLength: 22, lineWidth: 1.3, boldWidth: 3.2, bondSpacing: 0.2, hashSpacing: 3.4,
    wedgeWidth: 6, labelMargin: 2.4, font: "'Comic Neue', 'Segoe Print', 'Bradley Hand', 'Chalkboard SE', cursive",
    fontSize: 14, captionSize: 14, arrowWidth: 1.3, arrowHead: 8, colorHetero: false, sketch: 1,
  },
];

export const DEFAULT_STYLE: StyleSpec = PRESETS[0];

/** Journal column widths in points (1 in = 72 pt). */
export const COLUMNS: { name: string; width: number }[] = [
  { name: "None", width: 0 },
  { name: "Single column (8.25 cm, ACS)", width: 234 },
  { name: "Double column (17.8 cm, ACS)", width: 504 },
  { name: "Single column (8.3 cm, RSC)", width: 235 },
  { name: "Double column (17.1 cm, RSC)", width: 485 },
];

const KEY = "mechdraw.userStyles";

export function userStyles(): StyleSpec[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) || "[]");
  } catch {
    return [];
  }
}
export function saveUserStyle(s: StyleSpec): void {
  const list = userStyles().filter((x) => x.name !== s.name);
  list.push(s);
  localStorage.setItem(KEY, JSON.stringify(list));
}
export function allStyles(): StyleSpec[] {
  return [...PRESETS, ...userStyles()];
}
