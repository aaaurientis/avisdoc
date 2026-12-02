// Edge Function : Merx, l'agent commercial de prospection du Hub AvisDoc.
//
// Réservée aux comptes @avisdoc.fr (verify_jwt + contrôle du domaine, comme pappers-search) ET au module
// « merx » : tant qu'il n'est pas ouvert dans Admin › Droits d'accès, la fonction refuse.
//
// Actions (POST) :
//   { action: "chat", conversationId?, message }  → Merx répond ; s'il lance une recherche, la demande est
//                                                    créée et son identifiant est rendu.
//   { action: "traiter", demandeId? }             → exécute la demande (recherche ou approfondissement).
//   { action: "approfondir", prospectId }         → crée la demande d'approfondissement et l'exécute.
//   { action: "email", prospectId }               → rédige le brouillon de premier contact (rien n'est envoyé).
//   { action: "resumer_notes", prospectId?, clientId?, accountId? }
//                                                 → résume les notes du commercial pour la première page.
//   { action: "resumer_activite", prospectId?, clientId?, accountId?, empreinte }
//                                                 → « Où on en est » : résume toutes les actions de la fiche.
//                                                   Ouvert à toute l'équipe @avisdoc.fr, sans le module Merx.
//
// Déploiement :
//   supabase functions deploy merx
//   supabase secrets set ANTHROPIC_API_KEY=...

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { demandeSociete, runAgentTick } from "./agent.ts";
import { admin } from "./db.ts";
import { transcrire } from "./transcription.ts";
import { chercherTerrain, lireFiche, populationCommune } from "./consulter.ts";
import { causeLisible, complete, converse, model, type LlmUsage } from "./llm.ts";
import {
  ACTIVITE_SCHEMA,
  ACTIVITE_SYSTEM,
  activitePrompt,
  type ActiviteOut,
  CHAT_DU_CRM,
  CHAT_FAITS,
  CHAT_SYSTEM,
  DEBRIEF_SCHEMA,
  DEBRIEF_SYSTEM,
  debriefPrompt,
  type DebriefOut,
  EMAIL_CLIENT_SYSTEM,
  RESUME_SCHEMA,
  RESUME_SYSTEM,
  resumePrompt,
  type ResumeOut,
  EMAIL_SCHEMA,
  EMAIL_SYSTEM,
  emailClientPrompt,
  emailPrompt,
  type EmailOut,
  type CorrectionFiche,
  FICHE_SYSTEM,
  fichePourDiscussion,
  OUTIL_CORRECTIONS,
} from "./prompts.ts";

/**
 * Poursuivre un traitement après avoir répondu au navigateur.
 *
 * Supabase offre « EdgeRuntime.waitUntil » pour cela ; là où il n'existe pas, on se
 * contente de laisser la promesse vivre sa vie — l'essentiel est de ne pas la faire
 * attendre par la réponse HTTP.
 */
function enTacheDeFond(travail: Promise<unknown>): void {
  const rt = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
  if (rt?.waitUntil) rt.waitUntil(travail.catch(() => {}));
  else void travail.catch(() => {});
}


const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

// Depuis la migration 0079 (menu à 8 blocs), le droit s'appelle « commercial » ;
// « merx » reste accepté pour les comptes pas encore remappés. Depuis 0085, chaque CRM a son droit (Olivier, 09/11).
const MODULES = ["commercial", "merx", "crm_collectivites", "crm_mutuelles", "crm_intermediaires"];
const CRMS_FICHES = ["demarcher", "collectivites", "mutuelles", "intermediaires"];
const CHAT_TIMEOUT_MS = 30_000;

/** Le module est-il ouvert à cette personne ? Super-admin : tout ; sinon, sa ligne de admin_droits. */
async function peutMerx(email: string): Promise<boolean> {
  const sb = admin();
  const { data: sa } = await sb.from("admin_superadmins").select("email").ilike("email", email).maybeSingle();
  if (sa) return true;
  const { data: droits } = await sb.from("admin_droits").select("modules").ilike("email", email).maybeSingle();
  // Une personne non listée a les modules par défaut, qui ne comprennent pas Merx.
  return Array.isArray(droits?.modules) && droits.modules.some((m: string) => MODULES.includes(m));
}

