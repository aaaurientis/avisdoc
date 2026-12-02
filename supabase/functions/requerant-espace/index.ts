// Edge Function : l'espace du requérant connecté (requerant.avisdoc.fr).
//
// Actions (corps JSON { action, … }) :
//   formation      { element: "video", couverture } | { element: "pdf", id }
//                  → enregistre la progression ; formation terminée = vidéo vue (couverture
//                    ≥ seuil) + tous les PDF ouverts.
//   quiz           → les questions (sans les réponses), le seuil et l'état du requérant.
//   quiz-soumettre { reponses: { idQuestion: index | index[] } } → correction serveur, tentative
//                    gardée, réussite reportée sur l'inscription.
//   journees       → ses journées (export S3, par son e-mail) + facture / compte rendu.
//   compte-rendu   { cle, cr } → enregistre le compte rendu d'une de ses journées.
//   facture        { cle, filename } → URL d'upload signée (bucket req-factures).
//
// Le requérant n'écrit jamais en direct dans la base : tout passe par ici (service_role).

/* eslint-disable @typescript-eslint/no-explicit-any */
import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { FORMATION, formationEnLigne } from "../_shared/formation-contenu.ts";
import { corriger, questionsPubliques, QUIZ, quizEnLigne } from "../_shared/quiz.ts";
import { validerCompteRendu } from "../_shared/compte-rendu.ts";
import { lireJourneesParEmail, s3Configure, type JourneeRequerant } from "../_shared/journees-export.ts";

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

const ETATS_FERMES = ["refusee", "resiliee", "abandonnee"];

function safeName(n: string): string {
  return (n || "facture").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-zA-Z0-9._-]/g, "_").slice(-60);
}

const aujourdhui = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(new Date());

