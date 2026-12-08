import { describe, expect, it } from "vitest";
import { ajusterModele, analyserZones, quantileGamma, quantileNormal, resoudre, type AvisZone } from "./risque";

/** Générateur pseudo-aléatoire reproductible (mulberry32). */
function hasard(graine: number) {
  let a = graine;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("outils numériques", () => {
  it("résout un système linéaire", () => {
    const x = resoudre([[4, 1], [1, 3]], [1, 2]);
    expect(x[0]).toBeCloseTo(1 / 11, 8);
    expect(x[1]).toBeCloseTo(7 / 11, 8);
  });
  it("quantiles normaux et gamma", () => {
    expect(quantileNormal(0.5)).toBeCloseTo(0, 8);
    expect(quantileNormal(0.95)).toBeCloseTo(1.6449, 3);
    expect(quantileNormal(0.01)).toBeCloseTo(-2.3263, 3);
    // Gamma(forme 100, taux 100) : centrée sur 1, écart-type 0,1.
    expect(quantileGamma(0.95, 100, 100)).toBeCloseTo(1.17, 1);
    expect(quantileGamma(0.05, 100, 100)).toBeCloseTo(0.84, 1);
  });
});

describe("taux normalisé par zone", () => {
  it("retire l'effet d'un dermatologue sévère", () => {
    // Deux zones de même risque réel ; la zone B n'a que le requis sévère (2× plus d'exérèses).
    // Le requis sévère travaille aussi en zone A : son effet est identifiable.
    const r = hasard(1);
    const avis: AvisZone[] = [];
    for (let i = 0; i < 1500; i++) avis.push({ zone: "A", requis: i % 2 ? "Doux" : "Sévère", mois: 1 + (i % 12), positif: r() < (i % 2 ? 0.1 : 0.2) });
    for (let i = 0; i < 800; i++) avis.push({ zone: "B", requis: "Sévère", mois: 1 + (i % 12), positif: r() < 0.2 });
    const brut = (z: string) => avis.filter((a) => a.zone === z && a.positif).length / avis.filter((a) => a.zone === z).length;
    expect(brut("B") / brut("A")).toBeGreaterThan(1.2); // biais visible sur le taux brut
    const { zones, modele } = analyserZones(avis);
    const B = zones.find((z) => z.zone === "B")!;
    expect(B.lisse).toBeGreaterThan(0.85);
    expect(B.lisse).toBeLessThan(1.15); // normalisé : plus d'écart
    expect(modele.requis.get("Sévère")!).toBeGreaterThan(modele.requis.get("Doux")!);
    expect(B.requisDistincts).toBe(1);
    expect(B.partRequisPrincipal).toBe(1);
  });

  it("fait ressortir une zone réellement à risque, et lisse une petite zone", () => {
    const r = hasard(2);
    const avis: AvisZone[] = [];
    const requis = ["R1", "R2", "R3"];
    for (const [zone, n, p] of [["A", 1000, 0.1], ["B", 1000, 0.1], ["C", 1000, 0.2], ["D", 12, 0.5]] as const)
      for (let i = 0; i < n; i++) avis.push({ zone, requis: requis[i % 3], mois: 1 + (i % 12), positif: r() < p });
    const { zones, chevauchement } = analyserZones(avis);
    const C = zones.find((z) => z.zone === "C")!;
    const D = zones.find((z) => z.zone === "D")!;
    expect(C.signal).toBe("haut");
    expect(C.lisse).toBeGreaterThan(1.3);
    // La petite zone est ramenée vers la moyenne : son ratio lissé est bien plus bas que le brut.
    expect(D.lisse).toBeLessThan(D.ratio);
    expect(chevauchement).toBe(1);
  });

  it("le modèle reste stable sans avis positif ni saison", () => {
    const m = ajusterModele([{ zone: "A", requis: "R", mois: null, positif: false }, { zone: "A", requis: "R", mois: null, positif: false }]);
    expect(m.attendus.every((p) => p >= 0 && p < 0.1)).toBe(true);
  });

  it("retire l'effet du secteur : une zone de BTP n'est pas « à risque » à cause de son seul public", () => {
    const r = hasard(3);
    const avis: AvisZone[] = [];
    // Même risque de base partout ; le BTP double la probabilité. La zone B n'a que du BTP.
    for (let i = 0; i < 1500; i++) {
      const btp = i % 2 === 0;
      avis.push({ zone: "A", requis: "R" + (i % 3), mois: 1 + (i % 12), secteur: btp ? "btp" : "services", positif: r() < (btp ? 0.2 : 0.1) });
    }
    for (let i = 0; i < 800; i++) avis.push({ zone: "B", requis: "R" + (i % 3), mois: 1 + (i % 12), secteur: "btp", positif: r() < 0.2 });
    const sans = analyserZones(avis.map(({ secteur: _s, ...a }) => a)).zones.find((z) => z.zone === "B")!;
    const avec = analyserZones(avis);
    const B = avec.zones.find((z) => z.zone === "B")!;
    expect(sans.lisse).toBeGreaterThan(1.2); // sans le secteur : faux signal
    expect(B.lisse).toBeGreaterThan(0.85);
    expect(B.lisse).toBeLessThan(1.15);
    expect(avec.modele.secteurs.get("btp")!).toBeGreaterThan(avec.modele.secteurs.get("services")!);
  });
});

describe("facteurs individuels", () => {
  // Zone A : patients âgés (plus d'avis positifs) ; zone B : jeunes. À âge égal, même risque.
  const avis: AvisZone[] = [];
  for (let i = 0; i < 400; i++) {
    const age = i % 2 === 0;
    // Âgés : 40 % de positifs ; jeunes : 10 %, quelle que soit la zone.
    const positif = age ? i % 10 < 4 : i % 20 === 1;
    avis.push({ zone: age ? "A" : "B", requis: "R", mois: 6, facteurs: age ? ["Âge : 75 ans et plus"] : [], positif });
  }
  it("estime l'effet du facteur et ne fait plus ressortir la zone âgée", () => {
    const avec = analyserZones(avis);
    const sans = analyserZones(avis.map((a) => ({ ...a, facteurs: undefined })));
    const cote = Math.exp(avec.modele.facteurs.get("Âge : 75 ans et plus")!.effet);
    expect(cote).toBeGreaterThan(4);
    expect(cote).toBeLessThan(7);
    expect(avec.modele.facteurs.get("Âge : 75 ans et plus")!.ecartType).toBeGreaterThan(0);
    expect(sans.zones.find((z) => z.zone === "A")!.ratio).toBeGreaterThan(1.4);
    expect(Math.abs(avec.zones.find((z) => z.zone === "A")!.ratio - 1)).toBeLessThan(0.05);
  });
});
