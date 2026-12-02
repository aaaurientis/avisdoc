import { describe, expect, it } from "vitest";
import { avecPartenaire, nomPartenaire, partenaireDe } from "./partenaire";

describe("partenaires", () => {
  it("met le nom du partenaire en minuscules, majuscule initiale", () => {
    expect(nomPartenaire("VIABEEZ")).toBe("Viabeez");
    expect(nomPartenaire("  ÉQUILIBRE SANTÉ ")).toBe("Équilibre santé");
  });
  it("cite le partenaire seulement si la société visitée est une autre", () => {
    expect(partenaireDe("Michelin", "VIABEEZ")).toBe("Viabeez");
    expect(partenaireDe("Viabeez", "VIABEEZ")).toBe("");
    expect(partenaireDe("", "VIABEEZ")).toBe("");
  });
  it("ajoute le partenaire à « en partenariat avec AvisDoc »", () => {
    expect(avecPartenaire("Michelin organise…, en partenariat avec AvisDoc, plateforme…", "Viabeez"))
      .toBe("Michelin organise…, en partenariat avec Viabeez et AvisDoc, plateforme…");
    expect(avecPartenaire("en partenariat avec AvisDoc.", "")).toBe("en partenariat avec AvisDoc.");
  });
});
