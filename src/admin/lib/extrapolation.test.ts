import { describe, expect, it } from "vitest";
import { distancesDermato, eloignement, extrapoler, indexerCommunes, type Commune } from "./extrapolation";

/** Une grille de communes carrées (0,1°) ; un département par colonne de 4 communes. */
function grille(n: number, agri: (i: number, j: number) => number): Commune[] {
  const out: Commune[] = [];
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      const x = 2 + i * 0.1;
      const y = 45 + j * 0.1;
      const pop15 = 1000;
      out.push({
        code: `${i}-${j}`,
        nom: `C${i}-${j}`,
        dep: `D${Math.floor(i / 2)}`,
        lat: y + 0.05,
        lng: x + 0.05,
        population: 1200,
        surfaceHa: 2000 + ((i * 7 + j * 3) % 5) * 300,
        pop15,
        pcs: { agriculteurs: agri(i, j) * pop15, artisans: 60, cadres: 100 + ((i + j) % 3) * 20, intermediaires: 150, employes: 160, ouvriers: 150 + ((i * j) % 4) * 10, retraites: 250, autres: 80 },
        revenu: 21000 + ((i * 3 + j) % 6) * 500,
        anneaux: [[[x, y], [x + 0.1, y], [x + 0.1, y + 0.1], [x, y + 0.1], [x, y]]],
      });
    }
  return out;
}

/** Générateur pseudo-aléatoire reproductible. */
function lcg(graine: number) {
  let s = graine;
  return () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
}
function poisson(lambda: number, u: () => number) {
  let k = 0;
  let p = Math.exp(-lambda);
  let f = p;
  const x = u();
  while (x > f && k < 500) {
    k++;
    p *= lambda / k;
    f += p;
  }
  return k;
}

describe("extrapolation", () => {
  it("rattache un lieu à la commune qui le contient", () => {
    const cs = grille(4, () => 0.02);
    const idx = indexerCommunes(cs);
    expect(idx.localiser(45.15, 2.25, "D1")).toBe("2-1");
    expect(idx.localiser(45.0001, 2.0001)).toBe("0-0");
    // Hors des contours (bord de mer) : la plus proche du département.
    expect(idx.localiser(44.99, 2.05, "D0")).toBe("0-0");
    expect(idx.localiser(40, 2, "D0")).toBeNull();
  });

  it("distance au premier dermatologue et éloignement", () => {
    const cs = grille(4, () => 0.02);
    const d = distancesDermato(cs, [{ lat: 45.05, lng: 2.05 }]);
    expect(d.get("0-0")).toBeCloseTo(0, 5);
    expect(d.get("1-0")!).toBeGreaterThan(7);
    expect(d.get("1-0")!).toBeLessThan(9);
    expect(eloignement(0)).toBe(1);
    expect(eloignement(20)).toBe(2);
    expect(eloignement(500)).toBe(4);
  });

  it("retrouve l'effet des agriculteurs et prédit les communes non observées", () => {
    // Risque vrai : ×2 par +10 points d'agriculteurs. Observées : la moitié ouest (départements D0 à D4).
    const agri = (i: number, j: number) => ((i * 5 + j * 3) % 11) / 50; // 0 à 20 %
    const cs = grille(20, agri);
    const u = lcg(7);
    const obs = new Map<string, { avis: number; observes: number; attendus: number }>();
    for (const c of cs) {
      const [i] = c.code.split("-").map(Number);
      if (i >= 10) continue;
      const attendus = 12;
      const vrai = Math.pow(2, (c.pcs.agriculteurs! / c.pop15! - 0.1) * 10);
      obs.set(c.code, { avis: 40, observes: poisson(attendus * vrai, u), attendus });
    }
    const r = extrapoler(cs, obs, new Map());
    const agriEffet = r.effets.find((e) => e.cle === "agriculteurs")!.rapport;
    expect(agriEffet).toBeGreaterThan(1.5);
    expect(r.validation.departements).toBe(5);
    expect(r.validation.devianceExpliquee!).toBeGreaterThan(0.3);
    // Est (non observé) : une commune à 20 % d'agriculteurs bien plus à risque qu'une à 0 %.
    const haut = cs.find((c) => c.code.startsWith("1") && Number(c.code.split("-")[0]) >= 10 && agri(...(c.code.split("-").map(Number) as [number, number])) >= 0.18)!;
    const bas = cs.find((c) => Number(c.code.split("-")[0]) >= 10 && agri(...(c.code.split("-").map(Number) as [number, number])) === 0)!;
    expect(r.predictions.get(haut.code)!.risque / r.predictions.get(bas.code)!.risque).toBeGreaterThan(2);
    expect(r.predictions.get(haut.code)!.observe).toBeUndefined();
    expect(r.predictions.get("0-0")!.observe?.avis).toBe(40);
  });

  it("sans signal, ne fabrique pas de zones à risque", () => {
    const cs = grille(12, (i, j) => ((i * 5 + j * 3) % 11) / 50);
    const u = lcg(3);
    const obs = new Map<string, { avis: number; observes: number; attendus: number }>();
    for (const c of cs) obs.set(c.code, { avis: 20, observes: poisson(6, u), attendus: 6 });
    const r = extrapoler(cs, obs, new Map());
    const risques = [...r.predictions.values()].map((p) => p.risque);
    expect(Math.max(...risques) / Math.min(...risques)).toBeLessThan(1.8);
    expect(r.validation.devianceExpliquee ?? 0).toBeLessThan(0.15);
  });
});
