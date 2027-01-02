import type { Doc } from "../model/types";
import { packPictures, unpackPictures } from "../model/pictures";

// Drawings the user keeps to insert again: a catalytic triad, a substrate, a formatted cycle.

const KEY = "mechdraw.templates";

export interface Template {
  id: string;
  name: string;
  /** The parts of the drawing, in bond units; the style is the one it was saved with (for its preview). */
  doc: Doc;
}

export function templates(): Template[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) || "[]") as Template[];
    return Array.isArray(list) ? list.filter((t) => t && t.id && t.name && t.doc && Array.isArray(t.doc.atoms)).map((t) => ({ ...t, doc: unpackPictures(t.doc) })) : [];
  } catch {
    return [];
  }
}

const store = (list: Template[]) => localStorage.setItem(KEY, JSON.stringify(list.map((t) => ({ ...t, doc: packPictures(t.doc) }))));

/** Keep a drawing under a name, first in the list; one with the same name is replaced. Throws when storage is full. */
export function saveTemplate(name: string, doc: Doc): void {
  store([{ id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name, doc }, ...templates().filter((t) => t.name !== name)]);
}

export function renameTemplate(id: string, name: string): void {
  store(templates().map((t) => (t.id === id ? { ...t, name } : t)));
}

export function deleteTemplate(id: string): void {
  store(templates().filter((t) => t.id !== id));
}
