import { describe, expect, it } from "vitest";
import { choisirCommune, citation, departementDans, taille } from "./collectivite";

describe("collectivité citée par un post de veille", () => {
  it("département écrit", () => {
    expect(departementDans("Côtes-d'Armor")).toBe("22");
    expect(departementDans("22")).toBe("22");
    expect(departementDans("Lamballe (22)")).toBe("22");
    expect(departementDans("Villeneuve-sur-Lot")).toBeNull();
    expect(departementDans("Conseil départemental du Finistère", true)).toBe("29");
    expect(departementDans("Haute-Garonne", true)).toBe("31");
  });
  it("commune : sans « Mairie de », département de la ville", () => {
    expect(citation("Mairie de Lamballe", "Côtes-d'Armor")).toEqual({ type: "commune", nom: "Lamballe", departement: "22" });
    expect(citation("Ville de Saint-Brieuc", "Saint-Brieuc")).toEqual({ type: "commune", nom: "Saint-Brieuc", departement: null });
    expect(citation("Commune d'Aurillac", null)).toEqual({ type: "commune", nom: "Aurillac", departement: null });
    expect(citation("", "Villeneuve-sur-Lot")).toEqual({ type: "commune", nom: "Villeneuve-sur-Lot", departement: null });
  });
  it("intercommunalité, département, région", () => {
    expect(citation("Communauté de communes du Pays de Landivisiau", "Finistère")?.type).toBe("intercommunalite");
    expect(citation("Lamballe Terre et Mer agglomération", null)?.type).toBe("intercommunalite");
    expect(citation("Conseil départemental des Côtes-d'Armor", null)).toEqual({ type: "departement", nom: "Côtes-d'Armor", departement: "22" });
    expect(citation("Département de la Creuse", null)?.departement).toBe("23");
    expect(citation("Région Bretagne", null)).toEqual({ type: "region", nom: "Bretagne", departement: null });
    expect(citation(null, "Finistère")).toEqual({ type: "departement", nom: "Finistère", departement: "29" });
    expect(citation(null, null)).toBeNull();
  });
  it("homonymes : celle du département cité, sinon la plus peuplée", () => {
    const liste = [
      { nom: "Saint-Just", code: "18", codeDepartement: "18", population: 600 },
      { nom: "Saint-Just", code: "35", codeDepartement: "35", population: 1100 },
      { nom: "Saint-Just-en-Chaussée", code: "60", codeDepartement: "60", population: 5800 },
    ];
    expect(choisirCommune("Saint-Just", liste, "18")?.c.codeDepartement).toBe("18");
    expect(choisirCommune("saint just", liste, null)).toEqual({ c: liste[1], homonymes: 1 });
    expect(choisirCommune("Paris", liste, null)).toBeNull();
  });
  it("taille en mots", () => {
    expect(taille("commune", 1500)).toBe("village");
    expect(taille("commune", 44364)).toBe("ville moyenne");
    expect(taille("departement", 600000)).toBeNull();
  });
});

describe("ville au format « Commune (dép) »", () => {
  it("commune et département entre parenthèses", () => {
    expect(citation("", "Lamballe-Armor (22)")).toEqual({ type: "commune", nom: "Lamballe-Armor", departement: "22" });
    expect(citation("Mairie de Saint-Just", "Saint-Just (18)")).toEqual({ type: "commune", nom: "Saint-Just", departement: "18" });
  });
});
