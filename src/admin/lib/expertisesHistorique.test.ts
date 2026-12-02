import { describe, expect, it } from "vitest";
import { enJournee, marquerHistorique, parMois, type Expertise } from "./expertises";
import type { JourneeDepistage } from "./journees";

const exp = (id: string, p: Partial<Expertise> = {}): Expertise => ({
  id, envoi: "2026-04-10 10:00", affectation: "", reponse: "", delaiH: null, requerant: "", profession: "", requis: "",
  recommandation: "", delaiRecoJours: null, urgent: false, statut: "", date: "", lieu: "", numero: null, ...p,
});

describe("recomposition des journées historiques", () => {
  it("compte en journée les expertises rattachées à une journée historique", () => {
    const liste = [exp("a"), exp("b"), exp("c", { date: "2026-04-10", numero: 3 })];
    const marquees = marquerHistorique(liste, [{ historique: true, expertisesIds: ["a"] } as JourneeDepistage]);
    expect(marquees.map(enJournee)).toEqual([true, false, true]);
    expect(parMois(marquees).find((m) => m.mois === "2026-04")?.enJournee).toBe(2);
  });
  it("ne recrée pas le tableau sans journée historique", () => {
    const liste = [exp("a")];
    expect(marquerHistorique(liste, [])).toBe(liste);
  });
});
