import { describe, expect, it } from "vitest";
import { clientHistorique, exigences, normaliserNom, rapprocher, reglesDe, typologieDuClient, type Affectation, type Typologie } from "./typologies";

const typo = (id: string, p: Partial<Typologie>): Typologie => ({
  id,
  nom: id,
  description: "",
  exige_requerant: true,
  exige_expert: true,
  par_defaut: false,
  position: 0,
  ...p,
});
const TYPOLOGIES = [typo("direct", { par_defaut: true }), typo("partenaire", { exige_requerant: false })];
const AFFECTATIONS: Affectation[] = [
  { qonto_client_id: "q1", nom_qonto: "Viabeez SAS", typologie_id: "partenaire", alias: [] },
  { qonto_client_id: "q2", nom_qonto: "Fédération départementale des caisses locales", typologie_id: "direct", alias: ["FED DEPART CAISSES LOCALES ASSUR DU CHER"] },
  { qonto_client_id: "q3", nom_qonto: "Groupama Rhône-Alpes-Auvergne", typologie_id: "direct", alias: [] },
  { qonto_client_id: "q4", nom_qonto: "Groupama Paris", typologie_id: "partenaire", alias: [] },
];

describe("typologies", () => {
  it("normalise : accents, casse, ponctuation, forme juridique", () => {
    expect(normaliserNom("Viabeez SAS")).toBe("viabeez");
    expect(normaliserNom("Groupama Rhône-Alpes-Auvergne")).toBe("groupama rhone alpes auvergne");
  });

  it("rapproche par nom, alias, puis approche unique", () => {
    expect(rapprocher("VIABEEZ", AFFECTATIONS)).toMatchObject({ par: "nom", affectation: { qonto_client_id: "q1" } });
    expect(rapprocher("FED DEPART CAISSES LOCALES ASSUR DU CHER", AFFECTATIONS)).toMatchObject({ par: "alias" });
    expect(rapprocher("Groupama Rhône-Alpes-Auvergne Loire", AFFECTATIONS)).toMatchObject({ par: "approche", affectation: { qonto_client_id: "q3" } });
    // « Groupama » seul correspond à deux clients : on ne devine pas.
    expect(rapprocher("Groupama", AFFECTATIONS)).toBeNull();
    expect(rapprocher("ENGIE", AFFECTATIONS)).toBeNull();
  });

  it("typologie du client, sinon celle par défaut", () => {
    expect(typologieDuClient("VIABEEZ", AFFECTATIONS, TYPOLOGIES)?.id).toBe("partenaire");
    expect(typologieDuClient("ENGIE", AFFECTATIONS, TYPOLOGIES)?.id).toBe("direct");
    expect(typologieDuClient("ENGIE", AFFECTATIONS, [])).toBeNull();
  });

  it("règles et exigences en clair", () => {
    expect(exigences(reglesDe(TYPOLOGIES[1]))).toEqual(["requis"]);
    expect(exigences(reglesDe(null))).toEqual(["requérant", "requis"]);
  });

  it("journées historiques : le payeur d'une journée Groupama vient de la précision", () => {
    expect(clientHistorique("Groupama", "Nièvre")).toBe("Groupama Rhône-Alpes-Auvergne");
    expect(clientHistorique("GROUPAMA", "Cher")).toBe("FED DEPART CAISSES LOCALES ASSUR DU CHER");
    expect(clientHistorique("Groupama", "Nexson")).toBe("NEXSON GROUP - INDUSTRY");
    expect(clientHistorique("Groupama", "")).toBe("FED DEPART CAISSES LOCALES ASSUR DU CHER");
    expect(clientHistorique("GROUPAMA", null)).toBe("FED DEPART CAISSES LOCALES ASSUR DU CHER");
    expect(clientHistorique("Groupama", "Cher / Nièvre")).toBe("FED DEPART CAISSES LOCALES ASSUR DU CHER");
    expect(clientHistorique("ZENITH", "Cher")).toBe("ZENITH");
    expect(clientHistorique("IPSEN", null)).toBe("IPSEN Paris");
    expect(clientHistorique("Extreme", "")).toBe("EXTREME AGENCY");
    expect(clientHistorique("VINCI", "")).toBe("EUROVIA BRETAGNE");
    // Le nom produit se rapproche exactement du client Qonto.
    const q: Affectation[] = [{ qonto_client_id: "n", nom_qonto: "NEXSON GROUP - INDUSTRY", typologie_id: "direct", alias: [] }];
    expect(rapprocher(clientHistorique("Groupama", "Nexson"), q)).toMatchObject({ par: "nom" });
  });
});
