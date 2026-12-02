import { describe, expect, it } from "vitest";
import {
  compterPar,
  etatDe,
  extractionsJournees,
  grilleDuMois,
  journeesEntre,
  lundiDe,
  moisDecale,
  contrats,
  dansLaPeriode,
  dateDansLeNom,
  decouperCsv,
  jourDe,
  lireExtraction,
  manques,
  nettoyer,
  parMois,
  preparation,
  separateurProbable,
  plageDe,
  dansLaPlage,
} from "./journees";
import { REGLES_DEFAUT } from "./typologies";

// Même forme que l'export réel (en-têtes, guillemets, ="…" d'Excel), avec des données fictives.
const ENTETE =
  '"Date création","Client","Nombre de journées","Numéro devis","Dermatologue","Expert","Date événement","Date facture","Lieu","Numéro journée","Nom du contact","Téléphone du contact","Email du contact","Salle","Accès","Autres informations","Confirmation client","Date confirmation client","Confirmation consentements","Date confirmation consentements","Confirmation requérant","Date confirmation requérant","Numéro envoi dermatoscope","Date envoi dermatoscope","Numéro retour dermatoscope","Date retour dermatoscope"';
const ligne = (o: { client: string; devis: string; nb: number; date: string; num: number; expert: string; conf?: string; envoi?: string }) =>
  `"2026-09-01T08:00:00.000Z","${o.client}",${o.nb},"${o.devis}","Infirmière Test","${o.expert}","${o.date}T00:00:00.000Z","2026-09-01T02:00:00.000Z","Ville",${o.num},"Contact","=""0600000000""","c@exemple.fr","","","","${o.conf ?? "Non"}","2026-09-01T02:00:00.000Z","Non","2026-09-01T02:00:00.000Z","${o.conf ?? "Non"}","2026-09-01T02:00:00.000Z","${o.envoi ?? ""}","2026-09-01T02:00:00.000Z","","2026-09-01T02:00:00.000Z"`;

const CSV = [
  ENTETE,
  ligne({ client: "ACME", devis: "DEV 1", nb: 3, date: "2026-09-10", num: 1, expert: "Dr A" }),
  ligne({ client: "ACME", devis: "DEV 1", nb: 3, date: "2026-11-20", num: 2, expert: "Dr B", conf: "Oui", envoi: "42" }),
  ligne({ client: "Mairie", devis: "D-2", nb: 1, date: "2026-11-05", num: 1, expert: "Dr A" }),
].join("\n");

describe("lecture CSV", () => {
  it("devine le séparateur", () => {
    expect(separateurProbable("nom;age\nA;3")).toBe(";");
    expect(separateurProbable('"a;b",c,d')).toBe(",");
  });

  it("gère guillemets doublés, retours à la ligne et BOM", () => {
    const csv = '\uFEFFnom;commentaire\r\n"Dupont";"dit ""bonjour""\nsur 2 lignes"\r\n\r\n';
    expect(decouperCsv(csv)).toEqual([["nom", "commentaire"], ["Dupont", 'dit "bonjour"\nsur 2 lignes']]);
  });

  it("retire l'enrobage Excel des numéros", () => {
    expect(nettoyer('="1234567899"')).toBe("1234567899");
    expect(nettoyer('=""')).toBe("");
  });

  it("lit les dates sans glisser de jour", () => {
    expect(jourDe("2026-09-21T00:00:00.000Z")).toBe("2026-09-21");
    expect(jourDe("2026-11-01T03:00:00.000Z")).toBe("2026-11-01");
    expect(jourDe("21/09/2026")).toBe("2026-09-21");
    expect(jourDe("")).toBe("");
  });

  it("date du fichier dans son nom", () => {
    expect(dateDansLeNom("journees-depistage/2026-11-05.csv")).toBe("2026-11-05");
    expect(dateDansLeNom("export.csv")).toBeNull();
  });
});