/** Ses journées (export) ; null si l'export ne permet pas encore le rattachement. */
async function sesJournees(email: string): Promise<{ journees: JourneeRequerant[]; rattachement: boolean; erreur?: string }> {
  if (!s3Configure()) return { journees: [], rattachement: false, erreur: "Export des journées non configuré." };
  try {
    const lu = await lireJourneesParEmail();
    return { journees: lu.parEmail.get(email.toLowerCase()) ?? [], rattachement: lu.colonneEmail };
  } catch (e) {
    console.error(e);
    return { journees: [], rattachement: false, erreur: "Lecture des journées impossible pour le moment." };
  }
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return json({ error: "méthode non autorisée" }, 405);

  const asUser = createClient(SB_URL, ANON, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
  const { data: u } = await asUser.auth.getUser();
  const uid = u.user?.id;
  if (!uid) return json({ error: "non authentifié" }, 401);

  const admin = createClient(SB_URL, SERVICE);
  const { data: ins } = await admin.from("req_inscriptions").select("*").eq("auth_user_id", uid).maybeSingle();
  if (!ins) return json({ error: "Dossier introuvable." }, 404);
  if (ETATS_FERMES.includes(ins.etat)) return json({ error: "Inscription clôturée." }, 403);

  const body = await req.json().catch(() => ({}));
  const now = new Date().toISOString();
  const trace = (action: string, detail: Record<string, unknown> = {}) =>
    admin.from("req_historique").insert({ inscription_id: ins.id, acteur: "requerant", action, detail });

  // ── Formation ────────────────────────────────────────────────────────────────
  if (body.action === "formation") {
    if (!formationEnLigne()) return json({ error: "La formation n'est pas encore en ligne." }, 409);
    const maj: Record<string, unknown> = {};
    if (body.element === "video") {
      const c = Math.max(0, Math.min(100, Math.round(Number(body.couverture) || 0)));
      if (c > (ins.formation_video_couverture ?? 0)) maj.formation_video_couverture = c;
      if (c >= FORMATION.couvertureMin && !ins.formation_video_vue_le) maj.formation_video_vue_le = now;
    } else if (body.element === "pdf") {
      if (!FORMATION.pdfs.some((p) => p.id === body.id)) return json({ error: "Support inconnu." }, 400);
      const vus = { ...(ins.formation_pdfs_vus ?? {}) };
      if (!vus[body.id]) vus[body.id] = now;
      maj.formation_pdfs_vus = vus;
    } else return json({ error: "element (video|pdf) requis." }, 400);

    const videoVue = !!(maj.formation_video_vue_le ?? ins.formation_video_vue_le);
    const vus = (maj.formation_pdfs_vus ?? ins.formation_pdfs_vus ?? {}) as Record<string, string>;
    const pdfsVus = FORMATION.pdfs.every((p) => !!vus[p.id]);
    if (videoVue && pdfsVus && !ins.formation_terminee_le) maj.formation_terminee_le = now;

    if (Object.keys(maj).length) {
      await admin.from("req_inscriptions").update({ ...maj, derniere_action_le: now }).eq("id", ins.id);
      if (maj.formation_video_vue_le) await trace("formation_video_vue");
      if (maj.formation_terminee_le) await trace("formation_terminee");
    }
    return json({ ok: true, terminee: !!(maj.formation_terminee_le ?? ins.formation_terminee_le) });
  }

  // ── Quiz ─────────────────────────────────────────────────────────────────────
  // ── Supports : documents du Hub cochés « espace requérant » ─────────────────────
  if (body.action === "supports") {
    const { data: docs, error } = await admin.from("admin_documents")
      .select("id, name, ext, cat, cat_parent, size, updated_at, storage_path")
      .eq("espace_requerant", true)
      .order("cat_parent", { ascending: true })
      .order("name", { ascending: true });
    if (error) return json({ error: "Supports indisponibles pour le moment." }, 500);
    const supports = await Promise.all((docs ?? []).map(async (d: any) => {
      let url: string | null = null;
      if (d.storage_path) {
        const { data: s } = await admin.storage.from("admin-documents").createSignedUrl(d.storage_path, 3600, { download: d.name });
        url = s?.signedUrl ?? null;
      }
      return {
        id: d.id, nom: d.name, ext: d.ext, categorie: d.cat_parent || d.cat || "",
        taille: d.size ?? "", majLe: d.updated_at, url,
      };
    }));
    return json({ supports });
  }

  if (body.action === "quiz") {
    return json({
      enLigne: quizEnLigne(),
      questions: questionsPubliques(),
      seuilPourcent: QUIZ.seuilPourcent,
      reussiLe: ins.quiz_reussi_le,
      score: ins.quiz_score,
      total: ins.quiz_total,
      tentatives: ins.quiz_tentatives ?? 0,
    });
  }

  if (body.action === "quiz-soumettre") {
    if (!quizEnLigne()) return json({ error: "Le quiz n'est pas encore en ligne." }, 409);
    if (formationEnLigne() && !ins.formation_terminee_le) {
      return json({ error: "Terminez d'abord la formation (vidéo et documents)." }, 409);
    }
    const reponses = typeof body.reponses === "object" && body.reponses ? body.reponses : {};
    const r = corriger(reponses);
    await admin.from("req_quiz_tentatives").insert({
      inscription_id: ins.id, score: r.score, total: r.total, reussi: r.reussi, reponses,
    });
    const meilleur = Math.max(r.score, ins.quiz_score ?? 0);
    await admin.from("req_inscriptions").update({
      quiz_score: meilleur,
      quiz_total: r.total,
      quiz_tentatives: (ins.quiz_tentatives ?? 0) + 1,
      ...(r.reussi && !ins.quiz_reussi_le ? { quiz_reussi_le: now } : {}),
      derniere_action_le: now,
    }).eq("id", ins.id);
    await trace(r.reussi ? "quiz_reussi" : "quiz_echoue", { score: r.score, total: r.total });
    return json(r);
  }

  // ── Journées ─────────────────────────────────────────────────────────────────
  if (body.action === "journees") {
    const { journees, rattachement, erreur } = await sesJournees(ins.email);
    const { data: suivis } = await admin.from("req_journees").select("*").eq("inscription_id", ins.id);
    const parCle = new Map((suivis ?? []).map((s: any) => [s.journee_cle, s]));
    return json({
      rattachement,
      erreur,
      aujourdhui: aujourdhui(),
      journees: journees.map((j) => {
        const s: any = parCle.get(j.cle);
        return { ...j, cr: s?.cr ?? null, crLe: s?.cr_le ?? null, factureDeposeeLe: s?.facture_deposee_le ?? null };
      }),
    });
  }

  if (body.action === "compte-rendu" || body.action === "facture") {
    const { journees } = await sesJournees(ins.email);
    const j = journees.find((x) => x.cle === body.cle);
    if (!j) return json({ error: "Journée introuvable dans votre planning." }, 404);
    if (j.date > aujourdhui()) return json({ error: "Cette journée n'a pas encore eu lieu." }, 409);

    // La ligne de suivi de la journée (créée au premier dépôt).
    const { data: suivi, error: sErr } = await admin.from("req_journees").upsert(
      { inscription_id: ins.id, journee_cle: j.cle, date: j.date, client: j.client, lieu: j.lieu },
      { onConflict: "inscription_id,journee_cle" },
    ).select("*").single();
    if (sErr) return json({ error: sErr.message }, 500);

    if (body.action === "compte-rendu") {
      const v = validerCompteRendu(body.cr ?? {});
      if (v.erreur) return json({ error: v.erreur }, 400);
      await admin.from("req_journees").update({ cr: v.cr, cr_le: now }).eq("id", suivi.id);
      await trace("compte_rendu_depose", { date: j.date, client: j.client });
      return json({ ok: true });
    }

    const path = `${ins.id}/${j.date}-${suivi.id.slice(0, 8)}/${Date.now()}-${safeName(body.filename)}`;
    const { data: signed, error: uErr } = await admin.storage.from("req-factures").createSignedUploadUrl(path);
    if (uErr) return json({ error: uErr.message }, 500);
    await admin.from("req_journees").update({ facture_path: path, facture_deposee_le: now }).eq("id", suivi.id);
    await trace("facture_deposee", { date: j.date, client: j.client });
    return json({ bucket: "req-factures", path, token: signed.token });
  }

  return json({ error: "Action inconnue." }, 400);
});
