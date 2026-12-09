import { describe, expect, it } from "vitest";
import { croiser, DIMENSIONS, texteCase, versCsv, type Contexte } from "./tcd";
import type { Expertise } from "./expertises";

const ctx: Contexte = { clientDe: new Map(), lieuDe: new Map() };
const dim = (cle: string) => DIMENSIONS.find((d) => d.cle === cle)!;
let n = 0;
const ex = (o: Partial<Expertise>): Expertise => ({
  id: String(++n), envoi: "2026-12-01 10:00", affectation: "", reponse: "", delaiH: null, requerant: "", profession: "", requis: "",
  recommandation: "", delaiRecoJours: null, urgent: false, statut: "", date: "", lieu: "", numero: null, ...o,
});

describe("tableau croisé des expertises", () => {
  it("compte dossiers, patients et photos par case", () => {
    const l = [ex({ photos: ["dos", "bras"], patientId: "a" }), ex({ photos: ["dos"], patientId: "a" }), ex({ envoi: "2026-11-02 09:00", photos: [] }), ex({ envoi: "2026-11-03 09:00" })];
    const x = croiser(l, dim("mois"), dim("photos"), "dossiers", ctx);
    expect(x.lignes).toEqual(["2026-11", "2026-12"]);
    expect(x.colonnes).toEqual(["0", "1", "2", "Non renseigné"]);
    expect(texteCase(x.cases.get("2026-12\u00001"), "dossiers")).toBe("1");
    expect(croiser(l, dim("mois"), null, "patients", ctx).totalLigne.get("2026-12")?.valeur).toBe(1);
    expect(croiser(l, dim("mois"), null, "photos", ctx).totalLigne.get("2026-12")?.valeur).toBe(3);
    expect(texteCase(croiser(l, dim("mois"), null, "photosParDossier", ctx).total, "photosParDossier")).toBe("1,0");
    // Ancien format seul : nombre de photos inconnu.
    expect(texteCase(croiser([ex({})], dim("mois"), null, "photos", ctx).total, "photos")).toBe("n.d.");
  });
  it("masque les petites cases d'un résultat dermatologique (AIPD)", () => {
    const l = [...Array.from({ length: 11 }, () => ex({ recommandation: "Exérèse indispensable" })), ex({ recommandation: "Consultation dermatologique non indispensable" })];
    const x = croiser(l, dim("recommandation"), null, "dossiers", ctx);
    expect(texteCase(x.totalLigne.get("Exérèse indispensable"), "dossiers")).toBe("11");
    expect(texteCase(x.totalLigne.get("Consultation non indispensable"), "dossiers")).toBe("—");
    expect(versCsv(x, "dossiers", "Recommandation")).toContain('"Consultation non indispensable";"—"');
    // Sans dimension de résultat : rien de masqué.
    expect(texteCase(croiser(l.slice(0, 2), dim("mois"), null, "dossiers", ctx).total, "dossiers")).toBe("2");
  });
});
