import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("../lib/journees", () => ({
  journeesRepo: {
    liste: vi.fn(async () => ({
      aujourdhui: "2026-12-02",
      moyenne: { renseignes: 1000, pConsultation: 20, pExerese: 5, pOrientation: 25 },
      journees: [
        { cle: "a", date: "2026-11-10", lieu: "Siège, 75001 Paris", salle: "", acces: "", contact: "", creneaux: 1, passee: true, fiche: null, ficheMajLe: null,
          stats: { avis: 24, resultats: { nonIndispensable: 18, consultation: 5, exerese: 1 }, delaiMedianH: 20 } },
        { cle: "b", date: "2026-11-20", lieu: "Usine, 69000 Lyon", salle: "", acces: "", contact: "", creneaux: 1, passee: true, fiche: null, ficheMajLe: null,
          stats: { avis: 6, resultats: null, delaiMedianH: null } },
        { cle: "c", date: "2026-12-15", lieu: "Siège, 75001 Paris", salle: "B12", acces: "", contact: "", creneaux: 1, passee: false, fiche: null, ficheMajLe: null, stats: null },
      ],
    })),
    enregistrerFiche: vi.fn(),
  },
  bilanPeriode: vi.fn(),
}));

import { Journees } from "./Journees";

describe("Journées (espace client)", () => {
  it("liste les journées à venir et le tableau des résultats, avec la moyenne AvisDoc et le masquage AIPD", async () => {
    render(<MemoryRouter><Journees clientNom="ACME" /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText(/1 à venir · 2 passées/)).toBeTruthy());
    expect(screen.getByRole("button", { name: /Remplir la fiche logistique/ })).toBeTruthy();
    expect(screen.getByRole("columnheader", { name: "Consultations conseillées" })).toBeTruthy();
    expect(screen.getByText(/Moyenne AvisDoc/)).toBeTruthy();
    // Journée de 24 avis : 6 orientés = 25 %, comme la moyenne AvisDoc.
    expect(screen.getAllByText("25 %").length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText("= moyenne").length).toBeGreaterThanOrEqual(1);
    // Journée de 6 avis : résultats masqués.
    expect(screen.getByText("masqué (≤ 10 avis)")).toBeTruthy();
    expect(screen.getByText("Total 2 journées")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Rapport PDF de la période/ })).toBeTruthy();
  });
});
