// The mechanism script: a small text format that a chat assistant (or a person) writes and mechdraw
// draws. The writer supplies the chemistry (species as SMILES with numbered atoms, the curved arrows
// between numbered atoms, what comes in and goes out); mechdraw does all the geometry.
//
//   title: Acylation of the active-site serine
//   layout: linear                      (or cycle)
//   species: [CH3:1][C:2](=[O:3])[O:4]CC.[*:20]C[O:7][H:8]
//   label: ester + Ser
//   label 20: Ser195                    (name a "*" stub: a residue)
//   tag 7: Oγ                           (small atom name)
//   arrow: lp 7 -> 2                    (lone pair on 7 attacks atom 2)
//   arrow: 2=3 -> 3                     (the C=O π bond moves onto O3)
//   step: nucleophilic attack           (text on the arrow to the next species)
//   in: H2O / out: EtOH
//   species: …
//
// This file only parses and checks; drawing is in draw.ts.

export interface Problem {
  level: "error" | "warning";
  message: string;
  /** 1-based line in the script, when there is one. */
  line?: number;
}

/** One end of a curved arrow: an atom (lone pair, charge) or a pair of atoms (a bond, or one that forms). */
export interface End {
  atoms: number[];
  lonePair?: boolean;
}

export interface ArrowSpec {
  from: End;
  to: End;
  half: boolean;
  flip: boolean;
  color?: string;
  line: number;
}

export interface Species {
  smiles: string;
  line: number;
  label?: string;
  /** map number -> residue name shown beside a "*" stub, or a free label replacing the atom */
  names: Map<number, string>;
  tags: Map<number, string>;
  arrows: ArrowSpec[];
  highlights: { atoms: number[]; color?: string; line: number }[];
  /** Hydrogen bonds drawn as dotted lines (donor H or heavy atom, acceptor); they also place the fragments. */
  hbonds: { a: number; b: number; line: number }[];
  /** Name of the stage this species opens (acylation, deacylation…), from a "stage:" line before it. */
  stage?: string;
}

/** What happens between species[i] and the next one (for a cycle, the last one leads back to the first). */
export interface Transition {
  text: string[];
  ins: string[];
  outs: string[];
}

export interface Script {
  title?: string;
  layout: "linear" | "cycle";
  /** Draw long unnumbered alkyl chains as one label (C15H31); on unless "abbreviate: off". */
  abbreviate: boolean;
  species: Species[];
  steps: Transition[];
}

