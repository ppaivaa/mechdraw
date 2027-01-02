import { describe, expect, it } from "vitest";
import { chemProblems, identify, insertText, kekulise, localiseRings, smilesOf } from "../src/chem/rdkit";
import { toMolblock } from "../src/chem/molfile";
import { conformer } from "../src/chem/three";
import { Index, addAtom, addBond, emptyDoc } from "../src/model/doc";
import type { Atom, Bond, Doc } from "../src/model/types";
import { atomInfo, validate } from "../src/model/valence";

/** Atoms as "C N+ O-", bonds as "0-1 1=2 2#3 3:4 0>1" (single, double, triple, hybrid, dative), placed on a circle. */
function draw(atoms: string, bonds: string, extra: Record<number, Partial<Atom>> = {}): Doc {
  const d = emptyDoc(), els = atoms.split(" "), R = 1 + els.length / 4;
  const ids = els.map((t, i) => {
    const m = /^([A-Z][a-z]?)(\d*)([+-]?)$/.exec(t)!, q = m[3] ? (Number(m[2]) || 1) * (m[3] === "+" ? 1 : -1) : undefined;
    return addAtom(d, R * Math.cos((i * 2 * Math.PI) / els.length), R * Math.sin((i * 2 * Math.PI) / els.length), m[1], { charge: q, ...extra[i] }).id;
  });
  for (const t of bonds.split(" ").filter(Boolean)) {
    const m = /^(\d+)([-=#:>])(\d+)$/.exec(t)!;
    addBond(d, ids[+m[1]], ids[+m[3]], ({ "-": 1, "=": 2, "#": 3, ":": 1.5, ">": 1 } as Record<string, Bond["order"]>)[m[2]], m[2] === ">" ? "dative" : "plain");
  }
  return d;
}
const problems = async (d: Doc) => [...validate(new Index(d)).values(), ...(await chemProblems(d)).values()];

describe("drawings that can't exist", () => {
  const bad: [string, string, string, RegExp][] = [
    ["sulfonium without its charge", "S C C C", "0-1 0-2 0-3", /sulfonium/],
    ["phosphonium without its charge", "P C C C C", "0-1 0-2 0-3 0-4", /phosphonium/],
    ["iodonium without its charge", "I C C", "0-1 0-2", /iodonium/],
    ["sulfur with five bonds", "S C C C O", "0-1 0-2 0-3 0=4", /5 bonds/],
    ["ammonium without its charge", "N C C C C", "0-1 0-2 0-3 0-4", /ammonium/],
    ["nitro with five bonds on N", "C N O O", "0-1 1=2 1=3", /nitro/],
    ["bridging chlorine", "C Cl C", "0-1 1-2", /valence 2/],
    ["bridging hydrogen", "C H C", "0-1 1-2", /valence 2/],
    ["alkoxide with two bonds", "C O- C", "0-1 1-2", /valence 2/],
    ["C2+", "C C2+ C", "0-1 1-2", /at most one/],
    ["Na2+", "Na2+", "", /doesn't exist/],
    ["Zn3+", "Zn3+", "", /doesn't exist/],
    ["Cl2-", "Cl2-", "", /shell/],
    ["O3-", "O3-", "", /shell/],
    ["neighbouring carbocations", "C C+ C+ C", "0-1 1-2 2-3", /another \+/],
    ["carbocation on an ammonium", "C+ N+ C C C", "0-1 1-2 1-3 1-4", /another \+/],
    ["cumulated pyridine", "N C C C C C", "0=1 1=2 2-3 3=4 4-5 5-0", /two double bonds/],
    ["cumulated pyrroline", "N C C C C", "0-1 1=2 2=3 3-4 4-0", /two double bonds/],
    ["diazonium-like N in a ring", "C N+ C C C C", "0=1 1=2 2-3 3-4 4-5 5-0", /two double bonds/],
    ["cyclopropyne", "C C C", "0#1 1-2 2-0", /triple/],
    ["cyclohexyne", "C C C C C C", "0#1 1-2 2-3 3-4 4-5 5-0", /triple/],
    ["nitrilium in a ring", "C N+ C C C C", "0#1 1-2 2-3 3-4 4-5 5-0", /triple/],
    ["bridgehead norbornene", "C C C C C C C", "0=1 1-2 2-3 3-4 4-5 5-0 0-6 6-3", /Bredt/],
    ["bridgehead iminium in tropane", "N+ C C C C C C C", "0=1 1-2 2-3 3-4 4-0 3-5 5-6 6-0", /Bredt/],
    ["dative bond into a carbon", "N C C C C", "0>1 1-2 1-3 1-4", /no empty orbital/],
    ["dative bond from an ammonium", "N+ Zn2+ C C C C", "0>1 0-2 0-3 0-4 0-5", /valence 5/],
    ["hybrid cyclopentane ring", "C C C C C", "0:1 1:2 2:3 3:4 4:0", /alternating/],
    ["hybrid pyrrole without its H", "N C C C C", "0:1 1:2 2:3 3:4 4:0", /carries an H/],
    ["hybrid ring through an sp3 carbon", "C C C C C C C C", "0:1 1:2 2:3 3:4 4:5 5:0 0-6 0-7", /valence 5/],
  ];
  for (const [name, atoms, bonds, want] of bad) it(name, async () => expect((await problems(draw(atoms, bonds))).join(" | ")).toMatch(want));
  it("a trans double bond in a six-membered ring", () => {
    const d = draw("C C C C C C", "0=1 1-2 2-3 3-4 4-5 5-0");
    [[0, 0], [1, 0], [1.5, 0.87], [2.5, 1.5], [0, 2], [-0.5, -0.87]].forEach(([x, y], i) => Object.assign(d.atoms[i], { x, y }));
    expect([...validate(new Index(d)).values()].join()).toMatch(/trans/);
  });
  it("two bonds between the same atoms", () => expect([...validate(new Index(draw("C C", "0-1 1-0"))).values()].join()).toMatch(/same two atoms/));
});

// ions, radicals, ylides, arynes, carbenium ions, hypervalent P, S and I, bicycles, cages, fused and charged aromatics, drugs, cofactors
const GOOD = `
  C[N+](C)(C)C C[N+](=O)[O-] [N-]=[N+]=NC C=[N+]=[N-] [C-]#[O+]
  CC#[O+] C[CH+]C C[CH-]C C[CH]C [CH2+]c1ccccc1
  C=[OH+] CP(C)(C)=C C[P+](C)(C)[CH2-] CS(=O)C CS(=O)(=O)O
  C[S+](C)C C[S+](C)[CH2-] C[S+](C)[O-] CS(C)(=O)=C COP(=O)([O-])OP(=O)([O-])OP(=O)([O-])[O-]
  OP(O)(O)(O)O O=I(=O)c1ccccc1 CC(=O)OI(OC(C)=O)c1ccccc1 OI(O)(O)=O Cl[I-]Cl
  F[P-](F)(F)(F)(F)F F[B-](F)(F)F [BH4-] [AlH4-] C[Si-](C)(C)(C)F
  F[Si-2](F)(F)(F)(F)F FS(F)(F)(F)(F)F C1=CC2C=CC1C2 C1CC2CCC1C2 C1=CC2CCC1CC2
  C1C2CC3CC1CC(C2)C3 C1CN2CCN1CC2 c1cccc[n+]1C c1cc[nH]c1 c1c[nH]c[nH+]1
  c1ccc2c(c1)ccc1ccccc12 c1cc2ccc3cccc4ccc(c1)c2c34 C1=Cc2cccc3cccc1c23 c1ccc2[nH]ccc2c1 c1ncc2nc[nH]c2n1
  [cH+]1cccccc1 [cH-]1cccc1 O=C1C=CC(=O)C=C1 C=C1C=CC(=O)C=C1 C1#CCCCCCC1
  c1ccc2c(c1)C#Cc1ccccc1C#C2 C1=CC=CC=CC=C1 C1=CC1 C1=CCC1 C=C=C
  O=C=O C=C=O C1CCCC=C=CCC1 CN=C=NC CC(=O)[O-]
  CC([O-])(O)OC CC1=NC=CN1 C1=CC2=CC=CC=CC2=C1 C1CCC2=CC(CC2)C1 O=C1C2CCC1C=C2
  C1=C2CCC(CCC1)CCC2 CN1C=NC2=C1C(=O)N(C)C(=O)N2C Cc1cc2c(cc1C)N(CC(O)C(O)C(O)CO)C1=NC(=O)NC(=O)C1=N2 C1=CC(=C[N+](=C1)C)C(N)=O Cc1ncc(C[n+]2csc(CCO)c2C)c(N)n1
  Cc1ncc([CH-][n+]2csc(CCO)c2C)c(N)n1 CC1(C)SC2C(NC(=O)Cc3ccccc3)C(=O)N2C1C(=O)O C1=C(N2C(C1)C(NC2=O)=O)C(=O)O CC1OC(=O)C=C1 O=[N+]([O-])[N+](=O)[O-]
  C[n+]1ccc(-c2cc[n+](C)cc2)cc1 OO O=O [O][O] [O-][O-]
  [O-]O [H+] [H-] [Na+].[Cl-] [Mg+2]
  C[Mg]Br [Li]CCCC [Zn+2] [Fe+3] C1CSSC1
  N#N NN [NH3+]N C[N+]#N C1=CN=NC=C1
  c1ccsc1 c1cc[o+]cc1 C1CC2=CCCC(C1)C2 B(O)(O)c1ccccc1 CB1OC(C)(C)C(C)(C)O1
  C[Se]C CC(C)(C)[O] ClC(Cl)Cl [O-]Cl Cl[Cl+]Cl
  C1C[Br+]1 OS(=O)(=O)[O-] S=C=S C1=CC=C[CH-]1 C1=CC=CC=C[CH+]1
  C12C3C4C1C5C2C3C45 C12=CC=CC=C1C=CC=CC2 [13CH4] [N-]=C=O [S-]C#N
  [C-]#N C#N C[N+]#[C-] C1OC1 N1C=CC=CC1
  c1cnc2[nH]cnc2n1 CO[P](O)(O)(O)O`.trim().split(/\s+/);

describe("3D of delocalised and unusual molecules", () => {
  it("builds a model whatever the ring style, and for metals and adducts", async () => {
    for (const smiles of ["c1ccccc1", "c1ccc2[nH]ccc2c1", "[cH-]1cccc1", "c1c[nH]c[nH+]1", "CC(=O)[O-]"]) {
      const d = emptyDoc(); await insertText(d, smiles);
      const idx = new Index(d);
      for (const a of d.atoms) if (a.el === "N" && smiles.includes("[nH")) a.hCount = 1;
      for (const b of d.bonds) if (idx.smallestRing(b, 8)) b.order = 1.5;
      expect([smiles, (await conformer(toMolblock(d))).molfile.length > 100]).toEqual([smiles, true]);
    }
    for (const [atoms, bonds] of [["N B", "0>1"], ["Zn2+ O O", "0-1 0-2"], ["P- F F F F F F", "0-1 0-2 0-3 0-4 0-5 0-6"]]) expect([atoms, (await conformer(toMolblock(draw(atoms, bonds)))).molfile.length > 100]).toEqual([atoms, true]);
  }, 30000);
});

describe("species that do exist", () => {
  it("accepts intermediates, ions and unusual rings", async () => {
    const flagged: string[] = [];
    for (const s of GOOD) { const d = emptyDoc(); await insertText(d, s); const p = await problems(d); if (p.length) flagged.push(`${s}: ${p[0]}`); }
    expect(flagged).toEqual([]);
  });
  it("accepts carbenes, metal sites and N→O drawn by hand", async () => {
    const ok: [string, string, Record<number, Partial<Atom>>?][] = [
      ["C Cl Cl", "0-1 0-2", { 0: { hCount: 0, lonePairs: 1 } }],
      // zinc held by three histidine-like imines and water, as plain lines and as dative bonds
      ["Zn2+ N C C N C C O", "0-1 1=2 1-3 0-4 4=5 4-6 0-7"],
      ["Zn2+ N C C O", "1>0 1=2 1-3 4>0"],
      // a cysteine bridging two irons, and a hydride doing the same
      ["Fe S Fe C H", "0-1 1-2 1-3 0-4 4-2"],
      ["Mg2+ O O O O O O", "0-1 0-2 0-3 0-4 0-5 0-6"],
      ["N O C C C", "0>1 0-2 0-3 0-4"],
      ["O Cl O O O", "0-1 1=2 1=3 1=4"],
      // delocalised carboxylate, amide and allyl cation
      ["C C O O-", "0-1 1:2 1:3"], ["C C O N", "0-1 1:2 1:3"], ["C C C+", "0:1 1:2"],
    ];
    for (const [a, b, x] of ok) expect([a, await problems(draw(a, b, x))]).toEqual([a, []]);
  });
  it("gives a cysteine on iron no extra H, and N→O the SMILES of an N-oxide", async () => {
    const d = draw("Fe S Fe C", "0-1 1-2 1-3");
    expect(atomInfo(new Index(d), d.atoms[1]).h).toBe(0);
    expect(await smilesOf(draw("N O C C C", "0>1 0-2 0-3 0-4"))).toBe("C[N+](C)(C)[O-]");
    expect((await identify(draw("Zn2+ N C C", "0-1 1=2 1-3"))).formula).toMatch(/Zn/);
  });
});

describe("hybrid rings back to alternating bonds", () => {
  const AROMATIC = `c1ccccc1 c1ccncc1 c1c[nH]cc1 c1ccoc1 c1ccsc1 c1c[nH]cn1 c1c[nH]c[nH+]1 c1cscn1 c1ncncn1 c1ccc2ccccc2c1 c1ccc2[nH]ccc2c1 c1ccc2ncccc2c1
    c1ccc2c(c1)ccc1ccccc12 c1cc2ccc3cccc4ccc(c1)c2c34 c1ncc2nc[nH]c2n1 Nc1ncnc2[nH]cnc12 [cH-]1cccc1 [cH+]1cccccc1 C[n+]1ccccc1 c1cc[o+]cc1 C[n+]1csc(C)c1C
    Cn1c(=O)c2c(ncn2C)n(C)c1=O O=c1cc[nH]cc1 O=c1cc[nH]c(=O)[nH]1 c1ccc2c(c1)[nH]c1ccccc12 Cc1nccn1C c1ccc(-c2ccccn2)nc1 c1ccc2cccc-2cc1 CC(=O)c1ccccc1O`.trim().split(/\s+/);
  const hybrid = async (s: string, keepH: boolean) => {
    const d = emptyDoc(); await insertText(d, s);
    const idx = new Index(d), want = await smilesOf(d), formula = (await identify(d)).formula, rings = new Map<string, number[]>();
    for (const b of d.bonds) { const r = idx.smallestRing(b, 8); if (r) rings.set([...r].sort().join(), r); }
    // an N–H keeps its H written, as the app does when it makes a ring hybrid
    if (keepH) for (const a of d.atoms) if (a.el === "N" && idx.smallestRing(idx.adj.get(a.id)![0], 8) && atomInfo(idx, a).h) a.hCount = atomInfo(idx, a).h;
    for (const r of rings.values()) r.forEach((x, i) => { idx.bondBetween(x, r[(i + 1) % r.length])!.order = 1.5; });
    return { d, want, formula, rings: [...rings.values()] };
  };
  it("gives the same molecule back, all rings at once", async () => {
    for (const s of AROMATIC) {
      const { d, want, rings, formula } = await hybrid(s, true);
      expect([s, kekulise(d).unmatched, await problems(d), (await identify(d)).formula]).toEqual([s, [], [], formula]);
      localiseRings(d, rings);
      expect([s, await smilesOf(d), (await problems(d)).length]).toEqual([s, want, 0]);
    }
  });
  it("gives the same molecule back one ring at a time", async () => {
    for (const s of AROMATIC) {
      const { d, want, rings } = await hybrid(s, true);
      for (const r of rings) localiseRings(d, [r]);
      expect([s, await smilesOf(d)]).toEqual([s, want]);
    }
  });
  it("keeps double bonds where no exact answer exists: pyrrole gets its N–H, a five-carbon ring a CH2", async () => {
    for (const [s, n] of [["c1c[nH]cc1", 2], ["C1=CCC=C1", 2], ["C1=CC=CCC=C1", 3]] as const) {
      const { d, want, rings } = await hybrid(s, false);
      localiseRings(d, rings);
      expect([s, d.bonds.filter((b) => b.order === 2).length, await smilesOf(d)]).toEqual([s, n, want]);
    }
  });
});
