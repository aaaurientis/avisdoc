import { describe, expect, it } from "vitest";
import { estimerTrajet, haversine, parTrajet, plusProches } from "./DermatosProches";

describe("dermatologues à proximité", () => {
  it("calcule la distance à vol d'oiseau", () => {
    // Paris – Lyon ≈ 392 km
    expect(Math.round(haversine({ lat: 48.8566, lng: 2.3522 }, { lat: 45.764, lng: 4.8357 }))).toBeGreaterThan(385);
    expect(Math.round(haversine({ lat: 48.8566, lng: 2.3522 }, { lat: 45.764, lng: 4.8357 }))).toBeLessThan(400);
  });
  it("garde les plus proches, un lieu par praticien", () => {
    const o = { lat: 47, lng: 3 };
    const lieux = [
      { praticienId: "a", lat: 47.5, lng: 3 },
      { praticienId: "a", lat: 47.01, lng: 3 }, // second cabinet de a, plus proche
      { praticienId: "b", lat: 47.1, lng: 3 },
      { praticienId: "c", lat: 48, lng: 3 },
    ];
    const r = plusProches(o, lieux, 2);
    expect(r.map((x) => x.id)).toEqual(["a", "b"]);
    expect(r[0].lat).toBe(47.01);
  });
  it("estime le trajet sans Google", () => {
    expect(estimerTrajet(60)).toEqual({ trajetKm: 78, trajetMin: 78 });
  });

  it("le plus proche est le plus rapide par la route, pas à vol d'oiseau (Bourg-Saint-Maurice)", () => {
    const d = (id: string, km: number, trajetMin: number, trajetKm: number) => ({ id, nom: id, reseau: null, departement: "73", adresse: "", lat: 0, lng: 0, km, trajetMin, trajetKm, estime: false });
    const liste = [d("Beaufort", 30, 83, 82), d("Saint-Gervais", 35, 126, 113), d("Ugine", 40, 60, 69)];
    expect(parTrajet(liste).map((x) => x.id)).toEqual(["Ugine", "Beaufort", "Saint-Gervais"]);
  });
});
