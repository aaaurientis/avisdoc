// Corrections d'affectation des journées (Admin › Affectations des journées) et propositions de
// correction. Fonctions pures : testées dans correctionsJournees.test.ts.
//
// Une correction donne, pour une journée, ses requérants et ses experts. Les expertises de la
// journée sont alors celles envoyées le jour de la journée par l'un de ces requérants et rendues
// par l'un de ces experts (sans expert choisi : le requérant et le jour suffisent). La correction
// l'emporte sur l'extraction S3 : une expertise rattachée ici quitte la journée où l'export la mettait.

import { cleJournee, type Expertise } from "./expertises";
import type { JourneeDepistage } from "./journees";
import { departementDe } from "./typologies";

/** Une ligne de journees_corrections. */
export interface CorrectionJournee {
  id?: string;
  journee_cle: string;
  date: string;
  client: string;
  lieu: string;
  /** Clés des requérants (e-mail ou nom, en minuscules), comme dans l'extraction des expertises. */
  requerants: string[];
  /** Clés des experts (requis) : e-mail du requis (nouveau format), sinon son nom, en minuscules. */
  requis: string[];
  note?: string | null;
  modifie_par?: string | null;
  updated_at?: string | null;
}

/** Clé d'une personne : sans casse ni espaces autour. */
export const cleP = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();
const jourEnvoi = (e: Expertise) => e.envoi.slice(0, 10);
/**
 * Clé d'un expert : son e-mail quand l'extraction le donne (nouveau format), sinon son nom. C'est la
 * valeur brute de l'extraction : le serveur (rapports de l'espace client) applique la même règle.
 */
export const cleRequis = (e: Pick<Expertise, "requis" | "requisEmail">) => cleP(e.requisEmail || e.requis);

/** Les expertises que désigne une correction (requérant choisi + jour + expert choisi). */
export function expertisesDeLaCorrection(c: Pick<CorrectionJournee, "date" | "requerants" | "requis">, expertises: Expertise[]): Expertise[] {
  const req = new Set(c.requerants.map(cleP));
  const exp = new Set(c.requis.map(cleP));
  if (!req.size) return [];
  return expertises.filter((e) => jourEnvoi(e) === c.date && req.has(cleP(e.requerant)) && (!exp.size || exp.has(cleRequis(e)) || exp.has(cleP(e.requis))));
}

/**
 * L'index des expertises par journée, corrigé. Les corrections les plus récentes passent d'abord :
 * une expertise désignée par deux corrections va à la plus récente. Une correction dont la journée
 * n'est pas dans l'extraction ne change rien. Renvoie aussi les identifiants rattachés par correction.
 */
export function appliquerCorrections(
  index: Map<string, Expertise[]>,
  expertises: Expertise[],
  journees: JourneeDepistage[],
  corrections: CorrectionJournee[],
): { index: Map<string, Expertise[]>; corrigees: Set<string> } {
  const corrigees = new Set<string>();
  if (!corrections.length) return { index, corrigees };
  const cles = new Set(journees.map(cleJournee));
  const triees = [...corrections].filter((c) => cles.has(c.journee_cle)).sort((a, b) => (b.updated_at ?? "").localeCompare(a.updated_at ?? ""));
  if (!triees.length) return { index, corrigees };
  const parCle = new Map<string, Expertise[]>();
  for (const c of triees) {
    const liste = expertisesDeLaCorrection(c, expertises).filter((e) => !corrigees.has(e.id));
    liste.forEach((e) => corrigees.add(e.id));
    parCle.set(c.journee_cle, liste);
  }
  const m = new Map<string, Expertise[]>();
  // Les autres journées perdent les expertises rattachées par correction.
  for (const [k, l] of index) {
    if (parCle.has(k)) continue;
    const reste = l.some((e) => corrigees.has(e.id)) ? l.filter((e) => !corrigees.has(e.id)) : l;
    if (reste.length) m.set(k, reste);
  }
  for (const [k, l] of parCle) if (l.length) m.set(k, l);
  return { index: m, corrigees };
}

/** Marque les expertises rattachées par correction : elles comptent « en journée ». Même tableau si rien ne change. */
export function marquerCorrigees(expertises: Expertise[], corrigees: Set<string>): Expertise[] {
  if (!corrigees.size && !expertises.some((e) => e.corrige)) return expertises;
  return expertises.map((e) => (corrigees.has(e.id) === !!e.corrige ? e : { ...e, corrige: corrigees.has(e.id) }));
}

