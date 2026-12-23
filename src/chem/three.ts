// 3D structures from the 2D drawing: OpenChemLib builds a conformer (with hydrogens) and
// relaxes it with the MMFF94s+ force field. Everything runs locally.

type OCLModule = typeof import("openchemlib");

let ocl: Promise<OCLModule> | null = null;

async function load(): Promise<OCLModule> {
  ocl ??= (async () => {
    const OCL = await import("openchemlib");
    if (typeof window !== "undefined" && !(globalThis as any).process?.versions?.node) {
      await OCL.Resources.registerFromUrl(`${import.meta.env.BASE_URL}openchemlib-resources.json`);
    } else {
      OCL.Resources.registerFromNodejs();
    }
    return OCL;
  })();
  ocl.catch(() => (ocl = null));
  return ocl;
}

export interface Conformer {
  /** V2000 molfile with 3D coordinates and explicit hydrogens. */
  molfile: string;
  energy: number;
}

/** One relaxed 3D conformer for a (2D) molfile. Different seeds give different conformers. */
export async function conformer(molfile2d: string, seed = 42): Promise<Conformer> {
  const OCL = await load();
  const mol = OCL.Molecule.fromMolfile(molfile2d);
  if (!mol.getAllAtoms()) throw new Error("Nothing to build in 3D.");
  mol.addImplicitHydrogens();
  const gen = new OCL.ConformerGenerator(seed);
  const c = gen.getOneConformerAsMolecule(mol);
  if (!c) throw new Error("No 3D structure could be built for this molecule.");
  const ff = new OCL.ForceFieldMMFF94(c, "MMFF94s+");
  ff.minimise({ maxIts: 4000 });
  return { molfile: c.toMolfile(), energy: ff.getTotalEnergy() };
}
