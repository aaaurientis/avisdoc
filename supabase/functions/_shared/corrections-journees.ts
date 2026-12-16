// Corrections d'affectation des journées (Hub › Admin › Affectations des journées), appliquées aux
// rapports calculés côté serveur (espace client). Même règle que le Hub (src/admin/lib/correctionsJournees.ts) :
// les expertises d'une journée corrigée sont celles envoyées le jour de la journée par l'un de ses
// requérants et rendues par l'un de ses experts (sans expert choisi : le requérant et le jour suffisent).
// La correction l'emporte sur l'extraction : une expertise rattachée quitte la journée où l'export la mettait.
// Une expertise désignée par deux corrections va à la plus récente.
//
// Module pur, sans Deno : testé par vitest (src/client/lib/correctionsServeur.test.ts).

/** Ligne de journees_corrections (migration 0109) : les colonnes lues par le serveur. */
export interface LigneCorrection {
  journee_cle: string;
  date: string;
  client: string;
  lieu: string;
  requerants: string[] | null;
  requis: string[] | null;
  updated_at?: string | null;
}

/** Ce qu'il faut savoir d'une expertise pour appliquer la règle. */
export interface AvisCorrigeable {
  id: string;
  /** Jour d'envoi, AAAA-MM-JJ. */
  jour: string;
  /** Valeurs brutes de l'extraction (e-mail ou nom). */
  requerant: string;
  requis: string;
}

/** Une correction appliquée : sa journée et les avis qu'elle lui donne. */
export interface CorrectionAppliquee<T> {
  date: string;
  client: string;
  lieu: string;
  /** Numéro de la journée dans l'export ; null pour une journée historique recomposée. */
  numero: number | null;
  avis: T[];
}

export interface Corrections<T> {
  appliquees: CorrectionAppliquee<T>[];
  /** Identifiants des expertises rattachées par correction : elles quittent les autres journées. */
  reclamees: Set<string>;
}

export const AUCUNE_CORRECTION: Corrections<never> = { appliquees: [], reclamees: new Set() };

const cleP = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();

/** Lieu comparable entre le Hub et le serveur : sans accents, casse ni ponctuation. */
export const lieuComparable = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Numéro de journée d'une clé du Hub (`date|lieu|numéro`) ; null pour une journée historique (`h|…`). */
export function numeroDeCle(cle: string): number | null {
  if (cle.startsWith("h|")) return null;
  const n = cle.split("|").pop() ?? "";
  return n !== "" && Number.isFinite(Number(n)) ? Number(n) : null;
}

/** Applique les corrections à toutes les expertises de l'extraction. */
export function appliquerCorrections<T extends AvisCorrigeable>(tous: T[], lignes: LigneCorrection[]): Corrections<T> {
  const reclamees = new Set<string>();
  if (!lignes.length) return { appliquees: [], reclamees };
  const parJour = new Map<string, T[]>();
  for (const a of tous) if (a.id && a.jour) parJour.set(a.jour, [...(parJour.get(a.jour) ?? []), a]);
  const triees = [...lignes].sort((a, b) => (b.updated_at ?? "").localeCompare(a.updated_at ?? ""));
  const appliquees: CorrectionAppliquee<T>[] = [];
  for (const c of triees) {
    const req = new Set((c.requerants ?? []).map(cleP).filter(Boolean));
    const exp = new Set((c.requis ?? []).map(cleP).filter(Boolean));
    if (!req.size) continue;
    const avis = (parJour.get(c.date) ?? []).filter(
      (a) => !reclamees.has(a.id) && req.has(cleP(a.requerant)) && (!exp.size || exp.has(cleP(a.requis))),
    );
    avis.forEach((a) => reclamees.add(a.id));
    appliquees.push({ date: c.date, client: c.client ?? "", lieu: c.lieu ?? "", numero: numeroDeCle(c.journee_cle), avis });
  }
  return { appliquees, reclamees };
}
