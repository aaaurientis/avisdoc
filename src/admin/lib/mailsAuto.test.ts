import { describe, expect, it } from "vitest";
import { reglageMail } from "../../../supabase/functions/_shared/mails-reglages";
import { adresseValide, lireAdresses, MAILS_AUTO } from "./mailsAuto";

const client = (data: unknown, error: unknown = null) => ({
  from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data, error }) }) }) }),
});

describe("e-mails automatiques", () => {
  it("catalogue : clés uniques, destinataires par défaut pour les e-mails réglables en entier", () => {
    const cles = MAILS_AUTO.map((m) => m.cle);
    expect(new Set(cles).size).toBe(cles.length);
    for (const m of MAILS_AUTO.filter((x) => x.reglable === "complet")) expect(m.defaut?.length).toBeGreaterThan(0);
  });
  it("lit les adresses d'un champ libre", () => {
    expect(lireAdresses("A@avisdoc.fr, b@avisdoc.fr\nb@avisdoc.fr ; c@x.fr")).toEqual(["a@avisdoc.fr", "b@avisdoc.fr", "c@x.fr"]);
    expect(adresseValide("pas une adresse")).toBe(false);
  });
  it("réglage côté serveur : sans ligne ou en erreur, le comportement d'avant", async () => {
    expect(await reglageMail(client(null), "x", ["a@x.fr"])).toEqual({ actif: true, destinataires: ["a@x.fr"] });
    expect(await reglageMail(client(null, { message: "absente" }), "x", ["a@x.fr"])).toEqual({ actif: true, destinataires: ["a@x.fr"] });
  });
  it("réglage côté serveur : coupé, destinataires remplacés (adresses invalides écartées)", async () => {
    expect(await reglageMail(client({ actif: false, destinataires: null }), "x", ["a@x.fr"])).toEqual({ actif: false, destinataires: ["a@x.fr"] });
    expect(await reglageMail(client({ actif: true, destinataires: [" B@x.fr ", "faux"] }), "x", ["a@x.fr"])).toEqual({ actif: true, destinataires: ["b@x.fr"] });
    expect(await reglageMail(client({ actif: true, destinataires: ["faux"] }), "x", ["a@x.fr"]).then((r) => r.destinataires)).toEqual(["a@x.fr"]);
  });
});
