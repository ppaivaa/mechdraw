// Turning names into structures and structures into names. The offline dictionary always comes
// first; PubChem (which also understands IUPAC and trade names) is used only when the user has
// turned online lookup on, because the name or InChIKey is sent to the NCBI server.

import { DICTIONARY, lookupName, type Entry } from "./dictionary";
import { rdkit } from "../chem/rdkit";

const PREF = "mechdraw.onlineNames";
const PUG = "https://pubchem.ncbi.nlm.nih.gov/rest/pug";

export function onlineEnabled(): boolean {
  try {
    return localStorage.getItem(PREF) === "1";
  } catch {
    return false;
  }
}

export function setOnline(on: boolean): void {
  try {
    localStorage.setItem(PREF, on ? "1" : "0");
  } catch { /* private mode */ }
}

export interface Resolved {
  smiles: string;
  name: string;
  source: "dictionary" | "PubChem";
  cas?: string;
}

async function pubchemJSON(path: string): Promise<any | null> {
  const r = await fetch(`${PUG}/${path}`, { headers: { Accept: "application/json" } });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`PubChem answered ${r.status}`);
  return r.json();
}

/** SMILES for a name, synonym or CAS number: dictionary, then PubChem if allowed. */
export async function resolveName(q: string, online = onlineEnabled()): Promise<Resolved | null> {
  const hit = lookupName(q);
  if (hit) return { smiles: hit.smiles, name: hit.name, source: "dictionary", cas: hit.cas };
  if (!online) return null;
  const j = await pubchemJSON(`compound/name/${encodeURIComponent(q.trim())}/property/SMILES,IsomericSMILES,Title/JSON`);
  const p = j?.PropertyTable?.Properties?.[0];
  const smiles = p?.SMILES ?? p?.IsomericSMILES ?? p?.CanonicalSMILES;
  return smiles ? { smiles, name: p.Title ?? q, source: "PubChem" } : null;
}

let keyIndex: Promise<Map<string, Entry>> | null = null;

/** Dictionary entries by InChIKey, computed once with RDKit. */
function byKey(): Promise<Map<string, Entry>> {
  keyIndex ??= (async () => {
    const m = await rdkit();
    const out = new Map<string, Entry>();
    for (const e of DICTIONARY) {
      const mol = m.get_mol(e.smiles);
      if (!mol) continue;
      try {
        const inchi = mol.get_inchi();
        if (inchi) out.set(m.get_inchikey_for_inchi(inchi), e);
      } finally {
        mol.delete();
      }
    }
    return out;
  })();
  return keyIndex;
}

export interface Named {
  name: string;
  cas?: string;
  /** "dictionary" when the structure matches exactly, "skeleton" when only stereo or charge differs. */
  match: "dictionary" | "skeleton" | "PubChem";
  iupac?: string;
}

/** Name for a structure, from its InChIKey: exact dictionary match, then same skeleton. */
export async function nameOffline(inchikey: string): Promise<Named | null> {
  if (!inchikey) return null;
  const idx = await byKey();
  const exact = idx.get(inchikey);
  if (exact) return { name: exact.name, cas: exact.cas, match: "dictionary" };
  const skel = inchikey.slice(0, 14);
  for (const [k, e] of idx) if (k.slice(0, 14) === skel) return { name: e.name, cas: e.cas, match: "skeleton" };
  return null;
}

/** Common and IUPAC name from PubChem by InChIKey (only when online lookup is on). */
export async function nameOnline(inchikey: string): Promise<Named | null> {
  const j = await pubchemJSON(`compound/inchikey/${encodeURIComponent(inchikey)}/property/Title,IUPACName/JSON`);
  const p = j?.PropertyTable?.Properties?.[0];
  return p ? { name: p.Title ?? p.IUPACName, iupac: p.IUPACName, match: "PubChem" } : null;
}
