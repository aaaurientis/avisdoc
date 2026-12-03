import { describe, expect, it } from "vitest";
import { REGISTRES_MELANOME, seuilSpearman, spearman, tauxBrut, tauxStandardise, valider } from "./registres";

describe("registres", () => {
  it("Spearman : ordre identique, inverse, ex aequo", () => {
    expect(spearman([1, 2, 3, 4], [10, 20, 30, 40])).toBeCloseTo(1);
    expect(spearman([1, 2, 3, 4], [4, 3, 2, 1])).toBeCloseTo(-1);
    expect(spearman([1, 1, 2], [5, 5, 9])).toBeCloseTo(1);
    expect(spearman([1, 2], [1, 2])).toBeNull();
  });

  it("seuil de significativité plausible", () => {
    expect(seuilSpearman(17)).toBeGreaterThan(0.45);
    expect(seuilSpearman(17)).toBeLessThan(0.52);
  });

  it("taux des registres cohérents avec la source", () => {
    const isere = REGISTRES_MELANOME.find((g) => g.dep === "38")!;
    expect(tauxBrut(isere)).toBeCloseTo(28.5, 0);
    expect(tauxStandardise(isere)).toBeCloseTo(17.25, 2);
  });

  it("valider : un modèle qui suit le registre a une corrélation de 1", () => {
    const risque = new Map(REGISTRES_MELANOME.map((g) => [g.dep, tauxStandardise(g) * 0.1]));
    const v = valider(risque, new Map([["38", { lisse: 1.2, avis: 30 }]]));
    expect(v.modele.n).toBe(REGISTRES_MELANOME.length);
    expect(v.modele.standardise).toBeCloseTo(1);
    expect(v.avis.n).toBe(1);
    expect(v.avis.standardise).toBeNull();
    const moyenne = v.lignes.reduce((s, l) => s + (l.modele ?? 0), 0) / v.lignes.length;
    expect(moyenne).toBeCloseTo(1);
  });
});

describe("accords", () => {
  it("compte les départements du même côté de la moyenne", async () => {
    const { accords } = await import("./registres");
    const l = (standardise: number, modele: number | null) => ({ standardise, modele }) as never;
    const a = accords([l(1.3, 1.1), l(0.8, 1.05), l(0.9, 0.95), l(1.1, null)], (x: { modele: number | null }) => x.modele);
    expect(a).toEqual({ accords: 2, n: 3, min: 0.95, max: 1.1 });
  });
});
