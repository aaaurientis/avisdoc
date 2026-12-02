import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("../lib/repo", () => ({
  portalRepo: {
    monDossier: vi.fn(async () => ({
      inscription: { id: "1", etat: "refusee", motif: "Note interne de l'équipe", prenom: "Anne", nom: "Test", email: "a@t.fr", rpps: "10000000000", infosCompletes: true },
      pieces: [],
      contrats: [],
    })),
  },
}));
vi.mock("../lib/googleMaps", () => ({ fetchMapsKey: async () => null, loadGooglePlaces: async () => null }));

import Suivi from "./Suivi";

describe("Suivi — dossier refusé", () => {
  it("n'affiche pas le motif du refus", async () => {
    render(<Suivi onDeconnexion={() => {}} />);
    expect(await screen.findByText(/Inscription clôturée/)).toBeTruthy();
    expect(screen.queryByText(/Note interne/)).toBeNull();
  });
});