describe("extraction", () => {
  const { journees, colonnesManquantes } = lireExtraction(CSV);

  it("une ligne = une journée, colonnes reconnues par leur nom", () => {
    expect(colonnesManquantes).toEqual([]);
    expect(journees).toHaveLength(3);
    expect(journees[1]).toMatchObject({
      client: "ACME",
      commandees: 3,
      devis: "DEV 1",
      requis: "Dr B",
      date: "2026-11-20",
      numero: 2,
      contactTel: "0600000000",
      confClient: true,
      confConsentements: false,
      envoiDermatoscope: "42",
    });
  });

  it("lit les nouveaux noms de colonnes (Requérant / Requis) comme les anciens (Dermatologue / Expert)", () => {
    const nouveau = lireExtraction(CSV.replace('"Dermatologue","Expert"', '"Requérant","Requis"'));
    expect(nouveau.colonnesManquantes).toEqual([]);
    expect(nouveau.journees[1]).toMatchObject({ requerant: "Infirmière Test", requis: "Dr B" });
    expect(journees[1]).toMatchObject({ requerant: "Infirmière Test", requis: "Dr B" });
  });

  it("signale les colonnes absentes", () => {
    expect(lireExtraction('"Client","Lieu"\n"X","Y"').colonnesManquantes).toContain("date evenement");
  });

  it("contrats : commandées, planifiées, passées, prochaine", () => {
    expect(contrats(journees, "2026-11-05")).toEqual([
      { client: "ACME", devis: "DEV 1", commandees: 3, planifiees: 2, passees: 1, prochaine: "2026-11-20" },
      { client: "Mairie", devis: "D-2", commandees: 1, planifiees: 1, passees: 0, prochaine: "2026-11-05" },
    ]);
  });

  it("période : à venir compte la journée du jour", () => {
    expect(dansLaPeriode(journees, "avenir", "2026-11-05").map((j) => j.date)).toEqual(["2026-11-20", "2026-11-05"]);
    expect(dansLaPeriode(journees, "30j", "2026-11-05")).toHaveLength(2);
  });

  it("comptes, mois sans trou, préparation", () => {
    expect(compterPar(journees, (j) => j.requis)).toEqual([
      { cle: "Dr A", nombre: 2 },
      { cle: "Dr B", nombre: 1 },
    ]);
    expect(parMois(journees)).toEqual([
      { cle: "2026-09", nombre: 1 },
      { cle: "2026-10", nombre: 0 },
      { cle: "2026-11", nombre: 2 },
    ]);
    expect(preparation(journees)).toEqual({
      total: 3,
      confirmees: 1,
      criteres: [
        { cle: "requerant", label: "Requérant confirmé", exigees: 3, acquises: 1 },
        { cle: "expert", label: "Requis désigné", exigees: 3, acquises: 3 },
      ],
    });
    // Typologie sans requérant (partenaire sans CPS) : l'expert suffit.
    const sansRequerant = { ...REGLES_DEFAUT, requerant: false };
    expect(manques(journees[0], sansRequerant)).toEqual([]);
    expect(preparation(journees, () => sansRequerant).confirmees).toBe(3);
    // Requérant confirmé + expert désigné : confirmée, même sans consentements.
    expect(manques(journees[1])).toEqual([]);
    expect(manques(journees[0])).toEqual(["requérant"]);
    expect(manques({ ...journees[1], requis: "" })).toEqual(["requis"]);
  });
});

describe("calendrier", () => {
  it("lundi de la semaine", () => {
    expect(lundiDe("2026-11-05")).toBe("2026-11-02"); // jeudi → lundi
    expect(lundiDe("2026-11-08")).toBe("2026-11-02"); // dimanche → lundi d'avant
    expect(lundiDe("2026-11-02")).toBe("2026-11-02");
  });

  it("grille de 6 semaines commençant un lundi", () => {
    const g = grilleDuMois("2026-11");
    expect(g).toHaveLength(42);
    expect(g[0]).toBe("2026-10-26");
    expect(g).toContain("2026-11-30");
  });

  it("mois décalé, à cheval sur l'année", () => {
    expect(moisDecale("2026-12", 1)).toBe("2027-01");
    expect(moisDecale("2026-01", -1)).toBe("2025-12");
  });

  it("journées entre deux dates, état", () => {
    const { journees } = lireExtraction(CSV);
    expect(journeesEntre(journees, "2026-11-02", "2026-11-08").map((j) => j.client)).toEqual(["Mairie"]);
    expect(etatDe(journees[0], "2026-11-05")).toBe("passee");
    expect(etatDe(journees[1], "2026-11-05")).toBe("prete");
    expect(etatDe(journees[2], "2026-11-05")).toBe("a-confirmer");
  });
});

