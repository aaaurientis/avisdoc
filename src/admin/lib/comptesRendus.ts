// Comptes rendus individuels : l'activité d'un requérant (le professionnel qui envoie les dossiers)
// ou d'un expert (le requis, dermatologue qui rend les avis), sur une période choisie.
// Fonctions pures : testées dans comptesRendus.test.ts.
//
// Un avis compte à la date de sa journée de dépistage ; hors journée, à sa date d'envoi.

import { cleJournee, delais, issueDe, type Expertise } from "./expertises";
import { blocsJournees, type JourneeDepistage, type Plage } from "./journees";
import type { AvisPatient } from "../../../supabase/functions/_shared/bilan-patients";

export type TypePersonne = "requerant" | "requis";

export const LIBELLES_PERSONNE: Record<TypePersonne, { un: string; des: string }> = {
  requerant: { un: "requérant", des: "requérants" },
  requis: { un: "expert", des: "experts" },
};

/** Clé d'une personne : son nom ou son e-mail, sans casse ni espaces autour. */
export const clePersonne = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();

/** La personne d'un avis, selon le type de compte rendu. */
export const personneDe = (e: Expertise, type: TypePersonne) => (type === "requerant" ? e.requerant : e.requis);

/** Le jour d'un avis : celui de sa journée, sinon celui de son envoi. */
export const jourDeLAvis = (e: Expertise) => (e.date || e.envoi).slice(0, 10);

/** Avis → journée de dépistage, d'après l'index des avis par journée (export et journées historiques). */
export function journeeDesAvis(journees: JourneeDepistage[], index: Map<string, Expertise[]>): Map<string, JourneeDepistage> {
  const m = new Map<string, JourneeDepistage>();
  for (const j of journees) for (const e of index.get(cleJournee(j)) ?? []) if (!m.has(e.id)) m.set(e.id, j);
  return m;
}

export interface FiltreCompteRendu {
  type: TypePersonne;
  /** Clé de la personne (voir clePersonne). */
  cle: string;
  plage: Plage;
  /** Restreint aux journées de ce client (les avis hors journée sont alors exclus). */
  client?: string | null;
}

/** Les avis d'une personne sur la période (dédupliqués). */
export function avisDuCompteRendu(expertises: Expertise[], f: FiltreCompteRendu, journeeDe: Map<string, JourneeDepistage>): Expertise[] {
  const vus = new Set<string>();
  return expertises.filter((e) => {
    if (vus.has(e.id) || clePersonne(personneDe(e, f.type)) !== f.cle) return false;
    const jour = journeeDe.get(e.id)?.date ?? jourDeLAvis(e);
    if (f.plage.debut && (!jour || jour < f.plage.debut)) return false;
    if (f.plage.fin && (!jour || jour > f.plage.fin)) return false;
    if (f.client && journeeDe.get(e.id)?.client !== f.client) return false;
    vus.add(e.id);
    return true;
  });
}

const clePatient = (e: Expertise) => e.patientId || `dossier:${e.id}`;

/** Une personne de la liste de choix : ses volumes sur la période. */
export interface LignePersonne {
  cle: string;
  /** Le nom tel qu'il figure dans les avis (e-mail pour les requérants du nouveau format). */
  nom: string;
  avis: number;
  patients: number;
  /** Journées réalisées (regroupées : même client, même ville, même jour = une journée). */
  journees: number;
  horsJournee: number;
  dernier: string;
}

/** Les personnes qui ont au moins un avis sur la période, les plus actives d'abord. */
export function personnes(expertises: Expertise[], type: TypePersonne, plage: Plage, journeeDe: Map<string, JourneeDepistage>, client?: string | null): LignePersonne[] {
  const groupes = new Map<string, { nom: string; avis: Expertise[] }>();
  for (const e of expertises) {
    const cle = clePersonne(personneDe(e, type));
    if (!cle) continue;
    const g = groupes.get(cle) ?? { nom: personneDe(e, type).trim(), avis: [] };
    g.avis.push(e);
    groupes.set(cle, g);
  }
  const out: LignePersonne[] = [];
  for (const [cle, g] of groupes) {
    const avis = avisDuCompteRendu(g.avis, { type, cle, plage, client }, journeeDe);
    if (!avis.length) continue;
    const js = [...new Map(avis.map((e) => journeeDe.get(e.id)).filter((j): j is JourneeDepistage => !!j).map((j) => [j.id, j])).values()];
    out.push({
      cle,
      nom: g.nom,
      avis: avis.length,
      patients: patientsParGroupe(regrouper(avis, journeeDe)),
      journees: blocsJournees(js).length,
      horsJournee: avis.filter((e) => !journeeDe.has(e.id)).length,
      dernier: avis.reduce((d, e) => (jourDeLAvis(e) > d ? jourDeLAvis(e) : d), ""),
    });
  }
  return out.sort((a, b) => b.avis - a.avis || a.nom.localeCompare(b.nom));
}

