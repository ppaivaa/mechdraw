# Mechanism script

A mechanism script is plain text that describes a reaction mechanism step by step. A chat assistant (ChatGPT, Claude, a local model) or a person writes the chemistry; mechdraw does the drawing and checks it.

## Workflow

1. In mechdraw, click **Mechanism script ▸ Copy prompt for a chat** (or File ▸ Copy prompt for a chat assistant).
2. Paste the prompt into your chat, then discuss the mechanism as usual.
3. Ask for it "for mechdraw". Copy the code block it writes.
4. Paste it in mechdraw (⌘V on the canvas, or the Mechanism script dialog) and click **Draw**.
5. If mechdraw lists problems, click **Copy list** and paste them back to the chat to fix the script.

Everything drawn is ordinary mechdraw objects: move, restyle or delete anything, and undo the whole drawing with ⌘Z. Scripts can be saved as `.mech` files and opened with File ▸ Open.

## Format

One item per line. Blank lines and lines starting with `#` or `//` are ignored, and ` # …` after a line is a comment.

| Line | Meaning |
|---|---|
| `title: …` | Scheme title (top left, or in the middle of a cycle) |
| `layout: linear` or `layout: cycle` | A row of reaction arrows (default) or a catalytic cycle |
| `stage: …` | Before a species: starts a stage (Acylation, Deacylation). In a cycle each stage gets its name in its sector and a dashed divider; in a row, a heading |
| `abbreviate: off` | Draw long alkyl chains in full. By default an unnumbered straight saturated chain of 4 or more carbons is drawn as one label (C15H31, read H31C15 when it hangs off the left); exports write the full chain |
| `species: SMILES [caption]` | Starts a new structure. Atoms that take part get map numbers: `[C:2]`, `[O-:3]`, `[H:8]`. A known name (from the offline dictionary) also works, without numbering |
| `label: …` | Caption under the structure |
| `label n: …` | Names atom `n`: for a `*` stub it is the residue name (Ser195); for another atom it replaces the symbol with text |
| `tag n: …` | Small atom name next to atom `n` (Oγ, C1) |
| `arrow: FROM -> TO [half] [flip] [color=#c00]` | A curved arrow on this structure |
| `highlight: n n n [colour]` | Soft halo behind atoms |
| `hbond: n m` | Dotted hydrogen bond between atoms n and m. It also places the two molecules next to each other, so a catalytic triad (Ser O–H···N His, His N–H···O Asp) is drawn as a chain |
| `step: …` | Text on the arrow from this structure to the next |
| `in: …` / `out: …` | What enters / leaves at that step (H2O, EtOH); shown with side arrows in a cycle |

Arrow ends:

- `lp 7` — a lone pair on atom 7 (the pair is drawn on the atom)
- `7` — atom 7 (a charge, or electrons moving onto it). A lone pair sent to a bonded neighbour (`lp 3 -> 2`) is drawn onto the 2–3 bond, where the new π bond forms
- `2=3`, `2-3` — the bond between atoms 2 and 3; as a target, a bond that forms between them if there is none yet

`half` draws a one-electron (fishhook) arrow, `flip` bends the arrow the other way.

Arrows belong to the structure they are drawn on, the one before the step. Write `step`, `in` and `out` after those arrows.

## Checks

For every step (and, in a cycle, from the last structure back to the first) mechdraw compares the numbered atoms:

- each bond that forms, breaks or changes order needs an arrow touching both atoms;
- each arrow should change the bond it points at;
- numbered atoms that appear or disappear need an `in:` or `out:` line;
- total charge should not change unless something comes in or goes out;
- the same number must be the same element throughout;
- SMILES that break valence rules are drawn anyway, with a warning;
- long step texts (more than six words) and long atom tags are flagged, because they crowd the figure.

Atoms without numbers are drawn but not checked.

## Example

```
title: Serine protease acylation
species: [CH3:1][C:2](=[O:3])[O:4][CH2:5][CH3:6].[*:20][CH2:21][O:7][H:8].[*:30]c1c[nH]c[n:9]1
label: Michaelis complex
label 20: Ser195
label 30: His57
arrow: lp 9 -> 8
arrow: 7-8 -> 7
arrow: lp 7 -> 2
arrow: 2=3 -> 3
step: nucleophilic attack
species: [CH3:1][C:2]([O-:3])([O:4][CH2:5][CH3:6])[O:7][CH2:21][*:20].[*:30]c1c[nH]c[n+:9]1[H:8]
label: tetrahedral intermediate
label 20: Ser195
label 30: His57
```

The parser and checks are in `src/mechanism/script.ts`; layout is in `src/mechanism/draw.ts`. The prompt given to chat assistants is `LLM_PROMPT` in `script.ts`.
