import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import type { ReqDossier, ReqEtat } from "../../req/types";

let dossier: ReqDossier;
vi.mock("../../req/reqRepo", () => ({
  reqRepo: {
    dossier: vi.fn(async () => dossier),
    pieceUrl: vi.fn(async () => null),
  },
}));

import Fiche from "./Fiche";

function fabrique(etat: ReqEtat): ReqDossier {
  return {
    inscription: {
      id: "x", nom: "Martin", prenom: "Camille", email: "c@m.fr", telephone: "0600000000", rpps: "10001234567",
      identiteSource: "psc", civilite: "Madame", profession: "Infirmière", infosCompletes: true,
      rcpAssureur: "MACSF", rcpPolice: "123", rcpDateFin: "2027-12-31",
      formationVideoCouverture: 40, quizTentatives: 1, quizScore: 3, quizTotal: 5,
      etat, motif: etat === "suspendue" ? "Retard" : null, authUserId: null, inviteExpireLe: null,
      derniereActionLe: "2026-11-20T10:00:00Z", createdAt: "2026-11-14T10:00:00Z", updatedAt: "2026-11-20T10:00:00Z",
      adresse: "1 rue X", codePostal: "13100", ville: "Aix",
    },
    pieces: [
      { id: "p1", inscriptionId: "x", type: "rcp", version: 2, etat: "deposee", storagePath: "a", assureur: "MACSF", police: "1", dateEmission: null, dateFin: "2027-12-31", codeUrssafVerifie: null, anneeInscription: null, motif: null, deposeeLe: "2026-11-20T10:00:00Z", controleeLe: null, controleePar: null },
      { id: "p0", inscriptionId: "x", type: "rcp", version: 1, etat: "refusee", storagePath: "a", assureur: null, police: null, dateEmission: null, dateFin: null, codeUrssafVerifie: null, anneeInscription: null, motif: "illisible", deposeeLe: "2026-11-18T10:00:00Z", controleeLe: "2026-11-19T10:00:00Z", controleePar: "admin" },
      { id: "p2", inscriptionId: "x", type: "identite", version: 1, etat: "validee", storagePath: null, assureur: null, police: null, dateEmission: null, dateFin: null, codeUrssafVerifie: null, anneeInscription: null, motif: null, deposeeLe: "2026-11-18T10:00:00Z", controleeLe: "2026-11-19T10:00:00Z", controleePar: "admin" },
      { id: "p3", inscriptionId: "x", type: "ordre", version: 1, etat: "validee", storagePath: "o", assureur: null, police: null, dateEmission: null, dateFin: "2026-12-31", codeUrssafVerifie: null, anneeInscription: 2026, motif: null, deposeeLe: "2026-11-18T10:00:00Z", controleeLe: "2026-11-19T10:00:00Z", controleePar: "admin" },
    ],
    contrats: [{ id: "c1", inscriptionId: "x", modeleVersion: "v1", statut: "envoye", signUrl: "https://s", signedPath: null, preuvePath: null, envoyeLe: "2026-11-21T10:00:00Z", signeLe: null, expireLe: null }],
    historique: [
      { id: "h1", at: "2026-11-20T10:00:00Z", acteur: "admin", action: "contrat_bloque", pieceId: null, detail: { manquants: "RPPS" } },
      { id: "h2", at: "2026-11-19T10:00:00Z", acteur: null, action: "piece_deposee", pieceId: "p1", detail: { type: "rcp" } },
    ],
    journees: [
      { id: "j1", date: "2026-10-01", client: "ACME", lieu: "Aix", facturePath: null, factureDeposeeLe: null, cr: null, crLe: null, crRappels: 2 },
      { id: "j2", date: "2026-09-01", client: "ACME", lieu: "Aix", facturePath: "f", factureDeposeeLe: null, cr: { realisee: true, deroulement: "bien", personnesVues: 30, dossiersTransmis: 4, materielOk: true, commentaire: "RAS" } as never, crLe: null, crRappels: 0 },
    ],
    historiques: [
      { id: "hj1", date: "2025-11-14", client: "VIABEEZ", lieu: "LAVAL 53000", requis: "Dr Y", patientsVus: 24, places: 32, patientsIncertain: false },
    ],
    quiz: [{ id: "q1", at: "2026-11-20T10:00:00Z", score: 3, total: 5, reussi: false }],
  };
}

describe("Fiche requérant (Hub)", () => {
  for (const etat of ["invitee", "a_completer", "pieces_a_valider", "pret_a_signer", "contrat_envoye", "active", "suspendue", "resiliee"] as ReqEtat[]) {
    it(`s'affiche sans erreur — ${etat}`, async () => {
      dossier = fabrique(etat);
      render(
        <MemoryRouter initialEntries={["/requerants/x"]}>
          <Routes><Route path="/requerants/:id" element={<Fiche />} /></Routes>
        </MemoryRouter>,
      );
      expect(await screen.findByRole("heading", { level: 1, name: /Camille Martin/ })).toBeTruthy();
      expect(screen.getByText("Journées avant la plateforme")).toBeTruthy();
      expect(screen.getByText("VIABEEZ · LAVAL 53000")).toBeTruthy();
    });
  }
});
