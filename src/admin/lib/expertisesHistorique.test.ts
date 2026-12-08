import { describe, expect, it } from "vitest";
import { enJournee, marquerHistorique, parMois, recomposerHistorique, type Expertise } from "./expertises";
import type { LigneHistorique } from "./journees";

const exp = (id: string, p: Partial<Expertise> = {}): Expertise => ({
  id, envoi: "2026-04-10 10:00", affectation: "", reponse: "", delaiH: null, requerant: "", profession: "", requis: "",
  recommandation: "", delaiRecoJours: null, urgent: false, statut: "", date: "", lieu: "", numero: null, ...p,
});

describe("recomposition des journées historiques", () => {
  it("compte en journée les expertises rattachées à une journée historique", () => {
    const liste = [exp("a"), exp("b"), exp("c", { date: "2026-04-10", numero: 3 })];
    const marquees = marquerHistorique(liste, ["a"]);
    expect(marquees.map(enJournee)).toEqual([true, false, true]);
    expect(parMois(marquees).find((m) => m.mois === "2026-04")?.enJournee).toBe(2);
  });
  it("ne recrée pas le tableau sans journée historique", () => {
    const liste = [exp("a")];
    expect(marquerHistorique(liste, [])).toBe(liste);
  });
});

describe("recomposition sur une nouvelle extraction", () => {
  const ligne = (p: Partial<LigneHistorique>): LigneHistorique => ({
    date: "2025-11-07", client: "GROUPAMA", lieu: "MOULINS", code_postal: "58290", requerant_nom: "GAMET", requerant_prenom: "Euphrasie", requis: null, ...p,
  });
  const liste = [
    exp("a", { envoi: "2025-11-07 10:00", requerant: "egamet@exemple.fr", patientId: "P1" }),
    exp("b", { envoi: "2025-11-07 11:00", requerant: "euphrasie.gamet@exemple.fr", patientId: "P1" }),
    exp("c", { envoi: "2025-11-07 11:30", requerant: "nicole.dussolier@exemple.fr" }),
    exp("d", { envoi: "2025-11-08 09:00", requerant: "egamet@exemple.fr" }),
    exp("e", { envoi: "2025-11-07 12:00", requerant: "egamet@exemple.fr", date: "2025-11-07", numero: 1 }),
  ];

  it("garde les identifiants retrouvés", () => {
    const l = ligne({ expertises_ids: ["d"] });
    const r = recomposerHistorique([l], liste);
    expect(r.lignes[0]).toBe(l);
    expect(r).toMatchObject({ retrouves: 1, rattaches: 0, sansExpertise: 0 });
  });

  it("rattache par requérant et jour d'envoi quand les identifiants ont changé", () => {
    const r = recomposerHistorique(
      [ligne({ expertises_ids: ["ancien-1"] }), ligne({ requerant_nom: "DUSSOLIER", requerant_prenom: "Nicole" }), ligne({ requerant_nom: "MARTIN" })],
      liste,
    );
    // Ni le lendemain (d), ni une expertise déjà dans une journée de l'export (e).
    expect(r.lignes.map((l) => l.expertises_ids ?? [])).toEqual([["a", "b"], ["c"], []]);
    expect(r).toMatchObject({ retrouves: 0, rattaches: 3, sansExpertise: 1 });
  });

  it("un dossier n'est rattaché qu'une fois", () => {
    const r = recomposerHistorique([ligne({ expertises_ids: ["a"] }), ligne({ requerant_prenom: "Autre" })], liste);
    expect(r.lignes.map((l) => l.expertises_ids)).toEqual([["a"], ["b"]]);
  });
});
