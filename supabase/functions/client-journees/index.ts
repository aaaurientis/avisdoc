// Edge Function : les journées de dépistage du client connecté (client.avisdoc.fr).
//
// Actions (corps JSON { action, … }) :
//   liste            → ses journées (dernière extraction S3, rattachées par le nom du client),
//                      fiche logistique de chacune, stats des journées passées (expertises).
//   fiche            { cle, fiche } → enregistre la fiche logistique d'une journée À VENIR.
//   bilan            { du, au } → bilan agrégé des journées passées de la période (rapport PDF).
//   logo             → lien signé (1 h) du logo du client, pour l'en-tête de l'espace.
//
// Le client n'écrit jamais en direct : tout passe par ici (service_role). Les statistiques
// respectent l'AIPD : répartition des recommandations seulement au-delà de 10 dossiers.

/* eslint-disable @typescript-eslint/no-explicit-any */
import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  bilanPeriode, corrigerIndex, indexVide, journeesHistoriquesClient, lireExpertisesParJournee, lireJourneesClient, moyenneAvisdoc, s3Configure, statsJournee,
  type IndexAvis, type JourneeClient, type LigneCorrection, type LigneHistorique,
} from "../_shared/journees-export.ts";
import { champsFiges, nettoyerFiche, type Fiche } from "../_shared/fiche-logistique.ts";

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

const aujourdhui = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(new Date());

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return json({ error: "méthode non autorisée" }, 405);

  try {
    const asUser = createClient(SB_URL, ANON, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
    const { data: u } = await asUser.auth.getUser();
    const email = (u.user?.email ?? "").toLowerCase();
    if (!email) return json({ error: "non authentifié" }, 401);

    const admin = createClient(SB_URL, SERVICE);
    // Même rattachement que l'espace client : par l'e-mail de l'utilisateur déclaré.
    const { data: eu } = await admin.from("admin_client_espace_users").select("client_id").eq("email", email).maybeSingle();
    if (!eu?.client_id) return json({ error: "Compte non rattaché à un espace client." }, 403);
    const { data: client } = await admin.from("admin_clients").select("id, company").eq("id", eu.client_id).maybeSingle();
    if (!client) return json({ error: "Espace introuvable." }, 404);

    const body = await req.json().catch(() => ({}));

    // Logo du client (bucket privé espace-logos) : lien signé 1 h.
    if (body.action === "logo") {
      const { data: c } = await admin.from("admin_clients").select("logo_path").eq("id", client.id).maybeSingle();
      if (!c?.logo_path) return json({ url: null });
      const { data: signe } = await admin.storage.from("espace-logos").createSignedUrl(c.logo_path, 3600);
      return json({ url: signe?.signedUrl ?? null });
    }

    if (!s3Configure()) return json({ journees: [], erreur: "Les journées ne sont pas encore disponibles." });

    let journees: JourneeClient[];
    try {
      journees = (await lireJourneesClient(client.company ?? "")).journees;
    } catch (e) {
      console.error(e);
      return json({ journees: [], erreur: "Lecture des journées impossible pour le moment." });
    }
    const today = aujourdhui();

    // Journées historiques (avant la plateforme), recomposées : ajoutées aux journées passées.
    // Table absente ou migration 0105 pas jouée : on continue sans elles.
    let historique: LigneHistorique[] = [];
    {
      const { data, error } = await admin.from("journees_historique").select("date, client, lieu, code_postal, expertises_ids");
      if (error) console.warn("journees_historique :", error.message);
      else historique = (data ?? []) as LigneHistorique[];
    }
    journees = [...journees, ...journeesHistoriquesClient(historique, client.company ?? "", journees)].sort((a, b) => a.date.localeCompare(b.date));
    const idsHistoriques = historique.flatMap((l) => l.expertises_ids ?? []);

    // Corrections d'affectation des journées (Hub › Admin) : elles priment sur l'extraction.
    // Table absente ou migration 0109 pas jouée : on continue sans elles.
    let corrections: LigneCorrection[] = [];
    {
      const { data, error } = await admin.from("journees_corrections").select("journee_cle, date, client, lieu, requerants, requis, updated_at");
      if (error) console.warn("journees_corrections :", error.message);
      else corrections = (data ?? []) as LigneCorrection[];
    }
    const lireIndex = async () => corrigerIndex(await lireExpertisesParJournee(), corrections);

    if (body.action === "liste") {
      const cles = journees.map((j) => j.cle);
      const { data: fiches } = cles.length
        ? await admin.from("admin_journee_logistique").select("cle, fiche, maj_le").in("cle", cles)
        : { data: [] as any[] };
      const ficheDe = new Map((fiches ?? []).map((f: any) => [f.cle, f]));
      const passees = journees.some((j) => j.date < today);
      let index: IndexAvis = indexVide();
      let moyenne: ReturnType<typeof moyenneAvisdoc> = null;
      let erreurStats: string | undefined;
      if (passees) {
        try {
          index = await lireIndex();
          moyenne = moyenneAvisdoc(index, idsHistoriques);
        } catch (e) {
          console.error(e);
          erreurStats = "Statistiques indisponibles pour le moment.";
        }
      }
      return json({
        client: client.company,
        aujourdhui: today,
        erreurStats,
        moyenne,
        journees: journees.map((j) => ({
          cle: j.cle,
          date: j.date,
          lieu: j.lieu,
          salle: j.salle,
          acces: j.acces,
          contact: [j.contactNom, j.contactTel, j.contactEmail].filter(Boolean).join(" · "),
          creneaux: Math.max(1, j.numeros.length),
          historique: !!j.historique,
          passee: j.date < today,
          fiche: ficheDe.get(j.cle)?.fiche ?? null,
          ficheMajLe: ficheDe.get(j.cle)?.maj_le ?? null,
          stats: j.date < today && !erreurStats ? statsJournee(j, index) : null,
        })),
      });
    }

    if (body.action === "bilan") {
      const jour = /^\d{4}-\d{2}-\d{2}$/;
      const du = jour.test(String(body.du ?? "")) ? String(body.du) : "";
      const au = jour.test(String(body.au ?? "")) ? String(body.au) : "";
      const index = await lireIndex();
      const bilan = bilanPeriode(journees.filter((j) => j.date < today), index, du, au);
      return json({ client: client.company, bilan, moyenne: moyenneAvisdoc(index, idsHistoriques) });
    }

    if (body.action === "fiche") {
      const j = journees.find((x) => x.cle === body.cle);
      if (!j) return json({ error: "Journée introuvable." }, 404);
      if (j.date < today) return json({ error: "La journée est passée : la fiche n'est plus modifiable." }, 409);
      const { data: ex } = await admin.from("admin_journee_logistique").select("fiche").eq("cle", j.cle).maybeSingle();
      const fiche: Fiche = { ...nettoyerFiche(body.fiche, (ex?.fiche ?? {}) as Fiche, false), ...champsFiges(client.company ?? "", j.date) };
      const { error } = await admin.from("admin_journee_logistique").upsert({
        cle: j.cle, client_id: client.id, date: j.date, lieu: j.lieu, fiche, maj_par: email, maj_le: new Date().toISOString(),
      });
      if (error) throw error;
      return json({ ok: true, fiche });
    }

    return json({ error: "action inconnue" }, 400);
  } catch (e) {
    console.error(e);
    return json({ error: (e as Error).message ?? "Erreur serveur." }, 500);
  }
});
