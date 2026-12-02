// Edge Function : l'équipe dépose une pièce dans le dossier d'un requérant (RCP, URSSAF
// ou preuve d'inscription à l'Ordre). Renvoie une URL d'upload signée (bucket privé
// req-pieces). Réservée aux comptes @avisdoc.fr.
//
// · RCP / URSSAF : la pièce arrive « déposée » et se contrôle ensuite comme les autres ;
// · Ordre : validée d'emblée, avec l'année d'inscription (obligatoire).
// La pièce d'identité ne passe jamais par ici (RGPD : elle n'est pas conservée).

/* eslint-disable @typescript-eslint/no-explicit-any */
import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { anneeOrdreValide, anneesOrdre, finOrdre } from "../_shared/ordre.ts";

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

const TYPES = ["rcp", "urssaf", "ordre"];

function safeName(n: string): string {
  return (n || "fichier").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-zA-Z0-9._-]/g, "_").slice(-60);
}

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

  const { inscriptionId, type, filename, anneeInscription } = await req.json().catch(() => ({}));
  if (!inscriptionId || !TYPES.includes(type)) {
    return json({ error: "inscriptionId et type (rcp|urssaf|ordre) requis." }, 400);
  }
  const annee = Number(anneeInscription);
  if (type === "ordre" && !anneeOrdreValide(annee)) {
    return json({ error: `Année de l'attestation requise (${anneesOrdre().join(", ")}).` }, 400);
  }

  const admin = createClient(SB_URL, SERVICE);
  const { data: ins } = await admin.from("req_inscriptions").select("id").eq("id", inscriptionId).maybeSingle();
  if (!ins) return json({ error: "Inscription introuvable." }, 404);

  const { data: existing } = await admin
    .from("req_pieces").select("version").eq("inscription_id", ins.id).eq("type", type);
  const version = (existing ?? []).reduce((m: number, p: any) => Math.max(m, p.version ?? 0), 0) + 1;
  // La nouvelle version remplace celles en attente (et, pour l'Ordre, la précédente validée).
  await admin.from("req_pieces").update({ etat: "remplacee" })
    .eq("inscription_id", ins.id).eq("type", type)
    .in("etat", type === "ordre" ? ["deposee", "validee"] : ["deposee"]);

  const now = new Date().toISOString();
  const path = `${ins.id}/${type}/v${version}-${safeName(filename)}`;
  const { data: pieceRow, error: insErr } = await admin.from("req_pieces").insert({
    inscription_id: ins.id,
    type,
    version,
    etat: type === "ordre" ? "validee" : "deposee",
    storage_path: path,
    annee_inscription: type === "ordre" ? annee : null,
    date_fin: type === "ordre" ? finOrdre(annee) : null,
    controlee_le: type === "ordre" ? now : null,
    controlee_par: type === "ordre" ? adminEmail : null,
  }).select("id").single();
  if (insErr) return json({ error: insErr.message }, 500);

  await admin.from("req_inscriptions").update({ derniere_action_le: now }).eq("id", ins.id);
  await admin.from("req_historique").insert({
    inscription_id: ins.id,
    acteur: adminEmail,
    action: "piece_deposee_equipe",
    piece_id: pieceRow.id,
    detail: type === "ordre" ? { type, annee_inscription: annee } : { type },
  });

  const { data: signed, error: sErr } = await admin.storage.from("req-pieces").createSignedUploadUrl(path);
  if (sErr) return json({ error: sErr.message }, 500);
  return json({ bucket: "req-pieces", path, token: signed.token, pieceId: pieceRow.id });
});
