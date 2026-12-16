import { describe, expect, it } from "vitest";
import { cleJournee, enJournee, parJournee, type Expertise } from "./expertises";
import type { JourneeDepistage } from "./journees";
import { appliquerCorrections, cleRequis, expertisesDeLaCorrection, marquerCorrigees, propositions, type CorrectionJournee } from "./correctionsJournees";

const exp = (id: string, p: Partial<Expertise> = {}): Expertise => ({
  id, envoi: "2026-05-20 10:00", affectation: "", reponse: "", delaiH: null, requerant: "", profession: "", requis: "",
  recommandation: "", delaiRecoJours: null, urgent: false, statut: "", date: "", lieu: "", numero: null, ...p,
});
const journee = (id: number, date: string, lieu: string, numero: number, client = "ACME"): JourneeDepistage =>
  ({ id, client, date, lieu, numero, devis: "D1", commandees: null, requerant: "", requis: "" }) as JourneeDepistage;

const jA = journee(1, "2026-05-20", "Salle A, 35000 Rennes", 1);
const jB = journee(2, "2026-05-20", "Salle B, 29200 Brest", 1, "BETA");
const liste = [
  // Rangée par l'export dans la journée B, mais envoyée par Alice, venue à Rennes.
  exp("a", { requerant: "alice@ex.fr", requis: "Dr Paul", date: jB.date, lieu: jB.lieu, numero: 1 }),
  exp("b", { requerant: "Alice@ex.fr", requis: "Dr Paul" }),
  exp("c", { requerant: "alice@ex.fr", requis: "Dr Zoé" }),
  exp("d", { requerant: "bob@ex.fr", requis: "Dr Paul" }),
  exp("e", { requerant: "alice@ex.fr", requis: "Dr Paul", envoi: "2026-05-21 09:00" }),
];
const correction = (p: Partial<CorrectionJournee> = {}): CorrectionJournee => ({
  journee_cle: cleJournee(jA), date: jA.date, client: jA.client, lieu: jA.lieu, requerants: ["alice@ex.fr"], requis: ["dr paul"], updated_at: "2026-12-01", ...p,
});

describe("corrections d'affectation", () => {
  it("rattache les expertises du requérant, du jour et de l'expert choisis", () => {
    expect(expertisesDeLaCorrection(correction(), liste).map((e) => e.id)).toEqual(["a", "b"]);
    expect(expertisesDeLaCorrection(correction({ requis: [] }), liste).map((e) => e.id)).toEqual(["a", "b", "c"]);
    expect(expertisesDeLaCorrection(correction({ requerants: [] }), liste)).toEqual([]);
  });
  it("nouveau format : l'expert est désigné par son e-mail, comme côté serveur", () => {
    const f = exp("f", { requerant: "alice@ex.fr", requis: "Dr Paul", requisEmail: "paul@derm.fr" });
    expect(cleRequis(f)).toBe("paul@derm.fr");
    expect(expertisesDeLaCorrection(correction({ requis: ["paul@derm.fr"] }), [...liste, f]).map((e) => e.id)).toEqual(["f"]);
    // Correction enregistrée avec le nom : toujours comprise.
    expect(expertisesDeLaCorrection(correction(), [f]).map((e) => e.id)).toEqual(["f"]);
  });
  it("l'emporte sur l'export : l'expertise quitte l'autre journée", () => {
    const { index, corrigees } = appliquerCorrections(parJournee(liste), liste, [jA, jB], [correction()]);
    expect(index.get(cleJournee(jA))?.map((e) => e.id)).toEqual(["a", "b"]);
    expect(index.has(cleJournee(jB))).toBe(false);
    expect([...corrigees]).toEqual(["a", "b"]);
    expect(marquerCorrigees(liste, corrigees).map(enJournee)).toEqual([true, true, false, false, false]);
  });
  it("donne une expertise disputée à la correction la plus récente, ignore une journée absente", () => {
    const autre = correction({ journee_cle: cleJournee(jB), lieu: jB.lieu, requis: [], updated_at: "2026-12-05" });
    const absente = correction({ journee_cle: "absente", requerants: ["bob@ex.fr"], requis: [] });
    const { index } = appliquerCorrections(parJournee(liste), liste, [jA, jB], [correction(), autre, absente]);
    expect(index.get(cleJournee(jB))?.map((e) => e.id)).toEqual(["a", "b", "c"]);
    expect(index.has(cleJournee(jA))).toBe(false);
  });
});

describe("propositions de correction", () => {
  const libres = [
    ...Array.from({ length: 4 }, (_, i) => exp(`r${i}`, { requerant: "alice@ex.fr", requis: "Dr Paul", departementPatient: "35" })),
    ...Array.from({ length: 3 }, (_, i) => exp(`s${i}`, { requerant: "carl@ex.fr", requis: "Dr Zoé", departementPatient: "35" })),
    exp("x1", { requerant: "dan@ex.fr", requis: "Dr Paul", departementPatient: "35" }), // un seul dossier : écarté
    ...Array.from({ length: 6 }, (_, i) => exp(`t${i}`, { requerant: "eve@ex.fr", requis: "Dr Paul", departementPatient: "29" })),
  ];
  it("propose les requérants et experts des expertises non attribuées du jour, dans le département", () => {
    const p = propositions([jA, jB], libres, new Map(), [], "2026-12-16");
    const rennes = p.find((x) => x.j === jA)!;
    expect(rennes.requerants.map((r) => [r.cle, r.expertises])).toEqual([["alice@ex.fr", 4], ["carl@ex.fr", 3]]);
    expect(rennes.requis.map((r) => r.nom)).toEqual(["Dr Paul", "Dr Zoé"]);
    expect(rennes.expertises).toHaveLength(7);
    expect(p.find((x) => x.j === jB)?.requerants.map((r) => r.cle)).toEqual(["eve@ex.fr"]);
  });
  it("ne propose rien pour une journée corrigée, à venir, ou sous le seuil", () => {
    expect(propositions([jA], libres, new Map(), [correction()], "2026-12-16")).toEqual([]);
    expect(propositions([jA], libres, new Map(), [], "2026-05-01")).toEqual([]);
    expect(propositions([jA], libres.slice(0, 4), new Map(), [], "2026-12-16")).toEqual([]);
  });
});
