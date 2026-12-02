import { describe, expect, it } from "vitest";
import { estClientDirect, nomDeCollectivite, secteurDuClient, secteurDuRegistre, sirenDe } from "./secteurs";

describe("secteurs", () => {
  it("secteur d'après le NAF et la catégorie juridique", () => {
    expect(secteurDuRegistre({ naf: "42.11Z", natureJuridique: "5710" })).toBe("btp");
    expect(secteurDuRegistre({ naf: "01.11Z", natureJuridique: "5499" })).toBe("agriculture");
    expect(secteurDuRegistre({ naf: "81.30Z", natureJuridique: "5499" })).toBe("espaces-verts");
    expect(secteurDuRegistre({ naf: "49.41A", natureJuridique: "5710" })).toBe("transport");
    expect(secteurDuRegistre({ naf: "38.11Z", natureJuridique: "5710" })).toBe("eau-dechets-extraction");
    expect(secteurDuRegistre({ naf: "21.20Z", natureJuridique: "5710" })).toBe("industrie"); // pharmacie (IPSEN)
    expect(secteurDuRegistre({ naf: "35.14Z", natureJuridique: "5599" })).toBe("industrie"); // énergie (ENGIE)
    expect(secteurDuRegistre({ naf: "70.10Z", natureJuridique: "5710" })).toBe("services");
    expect(secteurDuRegistre({ naf: "84.11Z", natureJuridique: "7210" })).toBe("collectivite");
    expect(secteurDuRegistre({ naf: "88.99B", natureJuridique: "7361" })).toBe("collectivite"); // CCAS
    expect(secteurDuRegistre({ naf: null, natureJuridique: null })).toBe("inconnu");
  });

  it("client direct : le registre ; sinon collectivité ou entreprise inconnue", () => {
    const btp = { siren: "1", naf: "42.11Z", natureJuridique: "5710" };
    expect(secteurDuClient("EUROVIA BRETAGNE", true, btp)).toBe("btp");
    expect(secteurDuClient("VIABEEZ", false, btp)).toBe("inconnu"); // partenaire : le registre ne dit rien du public
    expect(secteurDuClient("Mairie de Saint-Thibault-des-Vignes", false, null)).toBe("collectivite");
    expect(secteurDuClient("LAJUS ENTREPRISE", true, null)).toBe("inconnu"); // absent de Qonto
  });

  it("outils", () => {
    expect(sirenDe("54210765100023")).toBe("542107651");
    expect(sirenDe("FR41335480265")).toBe("335480265");
    expect(sirenDe("123")).toBeNull();
    expect(nomDeCollectivite("Communauté de communes du Pays de Vitré")).toBe(true);
    expect(nomDeCollectivite("VINCI")).toBe(false);
    expect(estClientDirect({ nom: "Client direct" })).toBe(true);
    expect(estClientDirect({ nom: "Partenaire avec CPS" })).toBe(false);
  });
});
