import { describe, expect, it } from "vitest";
import type { Expertise } from "./expertises";
import { texteBrut } from "./expertises";
import { diagnostics, dossiersMultiples, expressionsFrequentes, horsJournee, lesionsCitees, libelleZone, nombrePatients, parRequerant, photos, profilPatients, trancheAge } from "./patients";

const e = (o: Partial<Expertise>): Expertise => ({
  id: Math.random().toString(36), envoi: "2026-10-01 10:00", affectation: "", reponse: "", delaiH: null, requerant: "inf@x.fr", profession: "", requis: "Dr A",
  recommandation: "Consultation dermatologique non indispensable", delaiRecoJours: null, urgent: false, statut: "", date: "", lieu: "", numero: null,
  patientId: "p1", sexe: "F", anneeNaissance: 1970, departementPatient: "58", reponseTexte: "", diagnostic: "", photos: [], ...o,
});

describe("patients", () => {
  it("compte les patients distincts", () => {
    expect(nombrePatients([e({ patientId: "a" }), e({ patientId: "a" }), e({ patientId: "b" })])).toBe(2);
    // Ancien format : un patient par dossier.
    expect(nombrePatients([e({ patientId: undefined, id: "1" }), e({ patientId: undefined, id: "2" })])).toBe(2);
  });

  it("profil : sexe, âge, département sur les patients distincts", () => {
    const p = profilPatients([e({ patientId: "a", sexe: "F", anneeNaissance: 1950 }), e({ patientId: "a", sexe: "F", anneeNaissance: 1950 }), e({ patientId: "b", sexe: "H", anneeNaissance: 2000, departementPatient: "" })]);
    expect(p.patients).toBe(2);
    expect(p.sexe).toEqual([{ cle: "Femmes", nombre: 1 }, { cle: "Hommes", nombre: 1 }]);
    expect(p.ages.find((x) => x.cle === "75 ans et plus")?.nombre).toBe(1);
    expect(p.departements.map((x) => x.cle).sort()).toEqual(["58", "Non renseigné"]);
    expect(trancheAge(null, 2026)).toBe("Âge inconnu");
  });

  it("diagnostic préliminaire des demandes de consultation ou d'exérèse", () => {
    const d = diagnostics([
      e({ recommandation: "Exérèse indispensable", diagnostic: "ML", envoi: "2026-09-01 08:00" }),
      e({ recommandation: "Exérèse indispensable", diagnostic: "CA" }),
      e({ recommandation: "Consultation dermatologique", diagnostic: "" }),
      e({ recommandation: "Consultation dermatologique non indispensable", diagnostic: "Non concerné", envoi: "2026-08-01 08:00" }),
    ]);
    expect(d.total).toBe(3);
    expect(d.renseignes).toBe(2);
    expect(d.parts).toEqual([
      { cle: "Carcinome (CA)", nombre: 1 },
      { cle: "Mélanome (ML)", nombre: 1 },
      { cle: "Non renseigné", nombre: 1 },
    ]);
    expect(d.depuis).toBe("2026-08-01 08:00");
    expect(d.parIssue[0]).toMatchObject({ issue: "exerese", total: 2 });
  });

  it("photos par patient et par zone", () => {
    const ph = photos([e({ patientId: "a", photos: ["teteVisage", "?"] }), e({ patientId: "a", photos: ["brasGauche"] }), e({ patientId: "b", photos: ["brasDroite"] })]);
    expect(ph).toMatchObject({ photos: 4, dossiers: 3, patients: 2, parPatient: 2 });
    expect(ph.zones[0]).toEqual({ cle: "Bras", nombre: 2 });
    expect(ph.patientsParZone.get("Bras")).toBe(2);
    expect(libelleZone("organesGenitaux")).toBe("Organes genitaux");
  });

  it("réponses : HTML retiré, lésions citées, expressions regroupées", () => {
    expect(texteBrut('<span style="font-size: 12px">Nævus&nbsp;bénin</span><br>Surveillance &eacute;')).toBe("Nævus bénin\nSurveillance é");
    const l = [
      e({ reponseTexte: "Naevus bénin, surveillance." }),
      e({ reponseTexte: "Nævus bénins. Kératose séborrhéique." }),
      e({ reponseTexte: "Carcinome basocellulaire probable : exérèse." }),
    ];
    expect(lesionsCitees(l).parts.slice(0, 2)).toEqual([{ cle: "Nævus", nombre: 2 }, { cle: "Carcinome basocellulaire", nombre: 1 }].slice(0, 1).concat([{ cle: "Carcinome basocellulaire", nombre: 1 }]));
    const x = expressionsFrequentes(l, 5, 2);
    expect(x[0]).toMatchObject({ dossiers: 2 });
    expect(x[0].expression).toMatch(/^n(æ|ae)vus bénins?$/);
  });

  it("requérants reliés à leur compte par l'e-mail", () => {
    const lignes = parRequerant([e({ requerant: "Inf@X.fr", patientId: "a" }), e({ requerant: "inf@x.fr", patientId: "a" }), e({ requerant: "autre@y.fr" })], new Map([["inf@x.fr", { id: "42", nom: "Ana B" }]]), () => false);
    expect(lignes[0]).toMatchObject({ email: "inf@x.fr", compte: { id: "42" }, avis: 2, patients: 1 });
    expect(lignes[1].compte).toBeNull();
  });
});