describe("fichiers du bucket", () => {
  const f = (key: string) => ({ key });
  it("garde les journées, écarte les expertises du même jour", () => {
    expect(
      extractionsJournees([f("journees-depistage/2026-11-14-journée.csv"), f("journees-depistage/2026-11-14-expertise.csv"), f("journees-depistage/2026-11-05.csv")]).map((x) => x.key),
    ).toEqual(["journees-depistage/2026-11-14-journée.csv"]);
  });
  it("anciens noms sans « journée » : tout sauf les expertises", () => {
    expect(extractionsJournees([f("2026-11-05.csv"), f("2026-11-05-expertise.csv")]).map((x) => x.key)).toEqual(["2026-11-05.csv"]);
  });
});

describe("journées regroupées (même client, même ville, même jour)", () => {
  const j = (id: number, client: string, date: string, lieu: string) => ({ id, client, date, lieu, devis: "D1", commandees: null, numero: null } as any);
  it("le même jour chez le même client dans la même ville = une journée ; deux jours = deux journées", async () => {
    const { regrouperJournees, nbJournees, compterPar, contrats, villeDe } = await import("./journees");
    expect(villeDe("Salle B, 2 rue X, 63000 Clermont-Ferrand")).toBe("clermont ferrand");
    const l = regrouperJournees([
      j(1, "ACME", "2026-11-12", "Usine, 63000 Clermont-Ferrand"),
      j(2, "ACME", "2026-11-12", "Bureaux, 63000 CLERMONT-FERRAND"), // même jour, même ville : même journée
      j(3, "ACME", "2026-11-13", "Usine, 63000 Clermont-Ferrand"), // le lendemain : autre journée
      j(4, "ACME", "2026-11-12", "Site, 69000 Lyon"),              // autre ville
      j(5, "BETA", "2026-11-12", "Usine, 63000 Clermont-Ferrand"), // autre client
    ]);
    expect(nbJournees(l)).toBe(4);
    expect(l[0].groupe).toBe(l[1].groupe);
    expect(l[0].groupe).not.toBe(l[2].groupe);
    expect([l[0].groupeRang, l[1].groupeRang, l[0].groupeTaille, l[2].groupeTaille]).toEqual([1, 2, 2, 1]);
    expect(compterPar(l, (x) => x.client)).toEqual([{ cle: "ACME", nombre: 3 }, { cle: "BETA", nombre: 1 }]);
    expect(contrats(l, "2026-12-01").find((c) => c.client === "ACME")?.planifiees).toBe(3);
  });
  it("blocs pour l'affichage hiérarchique, dates du regroupement", async () => {
    const { regrouperJournees, blocsJournees, memeRegroupement, datesRegroupement } = await import("./journees");
    const l = regrouperJournees([
      j(1, "ACME", "2026-11-05", "58800 Prémery"),
      j(2, "BETA", "2026-11-04", "63000 Clermont-Ferrand"),
      j(3, "ACME", "2026-11-04", "58800 Prémery"),
      j(4, "ACME", "2026-11-04", "58800 Prémery"),
    ]);
    expect(blocsJournees(l).map((b) => b.journees.map((x) => x.id))).toEqual([[1], [2], [3, 4]]);
    expect(memeRegroupement(l, l[2]).map((x) => x.id)).toEqual([3, 4]);
    expect(datesRegroupement(["2026-11-05", "2026-11-04", "2026-11-04"])).toBe("4 au 5 nov. 2026");
    expect(datesRegroupement(["2026-10-30", "2026-11-02"])).toBe("30 oct. au 2 nov. 2026");
    expect(datesRegroupement(["2026-11-04", "2026-11-04"])).toBe("4 nov. 2026");
  });
});

describe("plages de dates", () => {
  const auj = "2026-12-01";
  it("raccourcis et années", () => {
    expect(plageDe("tout", undefined, auj)).toEqual({ debut: null, fin: null });
    expect(plageDe("avenir", undefined, auj)).toEqual({ debut: auj, fin: null });
    expect(plageDe("12m", undefined, auj)).toEqual({ debut: "2025-12-01", fin: null });
    expect(plageDe("annee", undefined, auj)).toEqual({ debut: "2026-01-01", fin: "2026-12-31" });
    expect(plageDe("anneePrecedente", undefined, auj)).toEqual({ debut: "2025-01-01", fin: "2025-12-31" });
  });
  it("deux dates, même saisies à l'envers ou à moitié", () => {
    expect(plageDe("dates", { debut: "2026-09-01", fin: "2026-10-31" }, auj)).toEqual({ debut: "2026-09-01", fin: "2026-10-31" });
    expect(plageDe("dates", { debut: "2026-10-31", fin: "2026-09-01" }, auj)).toEqual({ debut: "2026-09-01", fin: "2026-10-31" });
    expect(plageDe("dates", { debut: "2026-09-01", fin: null }, auj)).toEqual({ debut: "2026-09-01", fin: null });
  });
  it("filtre bornes incluses, sur une date ou une date-heure", () => {
    const l = [{ d: "2026-08-31" }, { d: "2026-09-01" }, { d: "2026-10-31 18:00" }, { d: "2026-11-01" }];
    expect(dansLaPlage(l, { debut: "2026-09-01", fin: "2026-10-31" }, (x) => x.d).map((x) => x.d)).toEqual(["2026-09-01", "2026-10-31 18:00"]);
    expect(dansLaPlage(l, { debut: null, fin: null }, (x) => x.d)).toHaveLength(4);
  });
});

