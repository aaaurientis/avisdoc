import { describe, expect, it } from "vitest";
import { cleJournee, ficheComplete, nettoyerFiche } from "../../../supabase/functions/_shared/fiche-logistique";

describe("fiche logistique", () => {
  it("garde les seuls champs connus, au bon type", () => {
    const f = nettoyerFiche({ adresse: "  1 rue X ", salaries: "42", repas: true, inconnu: "x", salariesInformes: "oui" });
    expect(f.adresse).toBe("1 rue X");
    expect(f.salaries).toBe(42);
    expect(f.repas).toBe(true);
    expect(f.parking).toBeNull();
    expect(f.salariesInformes).toBe(false);
    expect("inconnu" in f).toBe(false);
  });

  it("le client ne peut pas modifier les champs réservés à AvisDoc", () => {
    const f = nettoyerFiche({ idelNom: "Pirate" }, { idelNom: "Marie Dupont" }, false);
    expect(f.idelNom).toBe("Marie Dupont");
    expect(nettoyerFiche({ idelNom: "Marie" }, {}, true).idelNom).toBe("Marie");
  });

  it("fiche complète = champs essentiels remplis", () => {
    expect(ficheComplete(null)).toBe(false);
    expect(ficheComplete({ adresse: "a", salaries: 10, contactNom: "b", contactTel: "c", salle: "d", repas: false, parking: true })).toBe(true);
    expect(ficheComplete({ adresse: "a", salaries: 10, contactNom: "b", contactTel: "c", salle: "d", repas: null, parking: true })).toBe(false);
  });

  it("clé de journée insensible aux accents et à la casse", () => {
    expect(cleJournee("2026-12-10", "Société Générale", "Salle des Fêtes, 58700 Prémery"))
      .toBe(cleJournee("2026-12-10", "societe generale", "salle des fetes 58700 premery"));
  });
});

describe("champs figés", () => {
  it("entreprise et date viennent de la journée", async () => {
    const { champsFiges, FICHE_LOGISTIQUE } = await import("../../../supabase/functions/_shared/fiche-logistique");
    expect(champsFiges("VIABEEZ", "2026-12-03")).toEqual({ entreprise: "VIABEEZ", dates: "jeudi 3 décembre 2026" });
    const figes = FICHE_LOGISTIQUE.flatMap((s) => s.champs).filter((c) => c.fige).map((c) => c.cle);
    expect(figes).toEqual(["entreprise", "dates"]);
  });
});
