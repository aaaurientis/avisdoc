// Edge Function planifiée (chaque soir, ~19 h) : demande le compte rendu de journée.
//
//   - Le soir de la journée : un e-mail « remplissez le compte rendu » au requérant.
//   - Sans compte rendu 3 jours plus tard : une relance (2 e-mails au plus par journée).
//   - Les journées de plus de 14 jours ne sont plus relancées.
//
// Les journées viennent de la dernière extraction S3, rattachées par l'e-mail du requérant
// (voir _shared/journees-export.ts). Protégée par le même secret que req-echeances
// (en-tête x-secret = REQ_ECHEANCES_SECRET). À planifier dans Supabase (cron quotidien).

/* eslint-disable @typescript-eslint/no-explicit-any */
import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { lireJourneesParEmail, s3Configure } from "../_shared/journees-export.ts";
import { reglageMail } from "../_shared/mails-reglages.ts";

const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });

const SB_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const SECRET = (Deno.env.get("REQ_ECHEANCES_SECRET") ?? "").trim();
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY");
const EMAIL_FROM = Deno.env.get("REQ_EMAIL_FROM") ?? "AvisDoc <noreply@avisdoc.fr>";
const APP_URL = Deno.env.get("REQUERANT_APP_URL") ?? "https://requerant.avisdoc.fr";

const RELANCE_JOURS = 3;
const FENETRE_JOURS = 14;

const parisISO = (d = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(d);
const moinsJours = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
};
const frDate = (iso: string) => { const [y, m, d] = iso.split("-"); return `${d}/${m}/${y}`; };
const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);

async function envoyer(to: string, subject: string, html: string): Promise<boolean> {
  if (!RESEND_API_KEY) return false;
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: EMAIL_FROM, to, subject, html }),
    });
    if (!res.ok) console.error("Resend:", res.status, await res.text().catch(() => ""));
    return res.ok;
  } catch (e) {
    console.error(e);
    return false;
  }
}

serve(async (req) => {
  if (!SECRET || (req.headers.get("x-secret") ?? "").trim() !== SECRET) return json({ error: "non autorisé" }, 401);
  if (!s3Configure()) return json({ error: "Export S3 non configuré." }, 500);
  if (!RESEND_API_KEY) return json({ error: "RESEND_API_KEY absent." }, 500);

  const lu = await lireJourneesParEmail();
  if (!lu.colonneEmail) return json({ ok: true, envoyes: 0, info: "L'export n'a pas encore de colonne e-mail du requérant." });

  const admin = createClient(SB_URL, SERVICE);
  // Hub › Admin › E-mails automatiques : demandes de compte rendu coupées.
  if (!(await reglageMail(admin, "req-rappels-journees")).actif) return json({ ok: true, envoyes: 0, info: "Désactivé dans l'Admin." });
  const today = parisISO();
  const debut = moinsJours(today, FENETRE_JOURS);
  const { data: inscriptions } = await admin
    .from("req_inscriptions").select("id, email, prenom, etat")
    .in("etat", ["active", "suspendue", "contrat_envoye", "pret_a_signer"]);

  let envoyes = 0;
  for (const ins of inscriptions ?? []) {
    const journees = (lu.parEmail.get(String(ins.email).toLowerCase()) ?? []).filter((j) => j.date >= debut && j.date <= today);
    if (!journees.length) continue;
    const { data: suivis } = await admin.from("req_journees").select("*").eq("inscription_id", ins.id);
    const parCle = new Map((suivis ?? []).map((s: any) => [s.journee_cle, s]));

    for (const j of journees) {
      const s: any = parCle.get(j.cle);
      if (s?.cr_le) continue;
      const nb = s?.cr_rappels ?? 0;
      const premier = nb === 0;
      const relance = nb === 1 && s?.cr_rappel_le && String(s.cr_rappel_le).slice(0, 10) <= moinsJours(today, RELANCE_JOURS);
      if (!premier && !relance) continue;

      const quand = j.date === today ? "d'aujourd'hui" : `du ${frDate(j.date)}`;
      const html =
        `<p>Bonjour ${escapeHtml(ins.prenom ?? "")},</p>` +
        `<p>${premier ? "Merci pour la" : "Petit rappel : il nous manque le compte rendu de la"} journée de dépistage ${quand}` +
        `${j.client ? ` (${escapeHtml(j.client)}${j.lieu ? `, ${escapeHtml(j.lieu)}` : ""})` : ""}.</p>` +
        `<p>Pouvez-vous remplir son compte rendu (2 minutes) et, si ce n'est pas déjà fait, déposer la facture associée ?</p>` +
        `<p><a href="${APP_URL}">Remplir le compte rendu</a></p>`;
      const ok = await envoyer(ins.email, premier ? "Compte rendu de votre journée — AvisDoc" : "Rappel : compte rendu de journée — AvisDoc", html);
      if (!ok) continue;
      await admin.from("req_journees").upsert(
        {
          inscription_id: ins.id, journee_cle: j.cle, date: j.date, client: j.client, lieu: j.lieu,
          cr_rappel_le: new Date().toISOString(), cr_rappels: nb + 1,
        },
        { onConflict: "inscription_id,journee_cle" },
      );
      await admin.from("req_historique").insert({
        inscription_id: ins.id, acteur: "systeme", action: premier ? "cr_demande" : "cr_relance", detail: { date: j.date, client: j.client },
      });
      envoyes++;
    }
  }
  return json({ ok: true, envoyes });
});