/** Ce CRM est-il ouvert à cette personne ? Super-admin : tous ; « merx » (ancien droit) vaut CRM Entreprise. */
async function peutLeCrm(email: string, crm: string): Promise<boolean> {
  const sb = admin();
  const { data: sa } = await sb.from("admin_superadmins").select("email").ilike("email", email).maybeSingle();
  if (sa) return true;
  const { data: droits } = await sb.from("admin_droits").select("modules").ilike("email", email).maybeSingle();
  const modules: string[] = Array.isArray(droits?.modules) ? droits.modules : [];
  return modules.includes(DROIT_DU_CRM[crm]) || (crm === "demarcher" && modules.includes("merx"));
}
const DROIT_DU_CRM: Record<string, string> = { demarcher: "commercial", collectivites: "crm_collectivites", mutuelles: "crm_mutuelles", intermediaires: "crm_intermediaires" };

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });

  try {
    // Identité de l'appelant, à partir de son jeton.
    const authHeader = req.headers.get("Authorization") ?? "";
    const asUser = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_ANON_KEY") ?? "", {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userData } = await asUser.auth.getUser();
    const email = userData.user?.email ?? "";
    if (!email.toLowerCase().endsWith("@avisdoc.fr")) return json({ error: "Accès réservé aux comptes @avisdoc.fr." }, 403);
    if (!Deno.env.get("ANTHROPIC_API_KEY")) return json({ error: "ANTHROPIC_API_KEY non configurée." }, 500);

    const sb = admin();
    const body = await req.json().catch(() => ({}));

    // ── « Où on en est » : résumer les actions d'une fiche ───────────────
    // Ouvert à toute l'équipe (Olivier, 12/10 : « il est pour tout le monde, il faut
    // l'ouvrir à tous les commerciaux »). Il se range sur la fiche la plus avancée.
    if (body.action === "resumer_activite") {
      const cles = [
        body.prospectId ? `prospect_id.eq.${body.prospectId}` : "",
        body.clientId ? `client_id.eq.${body.clientId}` : "",
        body.accountId ? `account_id.eq.${body.accountId}` : "",
      ].filter(Boolean);
      if (cles.length === 0) return json({ error: "Fiche non précisée." }, 400);
      const [table, id] = body.accountId
        ? ["admin_accounts", body.accountId]
        : body.clientId
          ? ["admin_clients", body.clientId]
          : ["admin_prospects", body.prospectId];
      const colonneNom = table === "admin_clients" ? "company" : "name";

      const [{ data: fiche }, { data: actions }] = await Promise.all([
        sb.from(table).select(colonneNom).eq("id", id).maybeSingle(),
        sb
          .from("admin_echanges")
          .select("kind, titre, detail, au, par, prevu, traite_le, resultat, avec")
          .or(cles.join(","))
          .order("au"),
      ]);
      if (!fiche) return json({ error: "Fiche introuvable." }, 404);
      const nom = String((fiche as Record<string, unknown>)[colonneNom] ?? "");
      const lues = (actions ?? []) as {
        kind: string; titre: string; detail: string | null; au: string; par: string;
        prevu: boolean; traite_le: string | null; resultat: string | null; avec: string | null;
      }[];
      if (lues.length === 0) {
        await sb.from(table).update({ resume_activite: null }).eq("id", id);
        return json({ resume: null });
      }

      const { data: demande } = await sb
        .from("admin_merx_demandes")
        .insert({ kind: "recherche", request: `Où on en est — ${nom}`, requested_by: email, status: "en_cours", started_at: new Date().toISOString() })
        .select("id")
        .single();

      let usage: LlmUsage = { inputTokens: 0, outputTokens: 0, webSearches: 0 };
      try {
        const out = await complete<ActiviteOut>(
          activitePrompt(
            nom,
            lues.map((a) => ({
              au: a.au, genre: a.kind, prevu: a.prevu, fait: Boolean(a.traite_le), resultat: a.resultat,
              avec: a.avec, titre: a.titre, detail: a.detail, par: a.par,
            })),
            new Date().toLocaleString("fr-FR", { dateStyle: "full", timeStyle: "short", timeZone: "Europe/Paris" }),
          ),
          ACTIVITE_SCHEMA as unknown as Record<string, unknown>,
          { system: ACTIVITE_SYSTEM, usage: "email", timeoutMs: 40_000, onUsage: (u) => (usage = u) },
        );
        const resume = { texte: String(out.texte ?? "").trim(), empreinte: String(body.empreinte ?? ""), au: new Date().toISOString() };
        await sb.from(table).update({ resume_activite: resume }).eq("id", id);
        if (demande) {
          await sb
            .from("admin_merx_demandes")
            .update({ status: "terminee", usage, model: model("email"), finished_at: new Date().toISOString() })
            .eq("id", demande.id);
        }
        return json({ resume });
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        if (demande) {
          await sb
            .from("admin_merx_demandes")
            .update({ status: "echec", message, usage, model: model("email"), finished_at: new Date().toISOString() })
            .eq("id", demande.id);
        }
        console.error("resumer", e);
        return json({ error: `Le résumé n'a pas pu être fait : ${causeLisible(e)}. Il sera retenté à la prochaine ouverture.` }, 500);
      }
    }

    // Tout le reste de Merx reste réservé au bloc « commercial » (ex-module « merx »).
    if (!(await peutMerx(email))) return json({ error: "Votre compte n'a pas accès à Merx : demandez à un administrateur d'ouvrir le droit « Commercial »." }, 403);

    // ── Traiter une demande en attente ───────────────────────────────────
    if (body.action === "traiter") {
      const { processed } = await runAgentTick(sb, body.demandeId);
      return json({ processed });
    }

    // ── Approfondir une fiche ────────────────────────────────────────────
    if (body.action === "approfondir") {
      if (!body.prospectId) return json({ error: "Fiche non précisée." }, 400);
      const { data: p } = await sb.from("admin_prospects").select("id, name").eq("id", body.prospectId).maybeSingle();
      if (!p) return json({ error: "Fiche introuvable." }, 404);
      const { data: demande, error } = await sb
        .from("admin_merx_demandes")
        .insert({ kind: "approfondissement", request: p.name, prospect_id: p.id, requested_by: email })
        .select("id")
        .single();
      if (error) return json({ error: error.message }, 500);
      // On répond tout de suite et le travail se poursuit côté serveur : un
      // approfondissement dure une à deux minutes, et le commercial change d'écran
      // entre-temps. Tant que la fonction attendait la fin pour répondre, quitter la
      // page coupait la connexion — et le travail avec.
      enTacheDeFond(runAgentTick(sb, demande.id));
      return json({ demandeId: demande.id, enCours: true });
    }

    // ── Compléter une fiche sans modèle ──────────────────────────────────
    // Le registre, Pappers et la fiche d'établissement : deux secondes et presque rien,
    // là où un approfondissement coûte douze centimes et une trentaine de secondes.
    // C'est ce qu'il faut aux fiches d'avant, créées quand la recherche ne rendait
    // qu'un nom et une ville.
    if (body.action === "completer") {
      if (!body.prospectId) return json({ error: "Fiche non précisée." }, 400);
      const { data: p } = await sb.from("admin_prospects").select("id, name").eq("id", body.prospectId).maybeSingle();
      if (!p) return json({ error: "Fiche introuvable." }, 404);
      const { data: demande, error } = await sb
        .from("admin_merx_demandes")
        .insert({ kind: "completion", request: p.name, prospect_id: p.id, requested_by: email })
        .select("id")
        .single();
      if (error) return json({ error: error.message }, 500);
      enTacheDeFond(runAgentTick(sb, demande.id));
      return json({ demandeId: demande.id, enCours: true });
    }

    // ── Rédiger l'e-mail de premier contact ──────────────────────────────
    // Merx écrit un brouillon à partir de la seule fiche ; le commercial l'envoie lui-même.
    if (body.action === "email") {
      if (!body.prospectId) return json({ error: "Fiche non précisée." }, 400);
      const { data: p } = await sb
        .from("admin_prospects")
        .select("id, name, legal_name, city, activity, rationale, approach, contact_name, contact_role, contact_email, headcount_band, open_establishments, score")
        .eq("id", body.prospectId)
        .maybeSingle();
      if (!p) return json({ error: "Fiche introuvable." }, 404);

      const { data: demande } = await sb
        .from("admin_merx_demandes")
        .insert({ kind: "email", request: p.name, prospect_id: p.id, requested_by: email, status: "en_cours", started_at: new Date().toISOString() })
        .select("id")
        .single();

      let usage: LlmUsage = { inputTokens: 0, outputTokens: 0, webSearches: 0 };
      try {
        const signature = String(body.signature ?? "").trim() || email;
        const out = await complete<EmailOut>(
          emailPrompt(p as never, signature, {
            intention: String(body.intention ?? "").trim().slice(0, 1000),
            nom: String(body.destinataireNom ?? "").trim().slice(0, 120),
            fonction: String(body.destinataireFonction ?? "").trim().slice(0, 200),
          }),
          EMAIL_SCHEMA as unknown as Record<string, unknown>,
          { system: EMAIL_SYSTEM, usage: "email", timeoutMs: 40_000, onUsage: (u) => (usage = u) },
        );
        if (demande) {
          await sb
            .from("admin_merx_demandes")
            .update({
              status: "terminee",
              usage,
              model: model("email"),
              finished_at: new Date().toISOString(),
              // Le brouillon se garde : la fiche doit pouvoir le rouvrir.
              objet: out.objet,
              corps: out.corps,
            })
            .eq("id", demande.id);
        }
        return json({ objet: out.objet, corps: out.corps, destinataire: p.contact_email ?? null });
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        if (demande) {
          await sb
            .from("admin_merx_demandes")
            .update({ status: "echec", message, usage, model: model("email"), finished_at: new Date().toISOString() })
            .eq("id", demande.id);
        }
        return json({ error: "Le brouillon n'a pas pu être écrit. Vous pouvez réessayer." }, 500);
      }
    }

    // ── Écrire à un client ───────────────────────────────────────────────
    if (body.action === "email_client") {
      if (!body.accountId) return json({ error: "Fiche non précisée." }, 400);
      const intention = String(body.intention ?? "").trim();
      if (!intention) return json({ error: "Dites d'abord ce que vous voulez leur écrire." }, 400);

      const { data: a } = await sb
        .from("admin_accounts")
        .select("id, name, sector, signed_on, client_id")
        .eq("id", body.accountId)
        .maybeSingle();
      if (!a) return json({ error: "Fiche introuvable." }, 404);

      // L'affaire du Pipeline porte le chiffre et les interlocuteurs ; le fichier client, le nom.
      const { data: affaire } = a.client_id
        ? await sb.from("admin_clients").select("ville, jours, depistes, orientes").eq("id", a.client_id).maybeSingle()
        : { data: null };
      const { data: contact } = a.client_id
        ? await sb
            .from("admin_client_contacts")
            .select("prenom, nom, role, email")
            .eq("client_id", a.client_id)
            .limit(1)
            .maybeSingle()
        : { data: null };

      // Tout ce qu'on a noté avec eux, d'un côté comme de l'autre du passage au fichier client.
      const ou = [`account_id.eq.${a.id}`, a.client_id ? `client_id.eq.${a.client_id}` : ""].filter(Boolean).join(",");
      const { data: fil } = await sb
        .from("admin_echanges")
        .select("kind, titre, detail, au")
        .or(ou)
        .order("au", { ascending: false })
        .limit(12);

      const { data: demande, error: erreurDemande } = await sb
        .from("admin_merx_demandes")
        .insert({
          kind: "email",
          request: `${a.name} — ${intention}`,
          account_id: a.id,
          requested_by: email,
          status: "en_cours",
          started_at: new Date().toISOString(),
        })
        .select("id")
        .single();
      // Une demande non enregistrée, c'est un coût jamais compté : on le dit plutôt
      // que de laisser l'e-mail sortir comme si de rien n'était.
      if (erreurDemande) console.error("email_client : demande non enregistrée —", erreurDemande.message);

      let usage: LlmUsage = { inputTokens: 0, outputTokens: 0, webSearches: 0 };
      try {
        const signature = String(body.signature ?? "").trim() || email;
        const out = await complete<EmailOut>(
          emailClientPrompt(
            {
              nom: a.name,
              secteur: a.sector,
              clientDepuis: a.signed_on,
              journees: affaire?.jours ?? null,
              depistes: affaire?.depistes ?? null,
              orientes: affaire?.orientes ?? null,
              ville: affaire?.ville ?? null,
              // La personne choisie dans la fenêtre « Mail », sinon le premier contact de l'affaire.
              contact: String(body.destinataireNom ?? "").trim()
                ? { nom: String(body.destinataireNom).trim().slice(0, 120), role: String(body.destinataireFonction ?? "").trim().slice(0, 200) || null }
                : contact
                  ? { nom: [contact.prenom, contact.nom].filter(Boolean).join(" "), role: contact.role ?? null }
                  : null,
            },
            intention,
            (fil ?? []).map((e) => ({
              quand: new Date(e.au as string).toLocaleDateString("fr-FR"),
              genre: String(e.kind),
              titre: String(e.titre ?? ""),
              detail: (e.detail as string | null) ?? null,
            })),
            signature,
          ),
          EMAIL_SCHEMA as unknown as Record<string, unknown>,
          { system: EMAIL_CLIENT_SYSTEM, usage: "email", timeoutMs: 40_000, onUsage: (u) => (usage = u) },
        );
        if (demande) {
          await sb
            .from("admin_merx_demandes")
            .update({
              status: "terminee",
              usage,
              model: model("email"),
              finished_at: new Date().toISOString(),
              objet: out.objet,
              corps: out.corps,
            })
            .eq("id", demande.id);
        }
        return json({ objet: out.objet, corps: out.corps, destinataire: contact?.email ?? null });
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        if (demande) {
          await sb
            .from("admin_merx_demandes")
            .update({ status: "echec", message, usage, model: model("email"), finished_at: new Date().toISOString() })
            .eq("id", demande.id);
        }
        return json({ error: "Le brouillon n'a pas pu être écrit. Vous pouvez réessayer." }, 500);
      }
    }

    // ── Transcrire une note dictée ───────────────────────────────────────
    if (body.action === "transcrire") {
      if (!body.noteId) return json({ error: "Note non précisée." }, 400);
      const cle = Deno.env.get("OPENAI_API_KEY");
      if (!cle) return json({ error: "La clé de transcription n'est pas configurée sur le projet." }, 500);

      const { data: note } = await sb
        .from("admin_notes_dictees")
        .select("id, audio_path, statut, transcription")
        .eq("id", body.noteId)
        .maybeSingle();
      if (!note) return json({ error: "Note introuvable." }, 404);
      // Déjà faite : on rend ce qu'on a plutôt que de repayer une transcription.
      if (note.transcription) return json({ transcription: note.transcription, deja: true });
      if (!note.audio_path) return json({ error: "Cette note n'a pas d'enregistrement." }, 400);

      try {
        const { data: fichier, error: erreurFichier } = await sb.storage.from("admin-dictee").download(note.audio_path as string);
        if (erreurFichier || !fichier) throw new Error("L'enregistrement n'a pas pu être lu.");

        const texte = await transcrire(fichier, cle);
        await sb
          .from("admin_notes_dictees")
          .update({ transcription: texte, statut: "transcrite", message: null })
          .eq("id", note.id);
        return json({ transcription: texte });
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        // Le motif est gardé sur la note : le commercial doit savoir pourquoi, et
        // décider s'il redicte ou s'il réessaie.
        await sb.from("admin_notes_dictees").update({ statut: "echec", message }).eq("id", note.id);
        return json({ error: message }, 500);
      }
    }

    // ── Transcrire une question posée de vive voix ───────────────────────
    //
    // Rien n'est stocké : une question dictée au volant n'a pas à être archivée.
    // L'audio arrive encodé dans la demande, il est transcrit, et il disparaît.
    // C'est pourquoi la durée est courte — au-delà, c'est un débrief, qui lui se garde.
    if (body.action === "transcrire_question") {
      const cle = Deno.env.get("OPENAI_API_KEY");
      if (!cle) return json({ error: "La clé de transcription n'est pas configurée sur le projet." }, 500);
      const encode = String(body.audio ?? "");
      const type = String(body.type ?? "audio/webm");
      if (!encode) return json({ error: "Aucun enregistrement reçu." }, 400);

      try {
        const octets = Uint8Array.from(atob(encode), (c) => c.charCodeAt(0));
        // Une minute de parole pèse environ 1,2 Mo : au-delà de 3 Mo, ce n'est plus
        // une question, et l'encodage alourdirait trop la demande.
        if (octets.byteLength > 3_000_000) {
          return json({ error: "Question trop longue. Posez-la en moins d'une minute, ou passez par le Débrief." }, 400);
        }
        const texte = await transcrire(new Blob([octets], { type }), cle);
        return json({ texte });
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : "La transcription a échoué." }, 500);
      }
    }

    // ── Débrief : ce que le commercial raconte en sortant ────────────────
    if (body.action === "debrief") {
      const texte = String(body.texte ?? "").trim();
      if (texte.length < 20) return json({ error: "Racontez d'abord ce qui s'est passé." }, 400);

      // Ses fiches, pour que Merx rattache ce qu'il raconte à la bonne entreprise.
      const [prospects, affaires, comptes, stages, terrain] = await Promise.all([
        sb.from("admin_prospects").select("id, name, city").is("deleted_at", null).limit(300),
        sb.from("admin_clients").select("id, company, ville").is("deleted_at", null).neq("crm", "espace").limit(300),
        sb.from("admin_accounts").select("id, name").is("deleted_at", null).limit(300),
        sb.from("admin_pipeline_stages").select("label").order("position"),
        sb.from("admin_terrain").select("nature, famille").is("deleted_at", null).not("famille", "is", null).limit(400),
      ]);

      const fiches = [
        ...(prospects.data ?? []).map((p) => ({ type: "prospect", id: p.id as string, nom: p.name as string, ville: (p.city as string) ?? null })),
        ...(affaires.data ?? []).map((c) => ({ type: "affaire", id: c.id as string, nom: c.company as string, ville: (c.ville as string) ?? null })),
        ...(comptes.data ?? []).map((a) => ({ type: "client", id: a.id as string, nom: a.name as string, ville: null })),
      ];

      // Les familles déjà en usage : on range avec les mêmes mots plutôt que d'en inventer.
      const familles = { objection: [] as string[], mouche: [] as string[] };
      for (const t of terrain.data ?? []) {
        const bac = t.nature === "objection" ? familles.objection : familles.mouche;
        const f = String(t.famille);
        if (!bac.includes(f)) bac.push(f);
      }

      const { data: demande } = await sb
        .from("admin_merx_demandes")
        .insert({ kind: "recherche", request: `Débrief — ${texte.slice(0, 60)}…`, requested_by: email, status: "en_cours", started_at: new Date().toISOString() })
        .select("id")
        .single();

      let usage: LlmUsage = { inputTokens: 0, outputTokens: 0, webSearches: 0 };
      try {
        const out = await complete<DebriefOut>(
          debriefPrompt(
            texte,
            fiches,
            (stages.data ?? []).map((s) => String(s.label)),
            familles,
            new Date().toLocaleDateString("fr-FR", { weekday: "long", year: "numeric", month: "long", day: "numeric" }),
          ),
          DEBRIEF_SCHEMA as unknown as Record<string, unknown>,
          { system: DEBRIEF_SYSTEM, usage: "email", timeoutMs: 90_000, onUsage: (u) => (usage = u) },
        );
        if (demande) {
          await sb
            .from("admin_merx_demandes")
            .update({ status: "terminee", usage, model: model("email"), finished_at: new Date().toISOString() })
            .eq("id", demande.id);
        }
        // On ne croit pas le modèle sur parole quant aux identifiants : s'il rattache
        // à une fiche qui n'existe pas, l'écran afficherait « fiche reconnue » sans
        // qu'on puisse jamais la retrouver. On vérifie, et on efface ce qui est faux —
        // l'entreprise redevient alors une nouvelle, qu'on proposera de créer.
        const connus = new Set(fiches.map((f) => `${f.type}:${f.id}`));
        for (const e of out.entreprises ?? []) {
          if (e.fiche_id && !connus.has(`${e.fiche_type}:${e.fiche_id}`)) {
            e.fiche_id = "";
            e.fiche_type = "";
            if (!e.a_creer) e.a_creer = "prospect";
          }
        }

        // Rien n'est écrit ici : le commercial valide à l'écran, puis l'application enregistre.
        return json(out);
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        if (demande) {
          await sb
            .from("admin_merx_demandes")
            .update({ status: "echec", message, usage, model: model("email"), finished_at: new Date().toISOString() })
            .eq("id", demande.id);
        }
        return json({ error: "Merx n'a pas pu lire ce débrief. Vous pouvez réessayer." }, 500);
      }
    }

    // ── Résumer les notes d'une fiche ────────────────────────────────────
    // Toutes les identités de l'entreprise (prospect → affaire → client) : une note
    // prise en Prospection compte encore une fois l'entreprise devenue cliente. Le
    // résumé se range sur la plus avancée, celle que la fiche affiche.
    if (body.action === "resumer_notes") {
      const cles = [
        body.prospectId ? `prospect_id.eq.${body.prospectId}` : "",
        body.clientId ? `client_id.eq.${body.clientId}` : "",
        body.accountId ? `account_id.eq.${body.accountId}` : "",
      ].filter(Boolean);
      if (cles.length === 0) return json({ error: "Fiche non précisée." }, 400);
      const [table, id] = body.accountId
        ? ["admin_accounts", body.accountId]
        : body.clientId
          ? ["admin_clients", body.clientId]
          : ["admin_prospects", body.prospectId];
      const colonneNom = table === "admin_clients" ? "company" : "name";

      const [{ data: fiche }, { data: notes }] = await Promise.all([
        sb.from(table).select(colonneNom).eq("id", id).maybeSingle(),
        sb.from("admin_echanges").select("titre, detail, au, created_at").or(cles.join(",")).eq("kind", "note").not("detail", "is", null).order("au"),
      ]);
      if (!fiche) return json({ error: "Fiche introuvable." }, 404);
      const nom = String((fiche as Record<string, unknown>)[colonneNom] ?? "");
      const lues = (notes ?? []).filter((n) => String(n.detail ?? "").trim());
      if (lues.length === 0) {
        await sb.from(table).update({ resume_notes: null }).eq("id", id);
        return json({ resume: null });
      }
      const derniere = lues.map((n) => String(n.created_at)).sort().at(-1)!;

      const { data: demande } = await sb
        .from("admin_merx_demandes")
        .insert({ kind: "recherche", request: `Résumé des notes — ${nom}`, requested_by: email, status: "en_cours", started_at: new Date().toISOString() })
        .select("id")
        .single();

      let usage: LlmUsage = { inputTokens: 0, outputTokens: 0, webSearches: 0 };
      try {
        const out = await complete<ResumeOut>(
          resumePrompt(nom, lues.map((n) => ({ au: String(n.au), titre: String(n.titre), detail: String(n.detail) }))),
          RESUME_SCHEMA as unknown as Record<string, unknown>,
          { system: RESUME_SYSTEM, usage: "email", timeoutMs: 40_000, onUsage: (u) => (usage = u) },
        );
        const resume = {
          points: (out.points ?? []).map((x) => String(x).trim()).filter(Boolean),
          nb: lues.length,
          derniere,
          au: new Date().toISOString(),
        };
        await sb.from(table).update({ resume_notes: resume }).eq("id", id);
        if (demande) {
          await sb
            .from("admin_merx_demandes")
            .update({ status: "terminee", usage, model: model("email"), finished_at: new Date().toISOString() })
            .eq("id", demande.id);
        }
        return json({ resume });
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        if (demande) {
          await sb
            .from("admin_merx_demandes")
            .update({ status: "echec", message, usage, model: model("email"), finished_at: new Date().toISOString() })
            .eq("id", demande.id);
        }
        console.error("resumer", e);
        return json({ error: `Le résumé n'a pas pu être fait : ${causeLisible(e)}. Il sera retenté à la prochaine ouverture.` }, 500);
      }
    }

    // ── Parler à Merx d'une fiche ────────────────────────────────────────
    // Olivier, 21/10 : « si la fiche n'est pas assez bonne ou si des erreurs sont
    // constatées, on peut reprendre avec lui ». Merx vérifie et PROPOSE ; le commercial
    // applique, depuis l'écran. Rien n'est écrit ici sur la fiche.
    if (body.action === "fiche_discuter") {
      if (!body.prospectId) return json({ error: "Fiche non précisée." }, 400);
      const messages = (Array.isArray(body.messages) ? body.messages : [])
        .filter((m: { role?: string; content?: unknown }) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim())
        .slice(-20)
        .map((m: { role: "user" | "assistant"; content: string }) => ({ role: m.role, content: m.content.slice(0, 4000) }));
      if (!messages.length || messages[messages.length - 1].role !== "user") return json({ error: "Message vide." }, 400);
      const { data: p } = await sb
        .from("admin_prospects")
        .select("id, name, legal_name, siren, city, department, activity, website, contact_name, contact_role, contact_phone, contact_email, head_office, leaders, personnes, open_establishments, site_contacts, dossier")
        .eq("id", body.prospectId)
        .maybeSingle();
      if (!p) return json({ error: "Fiche introuvable." }, 404);

      // Comptée avec les compléments de fiche, pour l'écran des coûts.
      const { data: demande } = await sb
        .from("admin_merx_demandes")
        .insert({ kind: "completion", request: `Discussion — ${p.name}`, prospect_id: p.id, requested_by: email, status: "en_cours", started_at: new Date().toISOString() })
        .select("id")
        .single();
      let usage: LlmUsage = { inputTokens: 0, outputTokens: 0, webSearches: 0 };
      const corrections: CorrectionFiche[] = [];
      try {
        const [premier, ...suite] = messages;
        const reponse = await converse(
          [{ role: "user", content: `${fichePourDiscussion(p)}\n\n${premier.content}` }, ...suite],
          {
            system: FICHE_SYSTEM,
            model: model("chat"),
            timeoutMs: 120_000,
            webSearch: { maxUses: 5 },
            onUsage: (u) => (usage = u),
            tools: [OUTIL_CORRECTIONS as never],
            runTool: async (_name, input) => {
              const liste = ((input as { corrections?: CorrectionFiche[] })?.corrections ?? []).slice(0, 10);
              corrections.push(...liste);
              return "Corrections présentées au commercial : c'est lui qui les applique, ou non.";
            },
          },
        );
        if (demande) await sb.from("admin_merx_demandes").update({ status: "terminee", usage, model: model("chat"), finished_at: new Date().toISOString() }).eq("id", demande.id);
        return json({ reponse, corrections });
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        if (demande) await sb.from("admin_merx_demandes").update({ status: "echec", message, usage, model: model("chat"), finished_at: new Date().toISOString() }).eq("id", demande.id);
        console.error("fiche_discuter", e);
        return json({ error: `Merx n'a pas pu répondre : ${causeLisible(e)}.` }, 500);
      }
    }

    // ── Chat ─────────────────────────────────────────────────────────────
    if (body.action === "chat") {
      const message = String(body.message ?? "").trim();
      // Le CRM de la page Merx (?crm=…) : les fiches de ses recherches y sont rangées ; sinon, CRM Entreprise.
      const crmDuChat = CRMS_FICHES.includes(body.crm) ? String(body.crm) : "demarcher";
      if (!message) return json({ error: "Message vide." }, 400);
      if (!(await peutLeCrm(email, crmDuChat))) return json({ error: "Votre compte n'a pas accès à ce CRM : demandez à un administrateur de le cocher dans Droits d'accès." }, 403);

      // Conversation : celle indiquée (et à cette personne), sinon une nouvelle.
      let conversationId: string | null = body.conversationId ?? null;
      let history: { role: "user" | "assistant"; content: string }[] = [];
      if (conversationId) {
        const { data } = await sb
          .from("admin_merx_conversations")
          .select("id, messages, owner_email, crm")
          .eq("id", conversationId)
          .maybeSingle();
        if (!data || data.owner_email.toLowerCase() !== email.toLowerCase()) return json({ error: "Conversation introuvable." }, 404);
        // Une conversation reste dans son CRM (Olivier, 30/11) : on ne la poursuit pas depuis un autre.
        if ((data.crm ?? "demarcher") !== crmDuChat) return json({ error: "Cette conversation appartient à un autre CRM : ouvrez une nouvelle conversation." }, 409);
        history = ((data.messages ?? []) as { role: "user" | "assistant"; content: string }[]).map((m) => ({ role: m.role, content: m.content }));
      } else {
        const { data, error } = await sb
          .from("admin_merx_conversations")
          .insert({ owner_email: email, title: message.slice(0, 80), messages: [], crm: crmDuChat })
          .select("id")
          .single();
        if (error) return json({ error: error.message }, 500);
        conversationId = data.id;
      }

      // Merx répond ; s'il appelle l'outil, la demande est créée et traitée par un second appel de l'écran.
      let demandeId: string | null = null;
      const reply = await converse([...history, { role: "user", content: message }], {
        system: `${CHAT_SYSTEM}\n\n${CHAT_FAITS}\n\n${CHAT_DU_CRM[crmDuChat]}`,
        model: model("chat"),
        timeoutMs: CHAT_TIMEOUT_MS,
        // Les questions de fait (population, maire, effectif…) : comme « Parler à Merx » sur une fiche.
        webSearch: { maxUses: 3 },
        tools: [
          {
            name: "population_commune",
            description: "La population officielle d'une commune française (source : État, geo.api.gouv.fr). À appeler dès qu'on te demande combien d'habitants compte une commune.",
            inputSchema: {
              type: "object",
              additionalProperties: false,
              required: ["commune"],
              properties: {
                commune: { type: "string", description: "Le nom de la commune (« Charleville-Mézières »)." },
                departement: { type: "string", description: "Le code du département s'il est connu (« 08 »), pour départager deux homonymes. Sinon vide." },
              },
            },
          },
          {
            name: "lancer_recherche",
            description:
              "Lance une recherche d'entreprises : tout de suite pour une demande du panneau ou une demande claire ; après son « oui » pour une demande floue que tu as reformulée. type « societe » : les agences d'une société nommée, elles seules. type « metier » : des entreprises d'un métier.",
            inputSchema: {
              type: "object",
              additionalProperties: false,
              required: ["type"],
              properties: {
                type: { type: "string", enum: ["societe", "metier"], description: "« societe » : une société nommée. « metier » : un métier." },
                societe: { type: "string", description: "Pour type « societe » : le nom de la société, tel que le commercial l'a dit." },
                metier: { type: "string", description: "Pour type « metier » : le métier et la taille, en une phrase (« entreprises de BTP de plus de 50 salariés »)." },
                zone: { type: "string", description: "La zone dite par le commercial (« Bretagne », « Rennes »). VIDE = toute la France." },
                nombre: { type: "number", description: "Combien de fiches NOUVELLES ajouter : 100 par défaut, 300 au plus." },
                claire: { type: "boolean", description: "Vrai si la demande, écrite par le commercial, était claire et que tu la lances sans la faire valider." },
              },
            },
          },
          {
            name: "lire_fiche",
            description:
              "Va chercher ce qu'on sait d'une entreprise : son identité, sa note, et le dossier commercial (accroche, arguments, objections, offre) s'il a été monté. À appeler DÈS QUE le commercial nomme une entreprise — on ne conseille pas sur une entreprise sans avoir relu sa fiche.",
            inputSchema: {
              type: "object",
              additionalProperties: false,
              required: ["nom"],
              properties: { nom: { type: "string", description: "Le nom de l'entreprise, même approximatif." } },
            },
          },
          {
            name: "chercher_dans_le_terrain",
            description:
              "Cherche dans ce que l'équipe a appris sur le terrain : les objections déjà entendues avec leurs réponses, et les arguments qui ont porté. À appeler quand le commercial parle d'une objection, demande quoi répondre, ou cherche un argument.",
            inputSchema: {
              type: "object",
              additionalProperties: false,
              required: ["sujet"],
              properties: { sujet: { type: "string", description: "Le sujet, en quelques mots : « médecine du travail », « trop cher », « réseau d'aval »…" } },
            },
          },
        ],
        runTool: async (name, input) => {
          if (name === "lancer_recherche") {
            // La validation se vérifie ICI, pas seulement dans la consigne : sans un « oui »
            // du commercial juste après une reformulation de Merx, rien ne part (19/10).
            // Trois cas acceptés (Olivier, 19/10) : la demande vient du panneau ; Merx la
            // déclare claire ; ou le commercial a dit « oui » après une reformulation.
            const p = (input ?? {}) as { type?: string; societe?: string; metier?: string; zone?: string; nombre?: number; claire?: boolean };
            const derniereDeMerx = [...history].reverse().find((m) => m.role === "assistant")?.content ?? "";
            const oui = /^\s*(oui|ouais|yes|ok|okay|d'?accord|vas[- ]y|go|lance|valid|parfait|exact|c'?est (bien )?(ça|ca|bon)|tout à fait|absolument)\b/i.test(message);
            const duPanneau = message.startsWith("Recherche du panneau :");
            const suite = /\b(suivant|suivantes|encore|plus de fiches|mets[- ]m'en|\d{3})\b/i.test(message);
            if (!duPanneau && !p.claire && !suite && !(oui && derniereDeMerx.includes("?"))) {
              return "Pas encore validé. Si la demande est claire, relance avec « claire » = vrai ; sinon reformule-la en une phrase et demande « Est-ce bien ce que vous cherchez ? ».";
            }
            const nombre = Math.min(300, Math.max(1, Math.round(Number(p.nombre) || 100)));
            const zone = String(p.zone ?? "").trim();
            let demande: string;
            if (p.type === "societe") {
              const societe = String(p.societe ?? "").trim();
              if (!societe) return "Recherche refusée : le nom de la société manque.";
              // Le nom de la société ne doit jamais devenir un métier (agent.ts, demandeSociete).
              demande = demandeSociete(societe, zone, nombre);
            } else if (p.type === "metier") {
              const metier = String(p.metier ?? "").trim();
              if (!metier) return "Recherche refusée : le métier manque. Demande-lui quel métier il vise.";
              demande = `${metier}${zone ? ` — ${zone}` : " — dans toute la France"}${nombre !== 100 ? ` (${nombre} fiches)` : ""}`;
            } else {
              return "Recherche refusée : précise « type » = « societe » ou « metier ».";
            }
            const { data, error } = await sb
              .from("admin_merx_demandes")
              .insert({ kind: "recherche", request: demande, conversation_id: conversationId, requested_by: email, crm: crmDuChat })
              .select("id")
              .single();
            if (error) return `La recherche n'a pas pu être enregistrée : ${error.message}`;
            demandeId = data.id;
            return `Recherche enregistrée : « ${demande} ». Elle est en cours ; ses résultats arriveront dans Prospection.`;
          }

          if (name === "population_commune") {
            const p = (input ?? {}) as { commune?: string; departement?: string };
            return await populationCommune(String(p.commune ?? ""), String(p.departement ?? ""));
          }

          if (name === "lire_fiche") {
            const nom = String((input as { nom?: string })?.nom ?? "").trim();
            if (!nom) return "Aucun nom donné.";
            return await lireFiche(sb, nom);
          }

          if (name === "chercher_dans_le_terrain") {
            const sujet = String((input as { sujet?: string })?.sujet ?? "").trim();
            return await chercherTerrain(sb, sujet);
          }

          return "Outil inconnu.";
        },
      });

      const messages = [
        ...history,
        { role: "user", content: message, at: new Date().toISOString() },
        { role: "assistant", content: reply, at: new Date().toISOString() },
      ];
      await sb.from("admin_merx_conversations").update({ messages }).eq("id", conversationId);

      return json({ conversationId, reply, demandeId });
    }

    return json({ error: "Action inconnue." }, 400);
  } catch (e) {
    console.error(e);
    const cause = causeLisible(e);
    return json({ error: `${cause.charAt(0).toUpperCase()}${cause.slice(1)}.` }, 500);
  }
});
