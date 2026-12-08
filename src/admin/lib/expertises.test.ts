import { describe, expect, it } from "vitest";
import { cleJournee, dansLaPeriode, delais, lireExpertises, parJournee, parMois, parRequis, rapportPossible, resumer } from "./expertises";
import { lireExtraction } from "./journees";

// Même forme que l'export réel des expertises, données fictives.
const ENTETE =
  '"Identifiant dossier","Date d\'envoi","Date d\'affectation","Date de réponse","Délai de traitement (h)","Requérant","Profession requérant","Requis","Recommandation","Délai recommandé (jours)","Urgence","Statut","Date événement","Lieu","Numéro journée"';
const ligne = (id: string, envoi: string, o: { delai?: string; reco?: string; reco_j?: string; urgent?: string; journee?: [string, string, number]; requis?: string } = {}) =>
  [
    `"${id}"`, `"${envoi}"`, `"${envoi}"`, `""`, `"${o.delai ?? ""}"`, `"Infirmière X"`, `"Infirmier(e)"`, `"${o.requis ?? "Dr A"}"`,
    `"${o.reco ?? "Consultation dermatologique non indispensable"}"`, `"${o.reco_j ?? ""}"`, `"${o.urgent ?? "Non"}"`, `"Avis rendu"`,
    `"${o.journee ? o.journee[0] + "T00:00:00.000Z" : ""}"`, `"${o.journee?.[1] ?? ""}"`, `"${o.journee?.[2] ?? ""}"`,
  ].join(",");

const CSV = [
  ENTETE,
  ligne("1", "2026-09-10 10:00", { delai: "5", journee: ["2026-09-10", "Quimper", 1] }),
  ligne("2", "2026-09-10 11:00", { delai: "30", reco: "Exérèse indispensable", reco_j: "30", urgent: "Oui", journee: ["2026-09-10", "QUIMPER", 1] }),
  ligne("3", "2026-11-02 09:00", { delai: "50", requis: "Dr B" }),
  ligne("4", "2025-01-15 09:00"),
].join("\n");

describe("issue d'un avis", () => {
  it("classe les trois recommandations", async () => {
    const { issueDe } = await import("./expertises");
    const e = (recommandation: string) => ({ recommandation }) as Parameters<typeof issueDe>[0];
    expect(issueDe(e("Consultation dermatologique non indispensable"))).toBe("non-indispensable");
    expect(issueDe(e("Consultation dermatologique"))).toBe("consultation");
    expect(issueDe(e("Exérèse indispensable"))).toBe("exerese");
    expect(issueDe(e(""))).toBeNull();
  });
});

describe("expertises", () => {
  const { expertises, colonnesManquantes } = lireExpertises(CSV);

  it("lit l'extraction : une ligne = un avis", () => {
    expect(colonnesManquantes).toEqual([]);
    expect(expertises).toHaveLength(4);
    expect(expertises[1]).toMatchObject({ id: "2", delaiH: 30, urgent: true, date: "2026-09-10", lieu: "QUIMPER", numero: 1, delaiRecoJours: 30 });
    expect(expertises[3]).toMatchObject({ date: "", numero: null, delaiH: null });
  });

  it("rattache aux journées par date + lieu + numéro (lieu sans casse ni accents)", () => {
    const journees = lireExtraction(
      '"Client","Date événement","Lieu","Numéro journée"\n"ACME","2026-09-10T00:00:00.000Z","Quimper",1\n"ACME","2026-09-10T00:00:00.000Z","Quimper",2',
    ).journees;
    const index = parJournee(expertises);
    expect(index.get(cleJournee(journees[0]))?.map((e) => e.id)).toEqual(["1", "2"]);
    expect(index.get(cleJournee(journees[1]))).toBeUndefined();
  });

  it("résume : urgences, recommandations, délais", () => {
    const r = resumer(expertises);
    expect(r.total).toBe(4);
    expect(r.urgentes).toBe(1);
    expect(r.enJournee).toBe(2);
    expect(r.recommandations[0]).toEqual({ cle: "Consultation dermatologique non indispensable", nombre: 3 });
    expect(r.delaiRecoMedian).toBe(30);
    expect(delais(expertises)).toMatchObject({ mesures: 3, mediane: 30, sous24h: 1, sous48h: 2 });
  });

  it("mois sans trou, requis", () => {
    const m = parMois(expertises);
    expect(m[0]).toEqual({ mois: "2025-01", total: 1, enJournee: 0 });
    expect(m.find((x) => x.mois === "2026-09")).toEqual({ mois: "2026-09", total: 2, enJournee: 2 });
    expect(m).toHaveLength(23);
    expect(parRequis(expertises)[0]).toMatchObject({
      requis: "Dr A",
      total: 3,
      renseignes: 3,
      nonIndispensables: 2,
      consultations: 0,
      exereses: 1,
      orientations: 1,
      urgentes: 1,
    });
  });

  it("période et seuil du rapport", () => {
    expect(dansLaPeriode(expertises, "12m", new Date("2026-11-14")).map((e) => e.id)).toEqual(["1", "2", "3"]);
    expect(rapportPossible(10)).toBe(false);
    expect(rapportPossible(11)).toBe(true);
  });
});

