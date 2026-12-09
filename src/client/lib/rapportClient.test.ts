import { describe, expect, it } from "vitest";
import { contenuRapportClient } from "./rapportClient";
import type { BilanPeriode } from "./journees";

const bilan = (resultats: BilanPeriode["resultats"], avis = 40): BilanPeriode => ({
  du: "2026-01-01",
  au: "2026-06-30",
  journees: [
    {
      date: "2026-02-03", lieu: "Siège", avis, patients: 36, suivi: { orientes: 9, renseignes: 36 },
    },
  ],
  requerantsMobilises: 2,
  requerants: [
    { libelle: "Requérant 1", patients: 30, suivi: { orientes: 8, renseignes: 30 }, journees: [{ date: "2026-02-03", lieu: "Siège", patients: 30, suivi: { orientes: 8, renseignes: 30 } }] },
    { libelle: "Requérant 2", patients: 6, suivi: null, journees: [{ date: "2026-02-03", lieu: "Siège", patients: 6, suivi: null }] },
  ],
  avis,
  patients: 36,
  resultats,
  delais: null,
  bilanPatients: { patients: 36, renseignes: 36, orientes: 9, exerese: 2, sexe: { femmes: 20, hommes: 16, inconnu: 0 }, ages: [4, 6, 8, 10, 8, 0] },
});

describe("rapport client d'une période", () => {
  it("compte les besoins en patients, sans moyenne AvisDoc", () => {
    const c = contenuRapportClient("ACME", bilan({ renseignes: 40, nonIndispensable: 30, consultation: 8, exerese: 2 }))!;
    expect(c.besoins).toEqual({ base: 36, orientes: { n: 9, p: 25 }, exerese: { n: 2, p: 6 } });
    expect(c.profil?.sexe).toEqual([{ label: "Femmes", p: 56 }, { label: "Hommes", p: 44 }]);
    expect(c.profil?.ages.map((a) => a.label)).not.toContain("Âge inconnu");
    expect(c.journees?.map((j) => [j.date, j.patients, j.suivi, j.suiviP])).toEqual([
      ["Requérant 1", "30", "8", "27 %"],
      ["3 févr. 2026", "30", "8", "27 %"],
      ["Requérant 2", "6", "—", "—"],
      ["3 févr. 2026", "6", "—", "—"],
    ]);
    expect(c.chiffres[3]).toEqual(["2", "requérants mobilisés"]);
    expect(c.note).not.toContain("Moyenne");
    expect(c.sousTitre).toBe("du 1 janvier 2026 au 30 juin 2026");
  });
  it("refuse sous le seuil AIPD", () => {
    expect(contenuRapportClient("ACME", bilan(null, 8))).toBeNull();
  });
});
