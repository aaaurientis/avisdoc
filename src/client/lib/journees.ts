// Journées du client connecté, fiche logistique et logo — fonction client-journees.
import { supabase } from "./supabase";
import type { Fiche } from "../../../supabase/functions/_shared/fiche-logistique";

export interface StatsJournee {
  avis: number;
  resultats: { nonIndispensable: number; consultation: number; exerese: number } | null;
  delaiMedianH: number | null;
}

export interface JourneeClient {
  cle: string;
  date: string;
  lieu: string;
  salle: string;
  acces: string;
  contact: string;
  creneaux: number;
  passee: boolean;
  /** Journée tenue avant la plateforme, recomposée à partir de ses expertises. */
  historique?: boolean;
  fiche: Fiche | null;
  ficheMajLe: string | null;
  stats: StatsJournee | null;
}

export interface ListeJournees {
  journees: JourneeClient[];
  aujourdhui?: string;
  erreur?: string;
  erreurStats?: string;
  /** Moyenne AvisDoc (toutes les journées de la plateforme), en référence. */
  moyenne?: Moyenne | null;
}

async function appeler<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke("client-journees", { body });
  if (error) {
    let msg = error.message;
    try {
      const ctx = (error as { context?: Response }).context;
      if (ctx) msg = ((await ctx.json()) as { error?: string }).error ?? msg;
    } catch {
      /* message générique */
    }
    throw new Error(msg);
  }
  return data as T;
}

let enCours: Promise<ListeJournees> | null = null;

/** Prévenu à chaque liste chargée (ex. le compteur de fiches à remplir de la navigation). */
const abonnes = new Set<(d: ListeJournees) => void>();
export function suivreJournees(fn: (d: ListeJournees) => void): () => void {
  abonnes.add(fn);
  return () => abonnes.delete(fn);
}

export const journeesRepo = {
  /** Partagée entre les pages (Journées, E-mails) le temps de la session. */
  liste(forcer = false): Promise<ListeJournees> {
    if (forcer || !enCours) {
      enCours = appeler<ListeJournees>({ action: "liste" }).then((d) => {
        abonnes.forEach((fn) => fn(d));
        return d;
      });
      enCours.catch(() => {
        enCours = null;
      });
    }
    return enCours;
  },
  async enregistrerFiche(cle: string, fiche: Fiche): Promise<Fiche> {
    const r = await appeler<{ fiche: Fiche }>({ action: "fiche", cle, fiche });
    enCours = null;
    return r.fiche;
  },
  async logo(): Promise<string | null> {
    return (await appeler<{ url: string | null }>({ action: "logo" })).url;
  },
};

import type { BilanPatients } from "../../../supabase/functions/_shared/bilan-patients";

export interface Moyenne { renseignes: number; pConsultation: number; pExerese: number; pOrientation: number }

export interface BilanPeriode {
  du: string;
  au: string;
  /** `patients`, `suivi` : absents avant le déploiement du serveur. */
  journees: {
    date: string;
    lieu: string;
    avis: number;
    patients?: number;
    suivi?: SuiviLigne;
  }[];
  avis: number;
  /** Patients vus (dédupliqués sur chaque journée) ; absent avant le déploiement du serveur. */
  patients?: number;
  resultats: { renseignes: number; nonIndispensable: number; consultation: number; exerese: number } | null;
  delais: { mesures: number; medianeH: number; sous24h: number; sous48h: number; sous96h: number } | null;
  /** Orientation et profil des patients ; null sous le seuil, absent avant le déploiement du serveur. */
  bilanPatients?: BilanPatients | null;
  /** Requérants distincts ; absent avant le déploiement du serveur. */
  requerantsMobilises?: number;
  /** Journées groupées par requérant anonymisé (« Requérant 1 »…) ; absent avant le déploiement. */
  requerants?: { libelle: string; patients: number; suivi: SuiviLigne; journees: { date: string; lieu: string; patients: number; suivi: SuiviLigne }[] }[];
}

/** Suivi d'une ligne du bilan ; null sous le seuil de l'AIPD. */
type SuiviLigne = { orientes: number; renseignes: number } | null;

/** Bilan agrégé d'une période (bornes incluses, vides = sans borne). */
export async function bilanPeriode(du: string, au: string): Promise<{ client: string; bilan: BilanPeriode; moyenne: Moyenne | null }> {
  return appeler({ action: "bilan", du, au });
}