describe("nouveau format (décembre 2026)", async () => {
  const { decoderTexte, reduireExpertises } = await import("../../../supabase/functions/_shared/extraction-expertises");
  const { heureParis, nommerRequis } = await import("./expertises");
  // Même forme que l'extraction réelle (tabulations, Mac Roman, colonnes médicales), données fictives.
  const entete = ["id", "Date_de_création", "requerant_email", "requis_email", "profession_requerant", "Date_affectation", "Date_reponse", "delai_traitement_heures", "patient_id", "Description_de_leruption_motivant_la_teleexpertise", "files.0.URL", "Reponse_text", "recommendation", "recommendationnbJour", "urgence", "event_id", "numero_journee", "date_de_l'événement", "lieu_de_l'événement", "jour_de_l'événement", "client_nom"];
  const ligneN = (o: Record<string, string>) => entete.map((c) => o[c] ?? "").join("\t");
  const texte = [
    entete.join("\t"),
    ligneN({ id: "a1", "Date_de_création": "2026-09-10T08:30:00.000Z", requis_email: "alice.martin@exemple.fr", profession_requerant: "infirmier", delai_traitement_heures: "4.5", patient_id: "P1", Description_de_leruption_motivant_la_teleexpertise: "texte médical", "files.0.URL": "https://photo", recommendation: "Exérèse indispensable  ", recommendationnbJour: "30", urgence: "true", "date_de_l'événement": "2026-09-10T00:00:00.000Z", "lieu_de_l'événement": "Quimper", "jour_de_l'événement": "2" }),
    ligneN({ id: "a2", "Date_de_création": "2026-12-08T23:30:00.000Z", requis_email: "bruno.petit@exemple.fr", profession_requerant: "medecinRequrent", recommendation: "Consultation dermatologique   ", urgence: "false" }),
  ].join("\r\n");
  // Encodage Mac Roman : « é » = 0x8E, « è » = 0x8F.
  const octets = Uint8Array.from([...texte].map((c) => (c === "é" ? 0x8e : c === "è" ? 0x8f : c.charCodeAt(0))));

  it("décode le Mac Roman", () => {
    expect(decoderTexte(octets).split("\t")).toContain("date_de_l'événement");
    expect(decoderTexte(new TextEncoder().encode("é"))).toBe("é");
    expect(decoderTexte(Uint8Array.from([0x63, 0x72, 0xe9]))).toBe("cré");
  });

  it("le serveur ne garde que les colonnes utiles", () => {
    const r = reduireExpertises(decoderTexte(octets));
    // Ni description médicale, ni liens des photos, ni client : seulement la zone de chaque photo.
    expect(r).not.toMatch(/texte médical|https|client_nom|Description/);
    expect(r.split("\n")[0]).toContain('"jour_de_l\'événement"');
    expect(r.split("\n")[0]).toContain('"zones_photos"');
    expect(r.split("\n")[1].endsWith('"?"')).toBe(true);
  });

  it("réduit directement les octets, comme le texte décodé", () => {
    expect(reduireExpertises(octets)).toBe(reduireExpertises(decoderTexte(octets)));
    // BOM UTF-8, fins de ligne CRLF, cellule sur deux lignes, guillemets échappés, Windows-1252.
    const csv = '\uFEFFid;recommendation;Reponse_text;files.0.URL;files.0.BodyPart\r\n"x1";"Exérèse";"ligne 1\r\nligne ""2""";"u";"dos"\r\n\r\n"x2";;;;\r\n';
    const attendu = '"id","recommendation","Reponse_text","zones_photos"\n"x1","Exérèse","ligne 1\r\nligne ""2""","dos"\n"x2","","",""';
    expect(reduireExpertises(new TextEncoder().encode(csv))).toBe(attendu);
    const win = Uint8Array.from([...csv.slice(1)].map((c) => (c === "é" ? 0xe9 : c === "è" ? 0xe8 : c.charCodeAt(0))));
    expect(reduireExpertises(win)).toBe(attendu);
    expect(reduireExpertises(csv)).toBe(attendu);
  });

  it("lit le nouveau format", () => {
    const { expertises, colonnesManquantes } = lireExpertises(reduireExpertises(decoderTexte(octets)));
    expect(colonnesManquantes).toEqual([]);
    expect(expertises[0]).toMatchObject({
      id: "a1", envoi: "2026-09-10 10:30", delaiH: 4.5, profession: "Infirmier(e)", requis: "Alice Martin", requisEmail: "alice.martin@exemple.fr",
      recommandation: "Exérèse indispensable", delaiRecoJours: 30, urgent: true, date: "2026-09-10", lieu: "Quimper", numero: 2,
    });
    // 23 h 30 UTC le 8 décembre = 9 décembre à Paris.
    expect(expertises[1]).toMatchObject({ envoi: "2026-12-09 00:30", profession: "Médecin", recommandation: "Consultation dermatologique", urgent: false, date: "", numero: null });
  });

  it("heure de Paris (été, hiver) ; autres formats gardés", () => {
    expect(heureParis("2026-07-01T12:00:00.000Z")).toBe("2026-07-01 14:00");
    expect(heureParis("2026-01-01T12:00:00Z")).toBe("2026-01-01 13:00");
    expect(heureParis("2026-09-10 10:00")).toBe("2026-09-10 10:00");
  });

  it("retrouve le nom du requis par ses journées", () => {
    const { expertises } = lireExpertises(reduireExpertises(decoderTexte(octets)));
    const journees = lireExtraction('"Client","Date événement","Lieu","Numéro journée","Requis"\n"ACME","2026-09-10T00:00:00.000Z","Quimper",2,"Dr Alice MARTIN"').journees;
    const nommees = nommerRequis(expertises, journees);
    expect(nommees[0].requis).toBe("Dr Alice MARTIN");
    expect(nommees[1].requis).toBe("Bruno Petit");
    expect(nommerRequis(nommees, journees)).toBe(nommees);
  });
});
