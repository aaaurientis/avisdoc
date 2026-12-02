// Edge Function : l'infirmière dépose une pièce (RCP, URSSAF ou attestation annuelle
// d'inscription à l'Ordre, avec son année : valable jusqu'au 31 décembre). Crée une
// nouvelle version et renvoie une URL d'upload signée (bucket privé req-pieces).

/* eslint-disable @typescript-eslint/no-explicit-any */
import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { anneeOrdreValide, finOrdre } from "../_shared/ordre.ts";
import { finUrssaf, problemeDateUrssaf } from "../_shared/urssaf.ts";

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

function safeName(n: string): string {
  return (n || "fichier").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-zA-Z0-9._-]/g, "_").slice(-60);
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return json({ error: "méthode non autorisée" }, 405);

  const authHeader = req.headers.get("Authorization") ?? "";
  const asUser = createClient(SB_URL, ANON, { global: { headers: { Authorization: authHeader } } });
  const { data: u } = await asUser.auth.getUser();
  const uid = u.user?.id;
  if (!uid) return json({ error: "non authentifié" }, 401);

  const { type, filename, anneeInscription, dateAttestation } = await req.json().catch(() => ({}));
  if (type !== "rcp" && type !== "urssaf" && type !== "ordre") {
    return json({ error: "type invalide (rcp|urssaf|ordre)." }, 400);
  }
  const annee = Number(anneeInscription);
  if (type === "ordre" && !anneeOrdreValide(annee)) {
    return json({ error: "Année de l'attestation d'inscription à l'Ordre invalide." }, 400);
  }
  if (type === "urssaf") {
    const pb = problemeDateUrssaf(dateAttestation);
    if (pb) return json({ error: pb }, 400);
  }

  const admin = createClient(SB_URL, SERVICE);
  const { data: ins } = await admin
    .from("req_inscriptions").select("id, etat").eq("auth_user_id", uid).maybeSingle();
  if (!ins) return json({ error: "Dossier introuvable." }, 404);

  const { data: existing } = await admin
    .from("req_pieces").select("version").eq("inscription_id", ins.id).eq("type", type);
  const version = (existing ?? []).reduce((m: number, p: any) => Math.max(m, p.version ?? 0), 0) + 1;
  await admin.from("req_pieces").update({ etat: "remplacee" })
    .eq("inscription_id", ins.id).eq("type", type).eq("etat", "deposee");

  const path = `${ins.id}/${type}/v${version}-${safeName(filename)}`;
  const { data: pieceRow, error: insErr } = await admin.from("req_pieces").insert({
    inscription_id: ins.id, type, version, etat: "deposee", storage_path: path,
    ...(type === "ordre" ? { annee_inscription: annee, date_fin: finOrdre(annee) } : {}),
    ...(type === "urssaf" ? { date_emission: dateAttestation, date_fin: finUrssaf(dateAttestation) } : {}),
  }).select("id").single();
  if (insErr) return json({ error: insErr.message }, 500);

  // Pas d'avancement d'état automatique : le dossier reste en « constitution »
  // jusqu'à la soumission explicite (dossier-soumettre). On met juste à jour la
  // date de dernière action.
  await admin.from("req_inscriptions").update({ derniere_action_le: new Date().toISOString() }).eq("id", ins.id);
  await admin.from("req_historique").insert({
    inscription_id: ins.id, acteur: "requerant", action: "piece_deposee", piece_id: pieceRow.id,
    detail: type === "ordre" ? { type, annee_inscription: annee } : { type },
  });

  const { data: signed, error: sErr } = await admin.storage.from("req-pieces").createSignedUploadUrl(path);
  if (sErr) return json({ error: sErr.message }, 500);
  return json({ bucket: "req-pieces", path, token: signed.token, pieceId: pieceRow.id });
});
