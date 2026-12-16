// Réglages des e-mails automatiques : table admin_mails_reglages (migration 0110).
// Table absente ou erreur à la lecture : aucun réglage (chaque fonction garde son comportement).
// Mode démo : gardés en mémoire le temps de la session.
import { supabaseAdmin } from "./supabaseAdmin";
import { ADMIN_BACKEND } from "../lib/config";
import type { ReglageMail } from "../lib/mailsAuto";

const COLONNES = "cle, actif, destinataires, modifie_par, updated_at";
let demo: ReglageMail[] = [];

export async function listerReglagesMails(): Promise<{ reglages: ReglageMail[]; tableAbsente: boolean }> {
  if (ADMIN_BACKEND !== "supabase") return { reglages: demo, tableAbsente: false };
  const { data, error } = await supabaseAdmin.from("admin_mails_reglages").select(COLONNES);
  if (error) return { reglages: [], tableAbsente: /does not exist|admin_mails_reglages|schema cache/i.test(error.message) };
  return { reglages: (data ?? []) as ReglageMail[], tableAbsente: false };
}

export async function enregistrerReglageMail(r: ReglageMail): Promise<ReglageMail> {
  const ligne = { cle: r.cle, actif: r.actif, destinataires: r.destinataires, modifie_par: r.modifie_par ?? null, updated_at: new Date().toISOString() };
  if (ADMIN_BACKEND !== "supabase") {
    demo = [ligne, ...demo.filter((x) => x.cle !== r.cle)];
    return ligne;
  }
  const { data, error } = await supabaseAdmin.from("admin_mails_reglages").upsert(ligne, { onConflict: "cle" }).select(COLONNES).single();
  if (error) {
    throw new Error(
      /does not exist|admin_mails_reglages|schema cache/i.test(error.message)
        ? "La table admin_mails_reglages n'existe pas encore : jouer la migration 0110 dans le SQL Editor de Supabase."
        : error.message,
    );
  }
  return data as ReglageMail;
}
