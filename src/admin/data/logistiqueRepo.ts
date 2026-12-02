// Fiches logistiques des journées (table admin_journee_logistique, migration 0104).
// Remplies par le client sur client.avisdoc.fr ; AvisDoc les complète ici (IDEL) ou les remplit
// à sa place. Petite table : chargée une fois, gardée en mémoire.
import { useEffect, useState } from "react";
import { supabaseAdmin as sb } from "./supabaseAdmin";
import { ADMIN_BACKEND } from "../lib/config";
import { champsFiges, cleJournee, nettoyerFiche, type Fiche } from "../../../supabase/functions/_shared/fiche-logistique";
import type { JourneeDepistage } from "../lib/journees";

export interface FicheEnregistree {
  cle: string;
  fiche: Fiche;
  majPar: string | null;
  majLe: string;
}

export const cleDe = (j: Pick<JourneeDepistage, "date" | "client" | "lieu">) => cleJournee(j.date, j.client, j.lieu);

let cache: Map<string, FicheEnregistree> | null = null;
let enCours: Promise<Map<string, FicheEnregistree>> | null = null;
const abonnes = new Set<(m: Map<string, FicheEnregistree>) => void>();

async function charger(): Promise<Map<string, FicheEnregistree>> {
  if (ADMIN_BACKEND !== "supabase") return new Map();
  const { data, error } = await sb.from("admin_journee_logistique").select("cle, fiche, maj_par, maj_le");
  if (error) {
    // Migration 0103 pas encore passée : pas de fiche, sans bloquer l'écran.
    console.warn("Fiches logistiques indisponibles :", error.message);
    return new Map();
  }
  return new Map(
    (data ?? []).map((r: { cle: string; fiche: Fiche; maj_par: string | null; maj_le: string }) => [
      r.cle,
      { cle: r.cle, fiche: r.fiche ?? {}, majPar: r.maj_par, majLe: r.maj_le },
    ]),
  );
}

export function useFichesLogistiques(): Map<string, FicheEnregistree> {
  const [m, setM] = useState<Map<string, FicheEnregistree>>(cache ?? new Map());
  useEffect(() => {
    abonnes.add(setM);
    if (!cache) {
      enCours ??= charger();
      void enCours.then((r) => {
        cache = r;
        abonnes.forEach((f) => f(r));
      });
    }
    return () => {
      abonnes.delete(setM);
    };
  }, []);
  return m;
}

/** Enregistre la fiche d'une journée (AvisDoc : tous les champs, IDEL compris). */
export async function enregistrerFiche(j: JourneeDepistage, fiche: Fiche, par: string, clientId: string | null = null): Promise<void> {
  const cle = cleDe(j);
  // Entreprise et date : celles de la fiche si le client l'a remplie (nom de l'espace), sinon de l'extraction.
  const figes = champsFiges(String(fiche.entreprise || j.client), j.date);
  const propre = { ...nettoyerFiche(fiche, {}, true), ...figes };
  const maj_le = new Date().toISOString();
  const { error } = await sb.from("admin_journee_logistique").upsert({
    cle, date: j.date, lieu: j.lieu, fiche: propre, maj_par: par, maj_le,
    ...(clientId ? { client_id: clientId } : {}),
  });
  if (error) throw error;
  const n = new Map(cache ?? []);
  n.set(cle, { cle, fiche: propre, majPar: par, majLe: maj_le });
  cache = n;
  abonnes.forEach((f) => f(n));
}