describe("journées historiques (avant la plateforme)", () => {
  const h = (date: string, client: string, lieu: string, cp: string, nom: string, prenom: string, requis = "Dr X") => ({
    date, client, lieu, code_postal: cp, requerant_nom: nom, requerant_prenom: prenom, requis,
  });
  it("ajoutées à l'extraction, regroupées par jour et par ville, sans doublon avec l'export", async () => {
    const { ajouterHistorique, lireExtraction, nbJournees } = await import("./journees");
    const ex = lireExtraction("Client;Date événement;Lieu;Requérant;Requis\nVIABEEZ;12/03/2026;Salle, 35000 Rennes;A B;Dr Y\n");
    const l = ajouterHistorique(ex.journees, [
      h("2026-03-12", "VIABEEZ", "RENNES", "35000", "B", "A"),               // déjà dans l'export : ignorée
      h("2025-11-07", "GROUPAMA", "MOULINS ENGILBERT", "58290", "GAMET", "Euphrasie"),
      h("2025-11-07", "GROUPAMA", "MOULINS ENGILBERT", "58290", "DUSSOLIER", "Nicole"), // même journée, 2e requérant
      h("2025-11-12", "VIABEEZ", "QUIMPER", "29000", "FEILLANT", "Claude"),
    ]);
    expect(l).toHaveLength(4);
    expect(nbJournees(l)).toBe(3);
    const moulins = l.filter((j) => j.lieu.startsWith("MOULINS"));
    expect(moulins.map((j) => j.requerant)).toEqual(["Euphrasie GAMET", "Nicole DUSSOLIER"]);
    expect(moulins[0].groupe).toBe(moulins[1].groupe);
    expect(moulins.every((j) => j.historique && j.confRequerant && j.requis === "Dr X")).toBe(true);
    expect(ajouterHistorique(ex.journees, [])).toBe(ex.journees);
  });
});

describe("expertises des journées historiques", () => {
  it("rattachées par leurs identifiants, sans toucher aux journées de l'export", async () => {
    const { ajouterHistorique, lireExtraction } = await import("./journees");
    const { cleJournee, indexerHistorique, parJournee } = await import("./expertises");
    const e = (id: string, extra: Record<string, unknown> = {}) => ({ id, envoi: "2025-11-07 10:00", date: "", lieu: "", numero: null, requerant: "x", requis: "Dr X", ...extra } as any);
    const expertises = [e("a"), e("b"), e("c"), e("p", { date: "2026-03-12", lieu: "Salle, 35000 Rennes", numero: 1 })];
    const ex = lireExtraction("Client;Date événement;Lieu;Numéro journée;Requérant\nVIABEEZ;12/03/2026;Salle, 35000 Rennes;1;A B\n");
    const l = ajouterHistorique(ex.journees, [
      { date: "2025-11-07", client: "GROUPAMA", lieu: "MOULINS ENGILBERT", code_postal: "58290", requerant_nom: "GAMET", requerant_prenom: "Euphrasie", requis: "Dr X", expertises_ids: ["a", "b"] },
      { date: "2025-11-07", client: "GROUPAMA", lieu: "MOULINS ENGILBERT", code_postal: "58290", requerant_nom: "DUSSOLIER", requerant_prenom: "Nicole", requis: "Dr X", expertises_ids: ["c", "inconnu"] },
    ]);
    const index = indexerHistorique(parJournee(expertises), expertises, l);
    expect(l.map((j) => (index.get(cleJournee(j)) ?? []).map((x) => x.id))).toEqual([["p"], ["a", "b"], ["c"]]);
    expect(cleJournee(l[1])).not.toBe(cleJournee(l[2]));
  });
});
