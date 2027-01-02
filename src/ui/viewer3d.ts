// 3D viewer dialog (3Dmol.js): sticks, ball-and-stick or space-filling, hydrogens on/off, spin,
// another conformer, and export as PNG or a 3D molfile.

import { dialog, toast } from "../editor/menu";
import { conformer, type Conformer } from "../chem/three";
import { saveFile } from "../io/files";

type Style = "stick" | "ball" | "sphere";

export async function show3D(molfile2d: string, title: string): Promise<void> {
  let conf: Conformer;
  try {
    conf = await conformer(molfile2d);
  } catch (err) {
    toast("3D failed: " + (err as Error).message, 6000);
    return;
  }
  const $3Dmol = await import("3dmol");
  let style: Style = "ball", showH = true, spin = false, seed = 42;
  let viewer: any;
  const apply = () => {
    const s = style === "stick" ? { stick: { radius: 0.14, colorscheme: "Jmol" } }
      : style === "ball" ? { stick: { radius: 0.12, colorscheme: "Jmol" }, sphere: { scale: 0.25, colorscheme: "Jmol" } }
      : { sphere: { colorscheme: "Jmol" } };
    viewer.setStyle({}, s);
    if (!showH) viewer.setStyle({ elem: "H" }, {});
    viewer.render();
  };
  const load = (molfile: string) => {
    viewer.removeAllModels();
    viewer.addModel(molfile, "sdf");
    apply();
    viewer.zoomTo();
    viewer.render();
  };
  await dialog(
    `<h2>3D: ${title}</h2>
     <div class="viewer3d"></div>
     <div class="seg3d">
       <div class="seg"><button data-s="stick">Sticks</button><button data-s="ball" class="on">Ball &amp; stick</button><button data-s="sphere">Space-filling</button></div>
       <label class="check"><input type="checkbox" name="h" checked> Hydrogens</label>
       <label class="check"><input type="checkbox" name="spin"> Spin</label>
       <button data-a="conf">Another conformer</button>
     </div>
     <p class="hint">Built locally with OpenChemLib (conformer + MMFF94s+). Drag to rotate, scroll to zoom. <span class="energy"></span></p>
     <div class="actions"><button data-a="png">Save PNG…</button><button data-a="mol">Save 3D MOL…</button><button value="" class="primary">Close</button></div>`,
    (d) => {
      d.classList.add("wide");
      const host = d.querySelector<HTMLElement>(".viewer3d")!;
      const energy = d.querySelector<HTMLElement>(".energy")!;
      const setEnergy = (e: number) => (energy.textContent = Number.isNaN(e) ? "Geometry not relaxed: the force field doesn't cover this molecule." : `MMFF energy ${e.toFixed(1)} kcal/mol.`);
      requestAnimationFrame(() => {
        viewer = $3Dmol.createViewer(host, { backgroundColor: "white", antialias: true });
        load(conf.molfile);
        setEnergy(conf.energy);
      });
      d.querySelectorAll<HTMLButtonElement>("[data-s]").forEach((b) =>
        b.addEventListener("click", () => {
          style = b.dataset.s as Style;
          d.querySelectorAll("[data-s]").forEach((x) => x.classList.toggle("on", x === b));
          apply();
        }),
      );
      d.querySelector<HTMLInputElement>("[name=h]")!.addEventListener("change", (e) => { showH = (e.target as HTMLInputElement).checked; apply(); });
      d.querySelector<HTMLInputElement>("[name=spin]")!.addEventListener("change", (e) => { spin = (e.target as HTMLInputElement).checked; viewer.spin(spin ? "y" : false); });
      d.querySelector<HTMLButtonElement>("[data-a=conf]")!.addEventListener("click", async () => {
        seed += 1;
        try {
          conf = await conformer(molfile2d, seed);
          load(conf.molfile);
          setEnergy(conf.energy);
        } catch (err) {
          toast((err as Error).message);
        }
      });
      d.querySelector<HTMLButtonElement>("[data-a=png]")!.addEventListener("click", async () => {
        const uri: string = viewer.pngURI();
        const bin = atob(uri.split(",")[1]);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        await saveFile(`${title}-3d.png`, bytes, [{ name: "PNG image", extensions: ["png"] }]);
      });
      d.querySelector<HTMLButtonElement>("[data-a=mol]")!.addEventListener("click", () =>
        saveFile(`${title}-3d.mol`, conf.molfile, [{ name: "MDL molfile", extensions: ["mol"] }]),
      );
      d.addEventListener("close", () => viewer?.clear?.());
    },
  );
}
