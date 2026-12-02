import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("../lib/repo", () => ({
  portalRepo: {
    supports: vi.fn(async () => [
      { id: "1", nom: "Procédure journée.pdf", ext: "PDF", categorie: "Formation", taille: "1,2 Mo", majLe: "2026-11-20T10:00:00Z", url: "https://x/1" },
      { id: "2", nom: "Fiche ABCDE.pdf", ext: "PDF", categorie: "Formation", taille: "", majLe: null, url: null },
    ]),
  },
}));

import Supports from "./Supports";

describe("Supports", () => {
  it("liste les supports par catégorie, avec lien de téléchargement", async () => {
    render(<Supports />);
    expect(await screen.findByText("Procédure journée.pdf")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Formation" })).toBeTruthy();
    expect(screen.getByRole("link", { name: /Télécharger/ }).getAttribute("href")).toBe("https://x/1");
    expect(screen.getByText("Indisponible")).toBeTruthy();
  });
});