const KEY = /^([A-Za-z]+)(?:[ \t]+([^:]*?))?[ \t]*:[ \t]*(.*)$/;
const COLOUR = /^(#[0-9a-f]{3}(?:[0-9a-f]{3})?|[a-z]+)$/i;

function parseEnd(s: string): End | null {
  const t = s.trim().replace(/^(?:bond|atom)\s+/i, "");
  const lp = /^(?:lp|lone\s*pair|:)\s*(\d+)$/i.exec(t);
  if (lp) return { atoms: [+lp[1]], lonePair: true };
  const one = /^(\d+)$/.exec(t);
  if (one) return { atoms: [+one[1]] };
  const two = /^(\d+)\s*(?:-|=|#|~|\.\.\.|…|–|:|\s)\s*(\d+)$/.exec(t);
  if (two && two[1] !== two[2]) return { atoms: [+two[1], +two[2]] };
  return null;
}

/** Parse a script. Unknown lines and malformed arrows are reported, not fatal. */
export function parseScript(text: string): { script: Script; problems: Problem[] } {
  const script: Script = { layout: "linear", abbreviate: true, species: [], steps: [] };
  let pendingStage: string | undefined;
  const problems: Problem[] = [];
  const cur = () => script.species[script.species.length - 1];
  const step = () => script.steps[script.steps.length - 1];
  const lines = text.replace(/\r/g, "").split("\n");
  lines.forEach((raw, i) => {
    const line = i + 1;
    // comments: whole lines starting with # or //, or " # …" after whitespace (SMILES never holds spaces)
    let l = raw.trim();
    if (!l || l.startsWith("#") || l.startsWith("//") || l.startsWith("```")) return;
    l = l.replace(/\s+(?:#|\/\/)\s.*$/, "").trim();
    const m = KEY.exec(l);
    if (!m) {
      problems.push({ level: "warning", line, message: `Line not understood: “${l}”` });
      return;
    }
    const key = m[1].toLowerCase(), arg = (m[2] ?? "").trim(), val = m[3].trim();
    const needSpecies = () => {
      if (cur()) return true;
      problems.push({ level: "error", line, message: `“${key}” comes before the first species line` });
      return false;
    };
    switch (key) {
      case "title":
      case "mechanism":
      case "name":
        script.title = val;
        return;
      case "layout":
        if (/^cycl/i.test(val)) script.layout = "cycle";
        else if (/^(linear|scheme|row)/i.test(val)) script.layout = "linear";
        else problems.push({ level: "warning", line, message: `Layout “${val}” unknown; use linear or cycle` });
        return;
      case "species":
      case "smiles":
      case "structure":
      case "intermediate":
      case "product":
        if (!val) {
          problems.push({ level: "error", line, message: "Species line without SMILES" });
          return;
        }
        script.species.push({ smiles: val.split(/\s+/)[0], line, names: new Map(), tags: new Map(), arrows: [], highlights: [], hbonds: [], stage: pendingStage });
        pendingStage = undefined;
        if (/\s/.test(val)) cur().label = val.slice(val.indexOf(" ")).trim().replace(/^["“(]|["”)]$/g, "") || undefined;
        script.steps.push({ text: [], ins: [], outs: [] });
        return;
      case "stage":
      case "phase":
        pendingStage = val;
        return;
      case "abbreviate":
      case "abbreviations":
        script.abbreviate = !/^(off|no|false|0)$/i.test(val);
        return;
      case "label":
      case "caption":
        if (!needSpecies()) return;
        if (!arg) cur().label = val;
        else if (/^\d+$/.test(arg)) cur().names.set(+arg, val);
        else problems.push({ level: "warning", line, message: `“label ${arg}:” needs an atom number` });
        return;
      case "tag":
        if (!needSpecies()) return;
        if (/^\d+$/.test(arg)) {
          cur().tags.set(+arg, val);
          if (val.length > 8) problems.push({ level: "warning", line, message: `Tag “${val}” is long and will crowd the drawing; use a short atom name such as Oγ or C1` });
        }
        else problems.push({ level: "warning", line, message: `“tag ${arg}:” needs an atom number` });
        return;
      case "arrow":
      case "push":
      case "curve": {
        if (!needSpecies()) return;
        const words = val.split(/\s+/);
        let half = false, flip = false, color: string | undefined;
        const rest: string[] = [];
        for (const w of words) {
          const lw = w.toLowerCase();
          if (lw === "half" || lw === "fishhook" || lw === "radical") half = true;
          else if (lw === "flip") flip = true;
          else if (lw === "full") half = false;
          else if (/^(colou?r)=/.test(lw)) color = w.slice(w.indexOf("=") + 1);
          else rest.push(w);
        }
        const parts = rest.join(" ").split(/\s*(?:->|→|=>|to)\s*/);
        const from = parts.length === 2 ? parseEnd(parts[0]) : null;
        const to = parts.length === 2 ? parseEnd(parts[1]) : null;
        if (!from || !to) {
          problems.push({ level: "error", line, message: `Arrow not understood: “${val}”. Write e.g. “arrow: lp 7 -> 2” or “arrow: 2=3 -> 3”` });
          return;
        }
        if (color && !COLOUR.test(color)) color = undefined;
        cur().arrows.push({ from, to, half, flip, color, line });
        return;
      }
      case "hbond":
      case "h-bond":
      case "hydrogenbond": {
        if (!needSpecies()) return;
        const nums = val.split(/[\s,\-–·.:]+/).filter((w) => /^\d+$/.test(w)).map(Number);
        if (nums.length !== 2 || nums[0] === nums[1]) problems.push({ level: "warning", line, message: "H-bond needs two atom numbers, e.g. “hbond: 8 9”" });
        else cur().hbonds.push({ a: nums[0], b: nums[1], line });
        return;
      }
      case "highlight": {
        if (!needSpecies()) return;
        const words = val.split(/[\s,]+/).filter(Boolean);
        const atoms = words.filter((w) => /^\d+$/.test(w)).map(Number);
        const c = words.find((w) => !/^\d+$/.test(w))?.replace(/^colou?r=/i, "");
        if (!atoms.length) problems.push({ level: "warning", line, message: "Highlight needs atom numbers" });
        else cur().highlights.push({ atoms, color: c && COLOUR.test(c) ? c : undefined, line });
        return;
      }
      case "step":
      case "reagent":
      case "reagents":
      case "conditions":
      case "text":
        if (needSpecies()) {
          step().text.push(val);
          if (val.split(/\s+/).length > 6) problems.push({ level: "warning", line, message: "Long step text crowds the scheme; a few words (“nucleophilic attack”) read best" });
        }
        return;
      case "in":
      case "add":
      case "adds":
      case "enters":
        if (needSpecies()) step().ins.push(...val.split(/\s*[,;+]\s*/).filter(Boolean));
        return;
      case "out":
      case "release":
      case "releases":
      case "leaves":
      case "loses":
        if (needSpecies()) step().outs.push(...val.split(/\s*[,;+]\s*/).filter(Boolean));
        return;
      default:
        problems.push({ level: "warning", line, message: `Unknown keyword “${key}”` });
    }
  });
  if (!script.species.length) problems.push({ level: "error", message: "No species: add at least one “species: SMILES” line" });
  return { script, problems };
}

/** Does this look like a mechanism script rather than a SMILES or molfile? */
export function isScript(text: string): boolean {
  return /^\s*(species|smiles|structure)\s*:/im.test(text) && !/M {2}END/.test(text);
}

// ---------------------------------------------------------------- step-to-step checks

/** The bits of one drawn species the checks need, keyed by atom-map number. */
export interface SpeciesGraph {
  /** map number -> element */
  els: Map<number, string>;
  /** map pair "a-b" (a < b) -> bond order */
  bonds: Map<string, number>;
  /** total formal charge of the species (all atoms, mapped or not) */
  charge: number;
}

export const pairKey = (a: number, b: number) => (a < b ? `${a}-${b}` : `${b}-${a}`);

/**
 * Compare each species with the next one: every bond made, broken or changed between numbered atoms
 * should have a curved arrow that explains it, every arrow should change something, and atoms and
 * charge should be conserved unless the step says what comes in or goes out.
 */
export function checkMechanism(script: Script, graphs: SpeciesGraph[]): Problem[] {
  const out: Problem[] = [];
  const n = script.species.length;
  const pairs = script.layout === "cycle" && n > 2 ? n : n - 1;
  for (let i = 0; i < pairs; i++) {
    const A = script.species[i], B = script.species[(i + 1) % n];
    const ga = graphs[i], gb = graphs[(i + 1) % n];
    if (!ga || !gb) continue;
    const st = script.steps[i];
    const where = `step ${i + 1} → ${((i + 1) % n) + 1}`;
    const exchange = st.ins.length > 0 || st.outs.length > 0;
    // atoms
    for (const [k, el] of ga.els) {
      const e2 = gb.els.get(k);
      if (e2 && e2 !== el) out.push({ level: "error", line: B.line, message: `${where}: atom ${k} is ${el} before and ${e2} after` });
    }
    const gone = [...ga.els.keys()].filter((k) => !gb.els.has(k));
    const fresh = [...gb.els.keys()].filter((k) => !ga.els.has(k));
    if (gone.length && !st.outs.length) out.push({ level: "warning", line: B.line, message: `${where}: atom${gone.length > 1 ? "s" : ""} ${gone.join(", ")} disappear${gone.length > 1 ? "" : "s"}; add an “out:” line for what leaves` });
    if (fresh.length && !st.ins.length) out.push({ level: "warning", line: B.line, message: `${where}: atom${fresh.length > 1 ? "s" : ""} ${fresh.join(", ")} appear${fresh.length > 1 ? "" : "s"}; add an “in:” line for what comes in` });
    if (ga.charge !== gb.charge && !exchange) out.push({ level: "warning", line: B.line, message: `${where}: total charge goes from ${ga.charge} to ${gb.charge} with nothing in or out` });
    // bonds between atoms present on both sides
    const both = (k: string) => k.split("-").every((x) => ga.els.has(+x) && gb.els.has(+x));
    const touched = A.arrows.map((a) => new Set([...a.from.atoms, ...a.to.atoms]));
    const keys = new Set([...ga.bonds.keys(), ...gb.bonds.keys()].filter(both));
    for (const k of keys) {
      const o1 = ga.bonds.get(k) ?? 0, o2 = gb.bonds.get(k) ?? 0;
      if (o1 === o2) continue;
      const [x, y] = k.split("-").map(Number);
      // aromatic ↔ Kekulé shifts are not real changes
      if ((o1 === 1.5 && o2 >= 1) || (o2 === 1.5 && o1 >= 1)) continue;
      if (touched.some((s) => s.has(x) && s.has(y))) continue;
      const what = o1 === 0 ? "forms" : o2 === 0 ? "breaks" : `goes from order ${o1} to ${o2}`;
      out.push({ level: "warning", line: A.arrows[0]?.line ?? A.line, message: `${where}: bond ${x}–${y} ${what} but no arrow explains it` });
    }
    // each arrow should change a bond it points at
    for (const a of A.arrows) {
      const all = [...a.from.atoms, ...a.to.atoms];
      if (!all.every((x) => ga.els.has(x) && gb.els.has(x))) continue;
      const order = (g: SpeciesGraph, p: number, q: number) => g.bonds.get(pairKey(p, q)) ?? 0;
      const changed = (p: number, q: number, sign: number) => {
        const d = order(gb, p, q) - order(ga, p, q);
        return sign > 0 ? d > 0 : d < 0;
      };
      let ok = true;
      if (a.from.atoms.length === 2) ok = changed(a.from.atoms[0], a.from.atoms[1], -1);
      if (a.to.atoms.length === 2) {
        ok = ok && changed(a.to.atoms[0], a.to.atoms[1], +1);
      } else {
        const t = a.to.atoms[0];
        const src = a.from.atoms.filter((s) => s !== t);
        // electrons moving onto an atom of their own bond change no other bond
        if (src.length && !(a.from.atoms.length === 2 && a.from.atoms.includes(t))) ok = ok && src.some((s) => changed(s, t, +1));
      }
      if (!ok) out.push({ level: "warning", line: a.line, message: `${where}: arrow ${a.from.atoms.join("–")} → ${a.to.atoms.join("–")} doesn't match a bond change in the next species` });
    }
  }
  return out;
}

/** Instructions for a chat assistant: paste them in, discuss the mechanism, ask for the script. */
export const LLM_PROMPT = `When I ask for a mechanism “for mechdraw”, write it in the mechdraw mechanism script format, inside one code block, and nothing else in the block.

Format (one item per line):
title: <text>
layout: linear | cycle            (use cycle for enzyme and other catalytic cycles that regenerate the catalyst)
stage: <name>                     (optional, before a species: starts a stage of the cycle, e.g. Acylation, Deacylation)
species: <SMILES>                 (starts a new structure; every atom that takes part in an arrow or changes bonds gets a map number, e.g. [C:2], [O:7], [H:8])
label: <short caption under the structure>
label <n>: <text>                 (names a * stub, e.g. the backbone of a residue: [*:20] with "label 20: Ser195")
tag <n>: <text>                   (optional small atom name, at most a few characters, e.g. "tag 7: Oγ")
arrow: <from> -> <to> [half] [color=#c00]
    from: "lp 7" (lone pair on atom 7), "7" (atom 7: a charge or lone pair), or "2=3" / "2-3" (the electrons of bond 2–3)
    to:   "2" (atom 2), "2-7" (a bond that forms between 2 and 7, or an existing bond), or "3" for electrons moving onto atom 3
    half = one-electron (fishhook) arrow
highlight: <n> <n> ... [color]    (soft halo behind atoms)
hbond: <n> <m>                    (dotted hydrogen bond between atoms n and m, e.g. Ser O–H···N His; also places the residues next to each other)
step: <2–4 words on the reaction arrow to the next species, e.g. "nucleophilic attack">
in: <what enters at that step, e.g. H2O>
out: <what leaves, e.g. MeOH>

Rules:
- Keep the same map number for the same atom in every species, so mechdraw can check the steps and keep the drawings aligned.
- Arrows belong to the species they are drawn on (the one before the step). Write step/in/out lines after that species' arrows.
- Make every bond that forms, breaks or changes order between numbered atoms come from an arrow, and keep charges balanced.
- Write explicit hydrogens that move as atoms with map numbers, e.g. [O:7][H:8].
- Use * with a map number for the rest of a protein (backbone stubs) and name it with "label n:". Leave out residues that take no part in the arrows unless I ask for them.
- Give the hydrogen bonds that hold an active site together, in every species where they exist: e.g. for a catalytic triad Ser O–H···N(ε2) His and His N(δ1)–H···O Asp, numbering the His [nH:31] and the Asp oxygen.
- Keep labels, steps and tags short; explanations belong in our chat, not in the drawing.
- For a cycle, do not repeat the first species at the end: the last step leads back to it. Give that last step an "in:" for the new substrate and an "out:" for the product.
- Long alkyl chains can be written in full; mechdraw draws them as C15H31 and so on.
- For a lone pair forming a π bond to its neighbour, write the arrow to the bond: "arrow: lp 3 -> 2-3".
- Valid SMILES only; no coordinates.

Example (a cycle in two stages):
title: Serine hydrolase
layout: cycle
stage: Acylation
species: [CH3:1][C:2](=[O:3])[O:4][CH2:5][CH3:6].[*:20][CH2:21][O:7][H:8].[*:30]c1c[nH:31]c[n:9]1.[*:40][CH2:41][C:42](=[O:43])[O-:44]
label: Michaelis complex
label 20: Ser195
label 30: His57
label 40: Asp102
hbond: 8 9
hbond: 31 44
arrow: lp 9 -> 8
arrow: 7-8 -> 7
arrow: lp 7 -> 2
arrow: 2=3 -> 3
step: nucleophilic attack
species: [CH3:1][C:2]([O-:3])([O:4][CH2:5][CH3:6])[O:7][CH2:21][*:20].[*:30]c1c[nH:31]c[n+:9]1[H:8].[*:40][CH2:41][C:42](=[O:43])[O-:44]
label: tetrahedral intermediate
label 20: Ser195
label 30: His57
label 40: Asp102
hbond: 31 44
arrow: lp 3 -> 2-3
arrow: 2-4 -> 4
arrow: lp 4 -> 8
arrow: 8-9 -> 9
step: collapse
out: EtOH
in: H2O
stage: Deacylation
species: [CH3:1][C:2](=[O:3])[O:7][CH2:21][*:20].[*:30]c1c[nH:31]c[n:9]1.[*:40][CH2:41][C:42](=[O:43])[O-:44].[H:11][O:10][H:12]
label: acyl-enzyme
label 20: Ser195
label 30: His57
label 40: Asp102
hbond: 11 9
hbond: 31 44
arrow: lp 9 -> 11
arrow: 10-11 -> 10
arrow: lp 10 -> 2
arrow: 2=3 -> 3
step: water attack
species: [CH3:1][C:2]([O-:3])([O:10][H:12])[O:7][CH2:21][*:20].[*:30]c1c[nH:31]c[n+:9]1[H:11].[*:40][CH2:41][C:42](=[O:43])[O-:44]
label: tetrahedral intermediate
label 20: Ser195
label 30: His57
label 40: Asp102
hbond: 31 44
arrow: lp 3 -> 2-3
arrow: 2-7 -> 7
arrow: lp 7 -> 11
arrow: 11-9 -> 9
step: collapse
out: AcOH
in: EtOAc
`;

/** The worked example at the end of the prompt, ready to draw. */
export const EXAMPLE_SCRIPT = LLM_PROMPT.slice(LLM_PROMPT.indexOf("title:", LLM_PROMPT.indexOf("Example")));
