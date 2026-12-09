import { describe, expect, it } from "vitest";
import { cleCase, cleChemin, croiser, semaineIso, texteCase, TOTAL, versCsv, type Config, type Contexte } from "./tcd";
import type { Expertise } from "./expertises";

const ctx: Contexte = { clientDe: new Map(), lieuDe: new Map() };
const cfg = (c: Partial<Config>): Config => ({ lignes: [], colonnes: [], mesures: ["dossiers"], filtres: {}, tri: "naturel", sousTotaux: true, ...c });
let n = 0;
const ex = (o: Partial<Expertise>): Expertise => ({
  id: String(++n), envoi: "2026-12-01 10:00", affectation: "", reponse: "", delaiH: null, requerant: "", profession: "", requis: "",
  recommandation: "", delaiRecoJours: null, urgent: false, statut: "", date: "", lieu: "", numero: null, ...o,
});
const val = (x: ReturnType<typeof croiser>, l: string[] | typeof TOTAL, c: string[] | typeof TOTAL, m: Parameters<typeof texteCase>[1] = "dossiers") =>
  texteCase(x.cases.get(cleCase(l === TOTAL ? TOTAL : cleChemin(l), c === TOTAL ? TOTAL : cleChemin(c))), m);

describe("tableau croisé des expertises", () => {
  const l = [
    ex({ photos: ["dos", "bras"], patientId: "a", sexe: "F" }),
    ex({ photos: ["dos"], patientId: "a", sexe: "F" }),
    ex({ envoi: "2026-11-02 09:00", photos: [], sexe: "H" }),
    ex({ envoi: "2026-11-03 09:00", sexe: "H" }),
  ];
  it("imbrique plusieurs champs en lignes, avec sous-totaux, et plusieurs mesures", () => {
    const x = croiser(l, cfg({ lignes: ["mois", "sexe"], colonnes: ["photos"], mesures: ["dossiers", "patients", "photos", "photosParDossier"] }), ctx);
    expect(x.lignes.map((r) => [r.chemin.join(">"), r.sousTotal])).toEqual([
      ["2026-11", true],
      ["2026-11>Homme", false],
      ["2026-12", true],
      ["2026-12>Femme", false],
    ]);
    expect(x.colonnes).toEqual([["0"], ["1"], ["2"], ["Non renseigné"]]);
    expect(val(x, ["2026-12", "Femme"], ["1"])).toBe("1");
    expect(val(x, ["2026-12"], TOTAL, "patients")).toBe("1");
    expect(val(x, ["2026-12"], TOTAL, "photos")).toBe("3");
    expect(val(x, TOTAL, TOTAL, "photosParDossier")).toBe("1,0");
    expect(val(x, ["2026-11"], ["Non renseigné"], "photos")).toBe("n.d.");
    // Sans sous-totaux : les feuilles seules.
    expect(croiser(l, cfg({ lignes: ["mois", "sexe"], sousTotaux: false }), ctx).lignes.every((r) => !r.sousTotal)).toBe(true);
  });
  it("compte les valeurs renseignées et les valeurs uniques d'un identifiant", () => {
    const x = croiser(l, cfg({ lignes: ["mois"], mesures: ["nb:patient", "uniques:patient", "uniques:dossier"] }), ctx);
    expect(val(x, ["2026-12"], TOTAL, "nb:patient")).toBe("2");
    expect(val(x, ["2026-12"], TOTAL, "uniques:patient")).toBe("1");
    expect(val(x, ["2026-11"], TOTAL, "nb:patient")).toBe("0");
    expect(val(x, TOTAL, TOTAL, "uniques:dossier")).toBe("4");
  });
  it("numérote les semaines selon l'ISO 8601", () => {
    expect(["2026-12-09", "2027-01-01", "2026-01-01", "2024-12-30", "2021-01-03"].map(semaineIso)).toEqual(["2026-S50", "2026-S53", "2026-S01", "2025-S01", "2020-S53"]);
  });
  it("croise les identifiants comme des champs", () => {
    const x = croiser(l, cfg({ lignes: ["idPatient"], filtres: { jourSemaine: ["Mardi"] } }), ctx);
    expect(x.lignes.map((r) => r.chemin[0])).toEqual(["a", "Non renseigné"]);
    expect(val(x, ["a"], TOTAL)).toBe("2");
  });
  it("filtre sur plusieurs valeurs à la fois", () => {
    const x = croiser(l, cfg({ lignes: ["mois"], filtres: { sexe: ["Homme"], mois: [] } }), ctx);
    expect(x.dossiers).toBe(2);
    expect(x.lignes.map((r) => r.cle)).toEqual(["2026-11"]);
  });
  it("trie par valeur à chaque niveau", () => {
    const x = croiser(l, cfg({ lignes: ["sexe"], tri: "valeur", mesures: ["photos"] }), ctx);
    expect(x.lignes.map((r) => r.cle)).toEqual(["Femme", "Homme"]);
  });
  it("masque les petites cases dès qu'un résultat est croisé ou filtré (AIPD)", () => {
    const r = [...Array.from({ length: 11 }, () => ex({ recommandation: "Exérèse indispensable" })), ex({ recommandation: "Consultation dermatologique non indispensable" })];
    const x = croiser(r, cfg({ lignes: ["recommandation"] }), ctx);
    expect(val(x, ["Exérèse indispensable"], TOTAL)).toBe("11");
    expect(val(x, ["Consultation non indispensable"], TOTAL)).toBe("—");
    expect(versCsv(x, cfg({ lignes: ["recommandation"] }))).toContain('"Consultation non indispensable";"—"');
    // Filtré sur un résultat : masqué aussi.
    expect(croiser(r, cfg({ lignes: ["mois"], filtres: { recommandation: ["Consultation non indispensable"] } }), ctx).masquage).toBe(true);
    // Sans résultat : rien de masqué.
    expect(val(croiser(r.slice(0, 2), cfg({ lignes: ["mois"] }), ctx), TOTAL, TOTAL)).toBe("2");
  });
});
