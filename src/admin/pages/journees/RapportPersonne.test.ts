import { describe, expect, it } from "vitest";
import { contenuCompteRendu } from "./RapportPersonne";
import { regrouper } from "../../lib/comptesRendus";
import type { Expertise } from "../../lib/expertises";
import type { JourneeDepistage } from "../../lib/journees";

const j = { id: 1, client: "ACME", date: "2026-03-12", lieu: "Rennes", numero: 1, devis: "D1", commandees: null, requerant: "Alice MARTIN", requis: "Dr X" } as JourneeDepistage;
const avis: Expertise[] = Array.from({ length: 14 }, (_, i) => ({
  id: `a${i}`, envoi: "2026-03-12 10:00", affectation: "", reponse: "", delaiH: 20 + i, requerant: "alice@ex.fr", profession: "Infirmier(e)", requis: "Dr X",
  recommandation: i < 4 ? "Consultation conseillée" : "Consultation non indispensable", delaiRecoJours: null, urgent: false, statut: "",
  date: i < 12 ? j.date : "", lieu: i < 12 ? j.lieu : "", numero: i < 12 ? 1 : null, patientId: `P${i}`, sexe: "F", anneeNaissance: 1970,
}));
const journeeDe = new Map(avis.filter((e) => e.date).map((e) => [e.id, j]));

describe("contenu du compte rendu", () => {
  it("requérant : chiffres, tableau par client puis hors journée, nom de fichier", () => {
    const c = contenuCompteRendu({ type: "requerant", nom: "Alice MARTIN", client: null, du: "2026-03-01", au: "2026-03-31", avis, regroupement: regrouper(avis, journeeDe), dateExport: "" });
    expect(c.kicker).toContain("REQUÉRANT");
    expect(c.chiffres.map(([v]) => v)).toEqual(["14", "14", "1", "1", "100 %"]);
    expect(c.besoins?.orientes).toEqual({ n: 4, p: 29 });
    expect(c.journees?.map((l) => [l.date, l.niveau])).toEqual([["ACME", 0], ["12 mars 2026", 1], ["Hors journée", 0], ["Mars 2026", 1]]);
    // Moins de 11 avis sur une ligne : le suivi est masqué.
    expect(c.journees?.[3].suivi).toBe("—");
    expect(c.nomFichier).toBe("AvisDoc - Compte rendu requérant - Alice MARTIN - 2026-03-01 au 2026-03-31");
  });
  it("expert : délai médian de réponse", () => {
    const c = contenuCompteRendu({ type: "requis", nom: "Dr X", client: null, du: null, au: null, avis, regroupement: regrouper(avis, journeeDe), dateExport: "" });
    expect(c.kicker).toContain("EXPERT");
    expect(c.chiffres[3]).toEqual(["27 h", "délai médian de réponse"]);
  });
});
