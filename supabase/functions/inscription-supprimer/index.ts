// Edge Function : supprime définitivement un profil requérant. Réservée aux comptes @avisdoc.fr.
//
// Efface les fichiers (pièces, identité, contrats), l'inscription (pièces, contrats et
// historique suivent par « on delete cascade ») et le compte de connexion du portail.

import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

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

  const { id } = await req.json().catch(() => ({}));
  if (!id) return json({ error: "id requis." }, 400);

  const admin = createClient(SB_URL, SERVICE);
  const { data: ins, error: iErr } = await admin
    .from("req_inscriptions").select("id, email, auth_user_id").eq("id", id).maybeSingle();
  if (iErr) return json({ error: iErr.message }, 500);
  if (!ins) return json({ error: "Inscription introuvable." }, 404);

  // 1. Fichiers : pièces (identité à part) et contrats.
  const [{ data: pieces }, { data: contrats }] = await Promise.all([
    admin.from("req_pieces").select("type, storage_path").eq("inscription_id", id),
    admin.from("req_contrats").select("signed_path, preuve_path").eq("inscription_id", id),
  ]);
  const parBucket: Record<string, string[]> = { "req-pieces": [], "req-identite": [], "req-contrats": [] };
  for (const p of pieces ?? []) {
    if (p.storage_path) parBucket[p.type === "identite" ? "req-identite" : "req-pieces"].push(p.storage_path);
  }
  for (const c of contrats ?? []) {
    if (c.signed_path) parBucket["req-contrats"].push(c.signed_path);
    if (c.preuve_path) parBucket["req-contrats"].push(c.preuve_path);
  }
  for (const [bucket, paths] of Object.entries(parBucket)) {
    if (!paths.length) continue;
    const { error } = await admin.storage.from(bucket).remove(paths);
    if (error) console.error(`suppression ${bucket}:`, error.message);
  }

  // 2. L'inscription (cascade : pièces, contrats, historique).
  const { error: dErr } = await admin.from("req_inscriptions").delete().eq("id", id);
  if (dErr) return json({ error: dErr.message }, 500);

  // 3. Le compte du portail requérant — jamais un compte de l'équipe, ni un compte
  //    rattaché à une autre inscription.
  let compteSupprime = false;
  if (ins.auth_user_id && !String(ins.email ?? "").toLowerCase().endsWith("@avisdoc.fr")) {
    const { count } = await admin
      .from("req_inscriptions").select("id", { count: "exact", head: true }).eq("auth_user_id", ins.auth_user_id);
    if (!count) {
      const { error } = await admin.auth.admin.deleteUser(ins.auth_user_id);
      if (error) console.error("suppression du compte:", error.message);
      else compteSupprime = true;
    }
  }

  console.log(`inscription ${id} supprimée par ${adminEmail}`);
  return json({ ok: true, compte_supprime: compteSupprime });
});