// ── Propositions de correction ───────────────────────────────────────────────

/** Département comparable : la Corse (2A, 2B, 20) ne fait qu'un, comme dans les codes postaux. */
const dep = (d: string | null | undefined) => {
  const x = (d ?? "").trim().toUpperCase();
  return x === "2A" || x === "2B" ? "20" : x;
};

export interface PersonneProposee {
  cle: string;
  nom: string;
  expertises: number;
}

export interface Proposition {
  j: JourneeDepistage;
  departement: string | null;
  requerants: PersonneProposee[];
  requis: PersonneProposee[];
  /** Les expertises non attribuées que la correction rattacherait. */
  expertises: Expertise[];
  /** Autres journées le même jour dans le département : la proposition est à vérifier. */
  concurrentes: number;
}

/** Seuils : au moins 5 expertises en tout, et 3 par requérant retenu. */
export const MIN_PROPOSITION = 5;
export const MIN_PAR_REQUERANT = 3;

/**
 * Propositions de correction : pour une journée (passée, pas encore corrigée), les expertises non
 * attribuées envoyées le jour de la journée pour des patients du département de la journée (sans
 * département connu : le jour seul), regroupées par requérant. Un requérant est retenu au-delà de
 * MIN_PAR_REQUERANT expertises ; la journée est proposée au-delà de MIN_PROPOSITION expertises.
 * Les experts proposés sont ceux qui ont rendu ces expertises.
 */
export function propositions(
  journees: JourneeDepistage[],
  expertises: Expertise[],
  index: Map<string, Expertise[]>,
  corrections: CorrectionJournee[],
  aujourdhui: string,
): Proposition[] {
  const attribuees = new Set([...index.values()].flat().map((e) => e.id));
  const corrigees = new Set(corrections.map((c) => c.journee_cle));
  const libres = new Map<string, Expertise[]>();
  for (const e of expertises) {
    if (attribuees.has(e.id) || !e.envoi || !e.requerant) continue;
    const k = jourEnvoi(e);
    libres.set(k, [...(libres.get(k) ?? []), e]);
  }
  // Une proposition par journée regroupée (deux créneaux du même regroupement : la première).
  const vues = new Set<string>();
  const candidates = journees
    .filter((j) => j.date && j.date < aujourdhui && !corrigees.has(cleJournee(j)) && libres.has(j.date))
    .filter((j) => {
      const g = j.groupe ? `${j.groupe}|${j.date}` : `j${j.id}`;
      return !vues.has(g) && !!vues.add(g);
    });
  const parJourDep = new Map<string, number>();
  for (const j of candidates) {
    const k = `${j.date}|${dep(departementDe(j.lieu))}`;
    parJourDep.set(k, (parJourDep.get(k) ?? 0) + 1);
  }
  const out: Proposition[] = [];
  for (const j of candidates) {
    const d = departementDe(j.lieu);
    const liste = (libres.get(j.date) ?? []).filter((e) => !d || !e.departementPatient || dep(e.departementPatient) === dep(d));
    const parReq = grouper(liste, (e) => e.requerant, (e) => e.requerant).filter((p) => p.expertises >= MIN_PAR_REQUERANT);
    const retenus = new Set(parReq.map((p) => p.cle));
    const rattachees = liste.filter((e) => retenus.has(cleP(e.requerant)));
    if (rattachees.length < MIN_PROPOSITION) continue;
    out.push({
      j,
      departement: d,
      requerants: parReq,
      requis: grouper(rattachees, (e) => e.requis, cleRequis),
      expertises: rattachees,
      concurrentes: (parJourDep.get(`${j.date}|${dep(d)}`) ?? 1) - 1,
    });
  }
  return out.sort((a, b) => b.expertises.length - a.expertises.length || b.j.date.localeCompare(a.j.date));
}

function grouper(liste: Expertise[], champ: (e: Expertise) => string, cleDe: (e: Expertise) => string): PersonneProposee[] {
  const m = new Map<string, PersonneProposee>();
  for (const e of liste) {
    const nom = champ(e).trim();
    const cle = cleP(cleDe(e));
    if (!cle) continue;
    const p = m.get(cle) ?? { cle, nom, expertises: 0 };
    p.expertises++;
    m.set(cle, p);
  }
  return [...m.values()].sort((a, b) => b.expertises - a.expertises || a.nom.localeCompare(b.nom));
}
