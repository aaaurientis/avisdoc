// Edge Function : transition d'une inscription (suspendre / refuser / résilier,
// motif obligatoire ; réactiver, sans motif) ; « renvoyer » renvoie le lien de
// connexion par e-mail, sans changer l'état ; « valider_video » marque la vidéo de
// formation comme vue (forçage par l'équipe). Réservée aux comptes @avisdoc.fr.

/* eslint-disable @typescript-eslint/no-explicit-any */
import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { FORMATION } from "../_shared/formation-contenu.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

const SB_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const REQUERANT_APP_URL = Deno.env.get("REQUERANT_APP_URL") ?? "https://requerant.avisdoc.fr";
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY");
const EMAIL_FROM = Deno.env.get("REQ_EMAIL_FROM") ?? "AvisDoc <noreply@avisdoc.fr>";

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);
}

// Lien magique (crée le compte si besoin) renvoyant au portail avec le token d'invitation.
async function lienMagique(admin: any, email: string, redirectTo: string): Promise<string | null> {
  for (const type of ["magiclink", "invite"]) {
    const { data, error } = await admin.auth.admin.generateLink({ type, email, options: { redirectTo } });
    if (!error && data?.properties?.action_link) return data.properties.action_link as string;
  }
  return null;
}

/** Renvoie le lien de connexion (nouveau token, 7 jours). Renvoie l'erreur éventuelle. */
async function renvoyerLien(admin: any, id: string, adminEmail: string): Promise<{ envoye: boolean; erreur?: string }> {
  const { data: ins } = await admin
    .from("req_inscriptions").select("id, email, prenom, invite_token").eq("id", id).maybeSingle();
  if (!ins) return { envoye: false, erreur: "Inscription introuvable." };
  if (!RESEND_API_KEY) return { envoye: false, erreur: "Envoi d'e-mails non configuré (RESEND_API_KEY)." };

  const token = ins.invite_token || (crypto.randomUUID() + crypto.randomUUID()).replace(/-/g, "");
  const expire = new Date(Date.now() + 7 * 86_400_000).toISOString();
  await admin.from("req_inscriptions").update({ invite_token: token, invite_expire_le: expire }).eq("id", id);

  const lien = await lienMagique(admin, ins.email, `${REQUERANT_APP_URL}/?token=${token}`);
  if (!lien) return { envoye: false, erreur: "Impossible de générer le lien de connexion." };

  const html =
    `<p>Bonjour ${escapeHtml(ins.prenom ?? "")},</p>` +
    `<p>Voici votre lien de connexion à votre inscription de requérant AvisDoc. ` +
    `Il est personnel et valable 7 jours.</p>` +
    `<p><a href="${lien}">Accéder à mon inscription</a></p>`;
  let envoye = false;
  let erreur: string | undefined;
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: EMAIL_FROM, to: ins.email, subject: "Votre lien de connexion AvisDoc", html }),
    });
    envoye = res.ok;
    if (!res.ok) {
      erreur = `Resend ${res.status} : ${(await res.text().catch(() => "")).slice(0, 300)}`;
      console.error(erreur);
    }
  } catch (e) {
    erreur = String(e);
    console.error(e);
  }

  await admin.from("req_historique").insert({
    inscription_id: id,
    acteur: adminEmail,
    action: envoye ? "lien_renvoye" : "lien_echec",
    detail: envoye ? { email: ins.email } : { email: ins.email, erreur },
  });
  return { envoye, erreur };
}

const CIBLE: Record<string, string> = {
  suspendre: "suspendue",
  refuser: "refusee",
  resilier: "resiliee",
  reactiver: "active",
  reinitialiser: "invitee",
};
// Actions sans motif obligatoire.
const SANS_MOTIF = new Set(["reactiver", "reinitialiser"]);

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return json({ error: "méthode non autorisée" }, 405);

  const authHeader = req.headers.get("Authorization") ?? "";
  const asUser = createClient(SB_URL, ANON, { global: { headers: { Authorization: authHeader } } });
  const { data: u } = await asUser.auth.getUser();
  const adminEmail = u.user?.email ?? "";
  if (!adminEmail.toLowerCase().endsWith("@avisdoc.fr")) {
    return json({ error: "Réservé aux comptes @avisdoc.fr." }, 403);
  }

  const { id, action, motif } = await req.json().catch(() => ({}));

  if (action === "renvoyer") {
    if (!id) return json({ error: "id requis." }, 400);
    const r = await renvoyerLien(createClient(SB_URL, SERVICE), id, adminEmail);
    return r.envoye ? json({ email_envoye: true }) : json({ email_envoye: false, error: r.erreur }, 502);
  }
  if (action === "valider_video") {
    if (!id) return json({ error: "id requis." }, 400);
    const admin = createClient(SB_URL, SERVICE);
    const { data: ins } = await admin.from("req_inscriptions")
      .select("id, formation_video_vue_le, formation_pdfs_vus, formation_terminee_le").eq("id", id).maybeSingle();
    if (!ins) return json({ error: "Inscription introuvable." }, 404);
    if (ins.formation_video_vue_le) return json({ deja: true });
    const now = new Date().toISOString();
    const vus = (ins.formation_pdfs_vus ?? {}) as Record<string, string>;
    const terminee = FORMATION.pdfs.every((d) => !!vus[d.id]);
    const maj: Record<string, unknown> = {
      formation_video_couverture: 100,
      formation_video_vue_le: now,
      derniere_action_le: now,
    };
    if (terminee && !ins.formation_terminee_le) maj.formation_terminee_le = now;
    const { error } = await admin.from("req_inscriptions").update(maj).eq("id", id);
    if (error) return json({ error: error.message }, 500);
    await admin.from("req_historique").insert({
      inscription_id: id, acteur: adminEmail, action: "formation_video_validee", detail: motif?.trim() ? { motif: motif.trim() } : {},
    });
    if (maj.formation_terminee_le) {
      await admin.from("req_historique").insert({ inscription_id: id, acteur: adminEmail, action: "formation_terminee", detail: {} });
    }
    return json({ ok: true, formationTerminee: !!maj.formation_terminee_le });
  }

  const etatCible = CIBLE[action];
  if (!id || !etatCible) {
    return json({ error: "id et action (suspendre|refuser|resilier|reactiver|reinitialiser|renvoyer) requis." }, 400);
  }
  const sansMotif = SANS_MOTIF.has(action);
  if (!sansMotif && !motif?.trim()) return json({ error: "Motif obligatoire." }, 400);

  const admin = createClient(SB_URL, SERVICE);
  const { error } = await admin
    .from("req_inscriptions")
    .update({
      etat: etatCible,
      motif: sansMotif ? null : motif.trim(),
      derniere_action_le: new Date().toISOString(),
    })
    .eq("id", id);
  if (error) return json({ error: error.message }, 500);

  // Réinitialisation : on repart de zéro — les pièces déposées sont remplacées
  // pour que l'infirmière les redépose (l'identité et les infos sont conservées).
  if (action === "reinitialiser") {
    await admin.from("req_pieces").update({ etat: "remplacee" })
      .eq("inscription_id", id).in("etat", ["deposee", "validee", "refusee", "expiree"]);
  }

  await admin.from("req_historique").insert({
    inscription_id: id,
    acteur: adminEmail,
    action: `etat_${etatCible}`,
    detail: sansMotif ? {} : { motif: motif.trim() },
  });

  return json({ etat: etatCible });
});