/** Les avis rangés : par journée, puis hors journée par mois. */
export interface Regroupement {
  journees: { j: JourneeDepistage; avis: Expertise[] }[];
  horsJournee: { mois: string; avis: Expertise[] }[];
}

export function regrouper(avis: Expertise[], journeeDe: Map<string, JourneeDepistage>): Regroupement {
  const parJournee = new Map<string, { j: JourneeDepistage; avis: Expertise[] }>();
  const parMois = new Map<string, Expertise[]>();
  for (const e of avis) {
    const j = journeeDe.get(e.id);
    if (j) {
      // Deux créneaux d'un même lieu le même jour partagent leurs avis : rangés sous la même clé.
      const k = cleJournee(j);
      const g = parJournee.get(k) ?? { j, avis: [] };
      g.avis.push(e);
      parJournee.set(k, g);
    } else {
      const m = jourDeLAvis(e).slice(0, 7) || "(sans date)";
      parMois.set(m, [...(parMois.get(m) ?? []), e]);
    }
  }
  return {
    journees: [...parJournee.values()].sort((a, b) => a.j.date.localeCompare(b.j.date) || a.j.lieu.localeCompare(b.j.lieu)),
    horsJournee: [...parMois.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([mois, l]) => ({ mois, avis: l })),
  };
}

/** Les groupes d'avis où un patient n'est compté qu'une fois : chaque journée, chaque mois hors journée. */
export const groupesPatients = (r: Regroupement): Expertise[][] => [...r.journees.map((x) => x.avis), ...r.horsJournee.map((x) => x.avis)];

/** Patients vus : distincts dans chaque groupe, additionnés d'un groupe à l'autre. */
export const patientsParGroupe = (r: Regroupement) => groupesPatients(r).reduce((s, l) => s + new Set(l.map(clePatient)).size, 0);

/** Un avis vu par le bilan des patients (orientation, sexe, âge, requérant). */
export function versAvisPatient(e: Expertise): AvisPatient {
  const i = issueDe(e);
  return {
    patient: clePatient(e),
    issue: i === "non-indispensable" ? "non" : i,
    sexe: e.sexe ?? "",
    age: e.anneeNaissance ? Number(e.envoi.slice(0, 4)) - e.anneeNaissance : null,
    requerant: e.requerant,
  };
}

/** Le tableau du compte rendu : un client (ou « Hors journée »), puis ses journées (ou ses mois). */
export interface BlocClient {
  /** Nom du client ; null : avis hors journée. */
  client: string | null;
  /** Journées réalisées pour ce client (regroupées). */
  nbJournees: number;
  lignes: { cle: string; date: string; lieu: string; avis: Expertise[] }[];
}

export function blocsParClient(r: Regroupement): BlocClient[] {
  const parClient = new Map<string, { j: JourneeDepistage; avis: Expertise[] }[]>();
  for (const x of r.journees) parClient.set(x.j.client, [...(parClient.get(x.j.client) ?? []), x]);
  const blocs: BlocClient[] = [...parClient.entries()]
    .map(([client, l]) => ({
      client,
      nbJournees: blocsJournees(l.map((x) => x.j)).length,
      lignes: l.map((x) => ({ cle: cleJournee(x.j), date: x.j.date, lieu: x.j.lieu, avis: x.avis })),
    }))
    // Les clients les plus suivis d'abord.
    .sort((a, b) => b.nbJournees - a.nbJournees || (a.client ?? "").localeCompare(b.client ?? ""));
  if (r.horsJournee.length) blocs.push({ client: null, nbJournees: 0, lignes: r.horsJournee.map((x) => ({ cle: `m${x.mois}`, date: x.mois, lieu: "", avis: x.avis })) });
  return blocs;
}

/** Valeur la plus fréquente (ex. la profession d'un requérant). */
export function plusFrequent(valeurs: string[]): string {
  const n = new Map<string, number>();
  for (const v of valeurs.map((x) => x.trim()).filter(Boolean)) n.set(v, (n.get(v) ?? 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? "";
}

/** Délai de réponse : médiane (heures) et part rendue en 96 h, sur les avis dont le délai est mesuré. */
export function delaiReponse(avis: Expertise[]): { mesures: number; medianeH: number | null; sous96h: number } {
  const d = delais(avis);
  return { mesures: d.mesures, medianeH: d.mediane, sous96h: d.sous96h };
}
