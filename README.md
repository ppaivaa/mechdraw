<div align="center">

<img src="public/icon.svg" width="96" alt="">

# mechdraw

**Chemical structures and reaction mechanisms for publication.**

[**Windows**](https://github.com/ppaivaa/mechdraw/releases/latest/download/mechdraw-windows-setup.exe) &nbsp;·&nbsp; [**Linux**](https://github.com/ppaivaa/mechdraw/releases/latest/download/mechdraw-linux.deb) &nbsp;·&nbsp; [**Mac**](https://github.com/ppaivaa/mechdraw/releases/latest/download/mechdraw-mac.dmg) &nbsp;·&nbsp; [Installation](#installation)

<img src="docs/images/overview.png" alt="mechdraw with riboflavin drawn in 2D, its rings shaded, beside its 3D model">
<br><br>

</div>

<table align="center">
<tr>
<td width="400" align="center" valign="top">
<h3>Import</h3>
<b>ChemDraw</b><br>CDX · CDXML<br><br>
<b>Structures</b><br>MOL · SDF · SMILES · InChI
</td>
<td width="400" align="center" valign="top">
<h3>Export</h3>
<b>Figures up to 1200 dpi</b><br>PDF · SVG · TIFF · PNG<br><br>
<b>ChemDraw and structures</b><br>CDXML · MOL · SDF · SMILES
</td>
<td width="400" align="center" valign="top">
<h3>Offline</h3>
<b>No internet connection required</b><br>All drawings stay on your computer<br><br>
<b>Optional</b><br>PubChem name search
</td>
</tr>
</table>

## Features

<table>
<tr>
<td width="50%" valign="top">
<img src="docs/images/structures.png" alt="Penicillin G with its β-lactam ring marked, next to the list of common groups">
<h3>Structure drawing</h3>
Bonds, rings, every element, common groups, brackets, orbitals and shapes, with valence errors marked during drawing.
</td>
<td width="50%" valign="top">
<img src="docs/images/peptide.png" alt="The amino acid picker and the tripeptide Ser-His-Asp">
<h3>Amino acids and peptides</h3>
Side chains, residues and complete peptides, linear or cyclic (head to tail), with protonation states at pH 7.
</td>
</tr>
<tr>
<td valign="top">
<img src="docs/images/cycle.png" alt="A catalytic cycle with one space left to draw in, and arrows for molecules that join and leave">
<h3>Catalytic cycles</h3>
Cycles with an editable space for each step, and arrows for reagents entering and products leaving.
</td>
<td valign="top">
<img src="docs/images/next-step.png" alt="Curved arrows on an ester and hydroxide, and the tetrahedral intermediate drawn from them">
<h3>Reaction intermediates</h3>
The next intermediate is generated from the curved arrows on the current structure.
</td>
</tr>
<tr>
<td valign="top">
<img src="docs/images/names.png" alt="Pyridoxal phosphate drawn from its abbreviation, with its name, formula and identifiers">
<h3>Name to structure</h3>
Structures from a name, abbreviation, CAS number or SMILES, with formula, mass and identifiers.
</td>
<td valign="top">
<img src="docs/images/style.png" alt="A molecule with shaded rings and highlighted amide and ester groups">
<h3>Figure styling</h3>
Ring shading, group highlighting and presets for ACS, RSC and Wiley.
</td>
</tr>
<tr>
<td valign="top">
<img src="docs/images/3d.png" alt="S-adenosyl methionine as a ball-and-stick model on the page">
<h3>2D to 3D conversion</h3>
3D models generated on the page, with adjustable orientation and style.
</td>
<td valign="top">
<img src="docs/images/script.png" alt="The window that draws a mechanism from text">
<h3>Mechanisms from text</h3>
Editable schemes generated from a mechanism script, which ChatGPT or Claude can write.
</td>
</tr>
</table>

## Installation

| System | Download | Instructions |
|---|---|---|
| **Windows** 10 or 11 | [mechdraw-windows-setup.exe](https://github.com/ppaivaa/mechdraw/releases/latest/download/mechdraw-windows-setup.exe) | Run the installer. Administrator rights are not required. |
| **Linux**: LMDE 6 or 7, Debian 12+, Ubuntu 24.04+ | [mechdraw-linux.deb](https://github.com/ppaivaa/mechdraw/releases/latest/download/mechdraw-linux.deb) | From the download folder, run `sudo apt install ./mechdraw-linux.deb` |
| **Linux** without administrator rights | [mechdraw-linux.AppImage](https://github.com/ppaivaa/mechdraw/releases/latest/download/mechdraw-linux.AppImage) | Run `chmod +x mechdraw-linux.AppImage`, then open the file |
| **Mac** with macOS 12+ | [mechdraw-mac.dmg](https://github.com/ppaivaa/mechdraw/releases/latest/download/mechdraw-mac.dmg) | Open the file and drag mechdraw to Applications |

### Notes

The installers are not yet digitally signed, so the system may show a security warning the first time mechdraw is opened.

- **Windows:** select **More info**, then **Run anyway**.
- **Mac:** open mechdraw once, then go to **System Settings ▸ Privacy & Security** and select **Open Anyway**.
- **Linux:** if the window remains empty, start mechdraw from a terminal with `WEBKIT_DISABLE_DMABUF_RENDERER=1 mechdraw`.

## Documentation

[User guide and shortcuts](docs/guide.md) · [Mechanism script format](docs/mechanism-script.md) · [Building from source](docs/development.md)

## Licence

[MIT](LICENSE). mechdraw uses RDKit, OpenChemLib, 3Dmol.js and [other open-source libraries](docs/third-party-licenses.txt).
