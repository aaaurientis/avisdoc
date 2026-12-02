// Fichier RPPS des dermatologues (France entière, géolocalisé) : migration 0106, Edge Function
// rpps-dermatologues. Lecture par la RLS (équipe AvisDoc) ; chargement par département.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { supabaseAdmin as sb } from "./supabaseAdmin";
import { messageErreurFonction } from "../lib/erreurFonction";
import { DEPARTEMENTS } from "../../../supabase/functions/_shared/reseau-rpps";

export interface LieuDermato {
  rpps: string;
  departement: string;
  civilite: string | null;
  nom: string;
  prenom: string;
  raison_sociale: string | null;
  adresse: string | null;
  code_postal: string | null;
  commune: string | null;
  telephone: string | null;
  mode_exercice: string | null;
  lat: number | null;
  lng: number | null;
}

/** Départements déjà chargés. */
export async function departementsCharges(): Promise<Map<string, { dermatologues: number; maj_le: string; extrait_le: string | null }>> {
  const { data, error } = await sb.from("admin_rpps_dermatologues_deps").select("departement, dermatologues, maj_le, extrait_le");
  if (error) return new Map();
  return new Map((data ?? []).map((d: any) => [d.departement, d]));
}

/** Charge (ou recharge) un département depuis l'extraction RPPS. */
export async function chargerDepartement(code: string): Promise<number> {
  const { data, error } = await sb.functions.invoke("rpps-dermatologues", { body: { action: "departement", code } });
  if (error) throw new Error(await messageErreurFonction(error));
  return (data as { dermatologues?: number })?.dermatologues ?? 0;
}

/** Met à jour tous les départements, un par un. Renvoie le nombre de départements en erreur. */
export async function mettreAJourFrance(suivre: (message: string) => void, seulementManquants = false): Promise<number> {
  const charges = seulementManquants ? await departementsCharges() : new Map();
  const codes = Object.keys(DEPARTEMENTS).filter((d) => !charges.has(d));
  let erreurs = 0;
  for (const [i, d] of codes.entries()) {
    suivre(`Fichier RPPS : ${DEPARTEMENTS[d]} (${i + 1}/${codes.length})…`);
    try {
      await chargerDepartement(d);
    } catch {
      erreurs++;
    }
  }
  return erreurs;
}

/** Tous les lieux d'exercice (pages de 1 000). */
export async function tousLesLieux(): Promise<LieuDermato[]> {
  const out: LieuDermato[] = [];
  for (let de = 0; de < 50_000; de += 1000) {
    const { data, error } = await sb
      .from("admin_rpps_dermatologues")
      .select("rpps, departement, civilite, nom, prenom, raison_sociale, adresse, code_postal, commune, telephone, mode_exercice, lat, lng")
      .order("rpps")
      .order("cle")
      .range(de, de + 999);
    if (error) throw new Error(/relation|does not exist|schema cache/i.test(error.message) ? "Migration 0106 (fichier RPPS des dermatologues) à exécuter." : error.message);
    out.push(...((data ?? []) as LieuDermato[]));
    if (!data || data.length < 1000) break;
  }
  return out;
}

export const NB_DEPARTEMENTS = Object.keys(DEPARTEMENTS).length;
