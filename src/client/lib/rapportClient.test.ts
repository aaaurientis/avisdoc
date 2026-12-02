import { describe, expect, it } from "vitest";
import { contenuRapportClient } from "./rapportClient";
import type { BilanPeriode } from "./journees";

const bilan = (resultats: BilanPeriode["resultats"], avis = 40): BilanPeriode => ({
  du: "2026-01-01",
  au: "2026-06-30",
  journees: [{ date: "2026-02-03", lieu: "Siège", avis }],
  avis,
  resultats,
  delais: null,
});

describe("rapport client d'une période", () => {
  it("met en avant les besoins de consultation avec la moyenne AvisDoc", () => {
    const c = contenuRapportClient("ACME", bilan({ renseignes: 40, nonIndispensable: 30, consultation: 8, exerese: 2 }), {
      renseignes: 900, pConsultation: 20, pExerese: 5, pOrientation: 25,
    })!;
    expect(c.besoins?.total).toEqual({ n: 10, p: 25, reference: 25 });
    expect(c.recos.map((r) => r.p)).toEqual([75, 20, 5]);
    expect(c.sousTitre).toBe("du 1 janvier 2026 au 30 juin 2026");
    expect(c.nomFichier).toContain("du 2026-01-01");
  });
  it("refuse sous le seuil AIPD", () => {
    expect(contenuRapportClient("ACME", bilan(null, 8), null)).toBeNull();
  });
});
