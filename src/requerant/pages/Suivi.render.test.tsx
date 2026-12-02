import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("../lib/repo", () => ({
  portalRepo: {
    monDossier: vi.fn(async () => ({
      inscription: {
        id: "1", etat: "invitee", prenom: "Anne", nom: "Test", email: "a@t.fr", rpps: "10000000000",
        infosCompletes: true, civilite: "Madame", profession: "Infirmière", adresse: "1 rue X", codePostal: "13100",
        ville: "Aix", dateNaissance: "1985-06-17", lieuNaissance: "Aix", rcpAssureur: "Allianz", rcpPolice: "123", rcpDateFin: "2027-12-17",
      },
      pieces: [
        { id: "p1", type: "identite", version: 1, etat: "deposee" },
        { id: "p2", type: "rcp", version: 1, etat: "deposee" },
      ],
      contrats: [],
    })),
  },
}));
vi.mock("../lib/googleMaps", () => ({ fetchMapsKey: async () => null, loadGooglePlaces: async () => null }));

import Suivi from "./Suivi";

describe("Suivi — constitution du dossier", () => {
  it("affiche un bloc par document", async () => {
    render(<Suivi onDeconnexion={() => {}} />);
    expect(await screen.findByText("Pièce d'identité")).toBeTruthy();
    expect(screen.getByText("Assurance responsabilité civile (RCP)")).toBeTruthy();
    expect(screen.getByText("Attestation URSSAF")).toBeTruthy();
    expect(screen.getByText("Attestation d'inscription à l'Ordre")).toBeTruthy();
    expect(screen.getByText("Date de l'attestation (mise à jour)")).toBeTruthy();
    expect(screen.getByText("Indiquez la date de l'attestation.")).toBeTruthy();
    expect(screen.getAllByText(/Fichier déposé/).length).toBe(2);
  });
});
