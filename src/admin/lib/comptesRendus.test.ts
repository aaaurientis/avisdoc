import { describe, expect, it } from "vitest";
import { cleJournee, type Expertise } from "./expertises";
import type { JourneeDepistage } from "./journees";
import { avisDuCompteRendu, blocsParClient, journeeDesAvis, patientsParGroupe, personnes, regrouper } from "./comptesRendus";

const exp = (id: string, p: Partial<Expertise> = {}): Expertise => ({
  id, envoi: "2026-04-10 10:00", affectation: "", reponse: "", delaiH: null, requerant: "", profession: "", requis: "",
  recommandation: "", delaiRecoJours: null, urgent: false, statut: "", date: "", lieu: "", numero: null, ...p,
});
const journee = (id: number, client: string, date: string, lieu: string, numero: number): JourneeDepistage =>
  ({ id, client, date, lieu, numero, devis: "D1", commandees: null, requerant: "Alice MARTIN", requis: "Dr Paul DURAND" }) as JourneeDepistage;

const j1 = journee(1, "ACME", "2026-03-12", "Rennes", 1);
const j2 = journee(2, "ACME", "2026-05-20", "Brest", 2);
const j3 = journee(3, "BETA", "2026-06-02", "Nantes", 1);
const enJ = (id: string, j: JourneeDepistage, p: Partial<Expertise> = {}) => exp(id, { date: j.date, lieu: j.lieu, numero: j.numero, requerant: "alice@ex.fr", requis: "Dr Paul DURAND", ...p });
const liste = [
  enJ("a", j1, { patientId: "P1" }),
  enJ("b", j1, { patientId: "P1", recommandation: "Exérèse" }),
  enJ("c", j2, { patientId: "P2", requis: "Dr Zoé ROY" }),
  enJ("d", j3, { patientId: "P3", requerant: "bob@ex.fr" }),
  exp("e", { envoi: "2026-04-02 09:00", requerant: "Alice@ex.fr ", requis: "Dr Paul DURAND", patientId: "P1" }),
  exp("f", { envoi: "2026-04-25 09:00", requerant: "alice@ex.fr", requis: "Dr Paul DURAND", patientId: "P1" }),
];
const index = new Map<string, Expertise[]>([
  [cleJournee(j1), liste.slice(0, 2)],
  [cleJournee(j2), [liste[2]]],
  [cleJournee(j3), [liste[3]]],
]);
const journeeDe = journeeDesAvis([j1, j2, j3], index);
const tout = { debut: null, fin: null };

describe("comptes rendus individuels", () => {
  it("retrouve les avis d'un requérant, sans casse ni espaces, journées et hors journée", () => {
    const avis = avisDuCompteRendu(liste, { type: "requerant", cle: "alice@ex.fr", plage: tout }, journeeDe);
    expect(avis.map((e) => e.id)).toEqual(["a", "b", "c", "e", "f"]);
  });
  it("filtre la période sur la date de la journée, sinon sur la date d'envoi", () => {
    const avis = avisDuCompteRendu(liste, { type: "requerant", cle: "alice@ex.fr", plage: { debut: "2026-04-01", fin: "2026-05-31" } }, journeeDe);
    expect(avis.map((e) => e.id)).toEqual(["c", "e", "f"]);
  });
  it("restreint à un client : les avis hors journée sortent", () => {
    const avis = avisDuCompteRendu(liste, { type: "requis", cle: "dr paul durand", plage: tout, client: "BETA" }, journeeDe);
    expect(avis.map((e) => e.id)).toEqual(["d"]);
  });
  it("compte un patient une fois par journée et une fois par mois hors journée", () => {
    const avis = avisDuCompteRendu(liste, { type: "requerant", cle: "alice@ex.fr", plage: tout }, journeeDe);
    const r = regrouper(avis, journeeDe);
    expect(r.journees.map((g) => g.avis.length)).toEqual([2, 1]);
    expect(r.horsJournee.map((g) => g.mois)).toEqual(["2026-04"]);
    expect(patientsParGroupe(r)).toBe(3); // P1 (j1) + P2 (j2) + P1 (avril, hors journée)
  });
  it("range le tableau par client, puis hors journée en dernier", () => {
    const avis = avisDuCompteRendu(liste, { type: "requis", cle: "dr paul durand", plage: tout }, journeeDe);
    const blocs = blocsParClient(regrouper(avis, journeeDe));
    expect(blocs.map((b) => [b.client, b.nbJournees, b.lignes.length])).toEqual([
      ["ACME", 1, 1],
      ["BETA", 1, 1],
      [null, 0, 1],
    ]);
  });
  it("liste les experts actifs sur la période, les plus actifs d'abord", () => {
    const l = personnes(liste, "requis", tout, journeeDe);
    expect(l.map((p) => [p.nom, p.avis, p.journees, p.horsJournee])).toEqual([
      ["Dr Paul DURAND", 5, 2, 2],
      ["Dr Zoé ROY", 1, 1, 0],
    ]);
    expect(personnes(liste, "requis", { debut: "2026-06-01", fin: null }, journeeDe).map((p) => p.nom)).toEqual(["Dr Paul DURAND"]);
  });
});