describe("nom tiré de l'e-mail", () => {
  it("retire les préfixes de compte", async () => {
    const { nomDeEmail } = await import("./expertises");
    expect(nomDeEmail("teleexpert.alice.martin@exemple.fr")).toBe("Alice Martin");
    expect(nomDeEmail("dr.bruno-petit2@exemple.fr")).toBe("Bruno Petit2");
  });
});

describe("patients à plusieurs dossiers", () => {
  const CONS = "Consultation dermatologique";
  const NON = "Consultation dermatologique non indispensable";
  const liste = [
    // a : deux lésions le même jour, dont une orientée.
    e({ patientId: "a", envoi: "2026-10-01 10:00", recommandation: NON }),
    e({ patientId: "a", envoi: "2026-10-01 10:05", recommandation: CONS }),
    // b : revient 30 jours plus tard, rassurant puis orienté, hors journée.
    e({ patientId: "b", envoi: "2026-10-01 11:00", recommandation: NON }),
    e({ patientId: "b", envoi: "2026-10-31 09:00", recommandation: "Exérèse indispensable" }),
    // c : un seul dossier.
    e({ patientId: "c", envoi: "2026-10-02 09:00", recommandation: NON }),
  ];
  it("sépare lésions du même jour et retours", () => {
    const m = dossiersMultiples(liste, (x) => !!x.date);
    expect(m).toMatchObject({ patients: 3, multiples: 2, dossiers: 4, memeJour: 1, revenus: 1, revenusHorsJournee: 1 });
    expect(m.ecartJours?.mediane).toBe(30);
    expect(m.memeJourOrientes).toEqual({ n: 1, sur: 1 });
    // Par patient : a et b orientés sur 3 ; par dossier : 2 sur 5.
    expect(m.orientation).toEqual({ dossiers: { n: 2, sur: 5 }, patients: { n: 2, sur: 3 } });
    expect(m.evolution).toEqual([{ cle: "Rassurant → orienté", nombre: 1 }]);
    expect(m.tailles).toEqual([{ cle: "2 dossiers", nombre: 2 }]);
  });
});

describe("requérants hors journée", () => {
  const enJ = (x: Expertise) => !!x.date;
  const liste = [
    e({ requerant: "a@x.fr", envoi: "2026-10-01 10:00", date: "2026-10-01", numero: 1, patientId: "1" }),
    e({ requerant: "a@x.fr", envoi: "2026-10-03 10:00", patientId: "2" }), // juste après sa journée
    e({ requerant: "a@x.fr", envoi: "2026-11-20 10:00", patientId: "3", recommandation: "Exérèse indispensable" }),
    e({ requerant: "a@x.fr", envoi: "2026-09-01 10:00", patientId: "4" }), // avant sa première journée
    e({ requerant: "b@x.fr", envoi: "2026-10-05 10:00", patientId: "5" }), // seulement hors journée
    e({ requerant: "c@x.fr", envoi: "2026-10-05 10:00", date: "2026-10-05", numero: 1, patientId: "6" }),
  ];
  it("profil, requérants et dossiers juste après une journée", () => {
    const h = horsJournee(liste, new Map([["b@x.fr", { id: "r1", nom: "Bea B" }]]), enJ);
    expect(h.requerants).toEqual({ tous: 3, horsSeulement: 1, journeeSeulement: 1, mixtes: 1, poursuivent: 1 });
    expect(h.hors).toMatchObject({ dossiers: 4, patients: 4, orientation: { n: 1, exerese: 1, sur: 4 } });
    expect(h.procheJournee).toBe(1);
    expect(h.lignes[0]).toMatchObject({ email: "a@x.fr", hors: 3, enJournee: 1, premiereJournee: "2026-10-01", apresPremiereJournee: 2, procheJournee: 1 });
    expect(h.lignes[1].compte?.nom).toBe("Bea B");
  });
});

describe("facteurs du patient", async () => {
  const { facteursPatient } = await import("./patients");
  it("âge, sexe et interrogatoire, références omises", () => {
    const i = { atcdCancer: "Oui", atcdFamilial: "Non", phototypeClair: "Inconnue", immunodepression: "" } as const;
    expect(facteursPatient(e({ sexe: "H", anneeNaissance: 1940, envoi: "2026-10-01 10:00", interrogatoire: i }))).toEqual([
      "Âge : 75 ans et plus", "Sexe : homme", "Antécédent de cancer cutané : oui", "Phototype clair : inconnue", "Immunodépression : non renseigné",
    ]);
    expect(facteursPatient(e({ sexe: "F", anneeNaissance: 1975, interrogatoire: { atcdCancer: "Non", atcdFamilial: "Non", phototypeClair: "Non", immunodepression: "Non" } }))).toEqual([]);
    expect(facteursPatient(e({ interrogatoire: undefined }))).toBeUndefined();
  });
});
