import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("../lib/journees", () => ({
  journeesRepo: {
    liste: vi.fn(async () => ({
      aujourdhui: "2026-12-02",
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
}));

import { Journees } from "./Journees";

describe("Journées (espace client)", () => {
  it("liste les journées à venir et passées, avec les chiffres et le masquage AIPD", async () => {
    render(<MemoryRouter><Journees clientNom="ACME" /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText(/1 à venir · 2 passées/)).toBeTruthy());
    expect(screen.getByRole("button", { name: /Remplir la fiche logistique/ })).toBeTruthy();
    expect(screen.getAllByText("Avis rendus").length).toBe(2);
    expect(screen.getByText("75 %")).toBeTruthy();
    expect(screen.getByText(/non affichés \(10 dossiers ou moins\)/)).toBeTruthy();
  });
});
