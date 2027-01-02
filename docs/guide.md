# mechdraw guide

Reference for all features and keyboard shortcuts. On Windows and Linux, use Ctrl where this page says ⌘.

## Drawing from scratch

- Bonds: single, double (auto, left, right or centred second line), triple, aromatic/delocalised, wedge, hashed wedge, wavy, bold, dative, hydrogen bond (dotted) and partial (dashed).
- Rings of 3 to 8 atoms and benzene. Click empty space for a new ring, an atom for a spiro ring, or a bond to fuse a ring onto it. Keep the button pressed and drag to turn the ring (or move a fused ring to the other side of the bond) before letting go. Chains: drag to draw a zig-zag.
- Any element, from the shortcuts or the periodic table. Atoms carry charges, radicals, isotopes, lone pairs, explicit H counts, colours and small atom-name tags (C1, O1, N_ε).
- Implicit hydrogens are added as you draw (OH, NH₂, HN⁺…), placed on the side away from the bonds.
- **Valence checks while you draw**: an atom with too many bonds for its element and charge gets a red marker; the problem is shown in the side panel, the status bar and on hover. Mark any atom *Don't check* for fragments and transition states. The check also catches drawings whose bonds add up but that can't exist: a linear atom or a trans double bond in a small ring, a double bond at a small bridgehead (Bredt's rule), charges an element can't carry, like charges side by side, sulfonium or phosphonium without its +, and hybrid rings that can't be written with alternating bonds. Intermediates such as carbenium ions, ylides, arynes and metal complexes are accepted; for a carbene, set its hydrogens to 0 and draw the lone pair. Labels can be condensed formulas as well as abbreviations: type COOCH3, N(CH3)2, OCH2CH3 or SO2NH2 (or from the far end, H3COOC) and the group counts in the formula, mass, 3D model and exports. **Check drawing** runs RDKit's full sanitisation and lists what is easy to misread: contradictory or pointless wedges, straight or bent bonds that suggest the wrong atom, atoms on top of a foreign bond, crossing molecules, Na or K drawn covalently, and labels that count as text only.

## Mechanisms

- **Curved arrows**: drag from a bond, an atom (lone pair) or empty space to where the electrons go; full heads for electron pairs, fishhooks for single electrons. Arrows stay attached to their atoms and bonds when molecules move. From OH, SH or NH an arrow starts at the H when it goes to that side (the electrons of the bond to H); choose the other letter under *Starts at* in the panel, or drag the start onto it. Select one and drag the blue dot to bend it; hover it and press `F` to bend the other way, `R` to reverse, `1`/`2` for half/full head.
- **Residues**: Ser, Thr, Cys, Tyr, His (three protonation states), Lys, Asp, Glu, Arg, Asn, Gln, Met, Phe, Trp, Ala and backbone N–H / C=O, drawn as real side chains on a wavy backbone stub. Click to place, or drag to point the side chain. The residue name is the stub's label: hover it and press Enter to change it (`Ser_nuc`, `His^41`, `Lys_{91}`).
- **Catalytic cycles**: select the intermediates and press the cycle button. They are placed around a circle, clockwise from the top, and joined by thick grey arcs with gaps at each station. Arcs can be made thicker, thinner, longer or shorter, recoloured, or have their heads removed from the right-click menu. *Reverse direction* in the panel turns an arrow round in its place.
- Dashed lines for stage dividers, captions with a grey pill or box behind them (TURN-OVER), H-bonds (dotted bond tool) and the curved arrow tool with free ends for substrates going in and products coming out.

## Schemes: reversible steps, energies, pockets and linked cycles

- **Names on a cycle**: double-click an arc and type. The name sits outside the circle, inside it, or as a tag on the line (SET, HAT), always clear of the arc and its branches. A name such as −H₂O counts in *Check drawing*.
- **Reversible steps**: select an arc and choose ⇌ under *Step*; the uneven form has a shorter reverse line.
- **Linked cycles** (Mechanism section, Insert menu): two cycles that touch, with SET, HAT or any other tag between them and, if wanted, hν. Every step has a space to click and draw in.
- **Energy profile** (Mechanism section, Insert menu): write one state per line with its energy (`TS1‡ 16.2`) and the diagram draws itself. An empty line starts another path, to compare a mutant with the wild type; a line without a number names the path; `-` leaves a state out. Double-click the diagram to change it.
- **Active-site pocket**: select the substrate and the residues and press the button for an outline moulded around them, behind the structures. *Fit again* in the side panel follows them after you move things.
- **Arrows to a bond about to form**: end a curved arrow halfway to the other atom. A dashed line shows the two atoms, and the arrow stays between them when either moves.
- **Two paths** (Arrows): one arrow that splits in two; *Above* and *Below* name the paths, *Spread* sets how far apart they end.
- **Symbols**: electron, electricity, light (hν), chelating ligand (set the donor atoms in the side panel) and sphere.

## Conditions, compound numbers and pictures

- **Conditions on an arrow**: double-click a reaction arrow, or select it, and type under *Above* and *Below* in the panel (reagents, solvent, temperature). The text stays centred on the arrow and moves with it; the numbers in formulas such as K2CO3 are lowered.
- **Compound numbers** (Structure ▸ Number compounds): a bold **1**, **2**, **3** under each molecule. The numbers follow the reading order of the page and are worked out again when a compound is added, moved or deleted. In the panel a number can become a variant of another compound (**2a**, **2b**), and text can be added around it: **2** (92%).
- **Pictures** (Insert ▸ Picture…, drop a file on the page, or paste): PNG, JPEG and other formats, for an active site made in PyMOL for example. A picture lies under the drawing. Drag a corner to resize it, and use the panel for its width in centimetres, its opacity and *Lock*, which lets you draw over it. Edit ▸ Unlock pictures frees it again.

## Editing like ChemDraw

- Select tool (V): click, Shift-click, drag a box, Alt-drag a lasso; double-click selects a whole molecule. A selection shows handles to resize (corners) and rotate (top). Turn on *Resize lines & text too* in the side panel to scale a selection as a picture.
- **Right-click a bond** to change its order, style, double-bond position, direction or colour. Right-click an atom for element, charge, H count, lone pairs and colour.
- **Hover an atom and type** a letter to change it: `c n o s p f i b h`, `l` = Cl, `r` = Br; `+`/`-` charge, `.` radical, `:` lone pair, `1`–`3` grow a bond. **Enter** opens a text box on the atom: type `N`, `OH`, `NH3+`, `O-`, `Fe2+`, an abbreviation (`CO2Me`, `OTs`, `Boc`, `Ph`…; it reads `MeO2C` when it hangs off the left) or any label (`Ser_nuc`, `His^41`, `(...)`). Digits in labels become subscripts; `_x` and `^x` give sub- and superscripts.
- **Hover a bond and type** `1` `2` `3` `4` (aromatic), `w` wedge, `h` hash, `y` wavy, `b` bold, `d` dashed, `0` H-bond, `f` flip.
- Tool keys when not hovering: `V` select, `E` eraser, `T` text, `1`/`2`/`3` bonds, `W`/`H` wedges, `C` chain, `R` benzene, `A` arrow. Undo/redo, copy/paste, duplicate (⌘D), arrow keys nudge (Shift for bigger steps), ⌘0 fit.
- Captions with sub/superscripts and bold, and reaction, equilibrium, resonance and retrosynthesis arrows.

## Drawing styles

Presets for ACS Document 1996 (14.4 pt bonds, 0.6 pt lines, 10 pt Arial), RSC, Wiley, a colour figure style, a presentation style and a hand-sketched style. Every value (bond length, line and bold widths, double-bond spacing, wedge width, hash spacing, label margin, fonts and sizes, arrow width and head) can be changed in **Edit → Style…** (or *Edit style…* at the bottom of the style list) and saved as your own style. Changing the bond length rescales the whole figure. A column-width guide (ACS and RSC single and double columns) shows the printed size.

## Chemistry (RDKit, offline)

- Insert SMILES, molfiles, SDF or InChI (⌘I, or paste).
- **Clean up** redraws selected molecules with tidy 2D coordinates, keeping their position, orientation and wedges.
- **Stereo labels** (Structure ▸ Stereo labels): R, S, E and Z beside the centres and double bonds. A centre that no wedge defines gets an orange **?**, which is not exported; *Check drawing* and the Identity card list these centres too.
- **Protonate at a pH** (Structure ▸ Protonate at a pH…): lists the acidic and basic groups of the selected molecules with a typical pKa and the charge at the pH you choose. Change any of them by hand before applying. The pKa values are estimates for water; they can shift by several units inside an active site.
- **Structure from a picture** (Insert ▸ Structure from a picture…, or *Read structure…* on a picture already on the page): turns a printed structure into an editable one, on this computer. The picture and the result are shown side by side, with the doubtful spots numbered. Drag a frame to read one structure of a larger figure. Always compare the two before using the result. It reads clean line drawings with letters in a normal typeface; photographs, handwriting, curved arrows and labels with long names are not read.
- The side panel shows formula, mass, canonical SMILES and InChIKey of the selected molecule.

## Files

- Native `.mechdraw` documents (JSON), autosaved between sessions.
- Opens ChemDraw **CDX** and **CDXML** (molecules, abbreviations, text with sub/superscripts, colours, reaction arrows, curved electron-pushing arrows, cycle arcs and caption backgrounds).
- Opens MOL, SDF and SMILES files.
- **Clean start**: every launch opens a blank drawing. File ▸ Reopen last session brings back what was on the canvas when the app closed.
- **Insert by name** (Insert ▸ Name, SMILES, CAS…, ⌘I): type a name, abbreviation or CAS number (PLP, L-serine, pNPA, MDA, 101-68-8, DMSO…) with suggestions as you type. The offline dictionary (`src/names/dictionary.ts`) covers amino acids, cofactors (PLP, ThDP, NAD(H), FAD, CoA, SAM…), hydrolase substrates and inhibitors, polyurethane building blocks, solvents and buffers. Ticking *online lookup* also asks PubChem, for IUPAC and trade names; the name is then sent to NCBI.
- **Name of the selected compound** in the side panel, with its CAS number, from the dictionary. For anything else, *look up online* asks PubChem by InChIKey (automatic when online lookup is on).
- **Menus:** File, Edit (undo, clipboard, flip, colours, Style…), Insert (name/SMILES, amino acids, residues, rings, groups, from file, mechanism script, catalytic cycle), Structure (Check, Clean up, 3D view, name ↔ structure, highlight a group, expand abbreviations) and About (shortcuts).
- **Side bar:** one **Ring** button opens every ring, including two cyclohexane chairs; the **groups** button (CH₃, OMe, CO₂H, NO₂, Boc…) replaces an end atom, grows from any other atom, or places the group on empty space.
- **Text:** select a caption (or type one) and the side panel sets its font (sans, serif or mono), size, alignment, colour, background, bold, italic and underline. While typing, select characters and click B, I, U, x₂ or x² to style only those. PDF export embeds matching Liberation fonts.
- **Side panel:** the drawing settings of the selection come first, and its name, formula, identifiers and the 2D/3D switch are always below them. Click a colour to open the palette, a heading to fold its card, a formula or identifier to copy it. Sliders change the drawing while you drag. Drag the panel's left edge to resize it, or hide it with the button there.
- **Arrows:** select any arrow (straight, curved or cycle arc) to change its colour, or set the colour for new arrows in Edit → Colour for new arrows.
- **Insert bar** in the toolbar: type a name, abbreviation, CAS number or SMILES and press Enter. **⋯** opens the full insert dialog (molfile/SDF, online lookup).
- **Amino acids** button (side bar, under *Biochemistry*, or Insert → Amino acid or peptide): click any of the 20 amino acids (plus Sec, Orn) to add it as a side chain on a backbone stub, a residue in a chain (stubs on N and C), a free amino acid or a zwitterion, optionally with pH 7 charges. The picker stays open so you can add several. Choose **Peptide** to build a chain: click amino acids in order (or type `SHD` or `Ser-His-Asp`), pick the ends (free, zwitterion, stubs inside a protein, or Ac…NH₂) and press *Add peptide*.
- **Mechanism script** (Insert ▸ Mechanism from script, ⇧⌘M, or just paste one): draws a mechanism written as text by ChatGPT, Claude or you. Each species is SMILES with numbered atoms, curved arrows go between numbered atoms (`arrow: lp 7 -> 2`, `arrow: 2=3 -> 3`), and `step:`, `in:`, `out:` lines label the steps. mechdraw lays out the structures (turned to match the step before), places editable curved arrows, arranges a row or a catalytic cycle, and checks that every bond change has an arrow and that atoms and charge balance. *Copy prompt for a chat* puts the format on the clipboard to give to any chat assistant. Format: [mechanism-script.md](mechanism-script.md). `.mech` files open directly.
- **3D**: builds a 3D structure of the selected molecule locally (OpenChemLib conformer + MMFF94s+ minimisation) and shows it in a rotatable viewer (3Dmol.js): sticks, ball-and-stick or space-filling, hydrogens on/off, spin, another conformer, save PNG or a 3D molfile.
- **Resonance in a ring:** select the ring and choose under *Electrons* how it is drawn: alternating double bonds, a dashed line inside every bond, a circle or a dashed circle.
- **Ring shading:** select a ring (or right-click one of its bonds) and pick a colour under *Shade rings*, flat or as a radial gradient.
- **Highlights:** a soft halo behind any atoms and bonds, in any colour. **Structure → Highlight a group…** finds a group everywhere in the drawing (ester, amide, peptide bond, carbamate, urea, thioester, carbonate, anhydride, acid, phosphate ester, acetal, imine, isocyanate, thiol, disulfide, aromatic ring) or any SMARTS pattern, including groups inside labels such as CO2Me.
- Exports **PDF** (vector, fonts embedded), SVG (vector), **TIFF** (LZW) and PNG at 300/600/1200 dpi with the resolution stored in the file, MOL, SDF and SMILES. Group abbreviations are expanded into full structures in chemical exports.
- **Figures that open again**: exported PDF, SVG and PNG files carry the drawing inside, so opening or dropping one in mechdraw brings back the editable original. Anyone who gets the file can do the same; turn it off in File ▸ Export ▸ *Keep PDF, SVG and PNG editable in mechdraw*. The drawing is lost when another program saves the file again.
- Exports ChemDraw **CDXML**: molecules with labels, charges, wedges and colours, captions (with their pill backgrounds), reaction arrows, and curved arrows and cycle arcs as Bézier curves with arrowheads, so they stay editable in ChemDraw.
- **Draw next step** (Mechanism section, Structure menu, ⌘↩): follows the curved arrows on the selected species and draws what they give, beside it with a reaction arrow or at the next free place.
- **Check from step to step**: *Check drawing* also compares each species with the next, over a whole cycle or scheme. Atoms and charge must balance with what the side arrows bring in and take out (EtOH, H₂O, H⁺ or a drawn structure).
- **Catalytic cycle** from selected species sizes the circle to the structures, follows the order of the arrows between them and moves captions and step names along.
- **Spaces in a new cycle**: Insert ▸ Catalytic cycle gives every step a space to click. It opens on its own sheet at full size; *Done* puts the drawing in the cycle, shrunk to fit if needed, or with the circle made larger instead. Hover over a filled space for its *Edit* button. The placeholders are never exported.
- **My templates**: save any selection (triad, active site, ligand) and insert it again from the side bar, the Insert menu or the welcome screen. They are kept on this computer.
- **Copy** (⌘C) also puts a picture on the clipboard, to paste into PowerPoint, Word or Keynote. *Copy as SMILES* is in the Edit menu.
- PDF text is set in Liberation Sans (SIL Open Font License, `public/fonts`), which has the same metrics as Arial and Helvetica, so journals' "all fonts embedded" check passes and labels sit where they do on screen.
