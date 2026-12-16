// Corrections d'affectation des journées : table journees_corrections (migration 0109).
// Table absente ou erreur à la lecture : aucune correction (les journées s'affichent comme l'extraction).
// Mode démo : gardées en mémoire le temps de la session.
import { supabaseAdmin } from "./supabaseAdmin";
import { ADMIN_BACKEND } from "../lib/config";
import type { CorrectionJournee } from "../lib/correctionsJournees";

const COLONNES = "id, journee_cle, date, client, lieu, requerants, requis, note, modifie_par, updated_at";
let demo: CorrectionJournee[] = [];

export async function listerCorrections(): Promise<CorrectionJournee[]> {
  if (ADMIN_BACKEND !== "supabase") return demo;
  const { data, error } = await supabaseAdmin.from("journees_corrections").select(COLONNES).order("date", { ascending: false });
  if (error) return [];
  return (data ?? []) as unknown as CorrectionJournee[];
}

/** Crée ou remplace la correction d'une journée (une par journée). */
export async function enregistrerCorrection(c: CorrectionJournee): Promise<CorrectionJournee> {
  const ligne = {
    journee_cle: c.journee_cle,
    date: c.date,
    client: c.client,
    lieu: c.lieu,
    requerants: c.requerants,
    requis: c.requis,
    note: c.note ?? null,
    modifie_par: c.modifie_par ?? null,
    updated_at: new Date().toISOString(),
  };
  if (ADMIN_BACKEND !== "supabase") {
    const n = { ...ligne, id: c.id ?? crypto.randomUUID() };
    demo = [n, ...demo.filter((x) => x.journee_cle !== c.journee_cle)];
    return n;
  }
  const { data, error } = await supabaseAdmin.from("journees_corrections").upsert(ligne, { onConflict: "journee_cle" }).select(COLONNES).single();
  if (error) {
    throw new Error(
      /relation .* does not exist|journees_corrections/i.test(error.message)
        ? "La table journees_corrections n'existe pas encore : jouer la migration 0109 dans le SQL Editor de Supabase."
        : error.message,
    );
  }
  return data as unknown as CorrectionJournee;
}

export async function supprimerCorrection(journeeCle: string): Promise<void> {
  if (ADMIN_BACKEND !== "supabase") {
    demo = demo.filter((x) => x.journee_cle !== journeeCle);
    return;
  }
  const { error } = await supabaseAdmin.from("journees_corrections").delete().eq("journee_cle", journeeCle);
  if (error) throw new Error(error.message);
}
