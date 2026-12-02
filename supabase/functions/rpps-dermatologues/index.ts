// Edge Function : fichier RPPS des dermatologues (France entière), géolocalisé.
//
// Actions (corps JSON { action, … }) :
//   departement { code } → relit l'extraction RPPS (API tabulaire data.gouv.fr, spécialité SM15)
//                           pour ce département, géolocalise les lieux (BAN) et remplace ses lignes
//                           dans admin_rpps_dermatologues.
//
// Réservé aux comptes @avisdoc.fr de l'équipe. Données publiques (Annuaire Santé, ANS).
// Déploiement : supabase functions deploy rpps-dermatologues

/* eslint-disable @typescript-eslint/no-explicit-any */
import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { cors, json, paquets } from "../_shared/acces-sante.ts";
import { estDepartement, regrouperParPraticien } from "../_shared/reseau-rpps.ts";
import { dateExtraction, lignesSpecialiteDepartement } from "../_shared/tabulaire-rpps.ts";
import { geocoder } from "../_shared/geo.ts";

const SB_URL = Deno.env.get("SUPABASE_URL")!;

/** Exécute `f` sur chaque élément, `n` à la fois. */
async function parLots<T, R>(liste: T[], n: number, f: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(liste.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, liste.length) }, async () => {
    while (i < liste.length) {
      const k = i++;
      out[k] = await f(liste[k]);
    }
  }));
  return out;
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return json({ error: "Méthode non autorisée." }, 405);
  try {
    const asUser = createClient(SB_URL, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    });
    const { data: u } = await asUser.auth.getUser();
    const email = (u.user?.email ?? "").toLowerCase();
    if (!email) return json({ error: "Votre session a expiré : reconnectez-vous." }, 401);
    const { data: equipe } = await asUser.rpc("is_avisdoc_user");
    if (equipe !== true) return json({ error: "Réservé à l'équipe AvisDoc." }, 403);

    const body = await req.json().catch(() => ({}));
    if (body.action !== "departement") return json({ error: "action inconnue" }, 400);
    const code = String(body.code ?? "").toUpperCase();
    if (!estDepartement(code)) return json({ error: `Département inconnu : ${code}` }, 400);

    const db = createClient(SB_URL, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const [lignes, extraitLe] = await Promise.all([lignesSpecialiteDepartement("SM15", code), dateExtraction()]);
    const praticiens = regrouperParPraticien(lignes, code).filter((p) => p.population === "DERM");

    // Positions déjà connues (même lieu, même adresse) : pas de nouveau géocodage.
    const { data: existants } = await db.from("admin_rpps_dermatologues")
      .select("rpps, cle, adresse, code_postal, lat, lng, geo_type").eq("departement", code);
    const connu = new Map((existants ?? []).map((e: any) => [`${e.rpps}|${e.cle}`, e]));

    const aGeocoder = praticiens.flatMap((p) => p.lieux.map((l) => ({ p, l })));
    const maintenant = new Date().toISOString();
    const rangees = await parLots(aGeocoder, 8, async ({ p, l }) => {
      const e = connu.get(`${p.rpps}|${l.cle}`);
      const meme = e && e.adresse === l.adresse && e.code_postal === l.codePostal && e.lat != null;
      const g = meme ? { lat: e.lat, lng: e.lng, geo_type: e.geo_type } : await geocoder({ adresse: l.adresse, code_postal: l.codePostal, commune: l.commune });
      return {
        rpps: p.rpps, cle: l.cle, departement: code, civilite: p.civilite, nom: p.nom, prenom: p.prenom,
        raison_sociale: l.raisonSociale, adresse: l.adresse, code_postal: l.codePostal, commune: l.commune,
        telephone: l.telephone, mode_exercice: l.modeExercice,
        lat: g?.lat ?? null, lng: g?.lng ?? null, geo_type: g?.geo_type ?? null, maj_le: maintenant,
      };
    });

    // Remplace les lignes du département (un dermatologue parti disparaît du fichier).
    const { error: errSuppr } = await db.from("admin_rpps_dermatologues").delete().eq("departement", code);
    if (errSuppr) throw errSuppr;
    for (const lot of paquets(rangees, 500)) {
      const { error } = await db.from("admin_rpps_dermatologues").upsert(lot, { onConflict: "rpps,cle" });
      if (error) throw error;
    }
    await db.from("admin_rpps_dermatologues_deps").upsert({
      departement: code, dermatologues: praticiens.length, lieux: rangees.length, extrait_le: extraitLe, maj_le: maintenant,
    });
    return json({ ok: true, departement: code, dermatologues: praticiens.length, lieux: rangees.length, geolocalises: rangees.filter((r) => r.lat != null).length });
  } catch (e) {
    console.error(e);
    return json({ error: (e as Error).message ?? "Erreur serveur." }, 500);
  }
});
