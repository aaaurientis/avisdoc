// Accès Supabase pour les inscriptions d'infirmières requérantes.
// Les LECTURES passent par la RLS admin ; les ÉCRITURES (transitions) passent
// par des Edge Functions (service_role), jamais en direct.

/* eslint-disable @typescript-eslint/no-explicit-any */
import { supabaseAdmin as sb } from "../data/supabaseAdmin";
import type {
  ReqContrat,
  ReqDossier,
  ReqHistoriqueItem,
  ReqInscription,
  ReqPiece,
} from "./types";

function toInscription(r: any): ReqInscription {
  return {
    id: r.id,
    nom: r.nom,
    prenom: r.prenom,
    email: r.email,
    telephone: r.telephone ?? null,
    rpps: r.rpps ?? null,
    identiteSource: r.identite_source ?? null,
    etat: r.etat,
    motif: r.motif ?? null,
    authUserId: r.auth_user_id ?? null,
    inviteExpireLe: r.invite_expire_le ?? null,
    derniereActionLe: r.derniere_action_le,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    adresse: r.adresse ?? null,
    codePostal: r.code_postal ?? null,
    ville: r.ville ?? null,
    lat: typeof r.lat === "number" ? r.lat : null,
    lng: typeof r.lng === "number" ? r.lng : null,
    civilite: r.civilite ?? null,
    profession: r.profession ?? null,
    dateNaissance: r.date_naissance ?? null,
    lieuNaissance: r.lieu_naissance ?? null,
    infosCompletes: !!r.infos_completes,
    rcpAssureur: r.rcp_assureur ?? null,
    rcpPolice: r.rcp_police ?? null,
    rcpDateFin: r.rcp_date_fin ?? null,
    formationVideoCouverture: r.formation_video_couverture ?? 0,
    formationVideoVueLe: r.formation_video_vue_le ?? null,
    formationPdfsVus: r.formation_pdfs_vus ?? {},
    formationTermineeLe: r.formation_terminee_le ?? null,
    quizScore: r.quiz_score ?? null,
    quizTotal: r.quiz_total ?? null,
    quizTentatives: r.quiz_tentatives ?? 0,
    quizReussiLe: r.quiz_reussi_le ?? null,
  };
}

function toPiece(r: any): ReqPiece {
  return {
    id: r.id,
    inscriptionId: r.inscription_id,
    type: r.type,
    version: r.version ?? 1,
    etat: r.etat,
    storagePath: r.storage_path ?? null,
    assureur: r.assureur ?? null,
    police: r.police ?? null,
    dateEmission: r.date_emission ?? null,
    dateFin: r.date_fin ?? null,
    codeUrssafVerifie: r.code_urssaf_verifie ?? null,
    anneeInscription: typeof r.annee_inscription === "number" ? r.annee_inscription : null,
    motif: r.motif ?? null,
    deposeeLe: r.deposee_le,
    controleeLe: r.controlee_le ?? null,
    controleePar: r.controlee_par ?? null,
  };
}

function toContrat(r: any): ReqContrat {
  return {
    id: r.id,
    inscriptionId: r.inscription_id,
    modeleVersion: r.modele_version,
    statut: r.statut,
    signUrl: r.sign_url ?? null,
    signedPath: r.signed_path ?? null,
    preuvePath: r.preuve_path ?? null,
    envoyeLe: r.envoye_le,
    signeLe: r.signe_le ?? null,
    expireLe: r.expire_le ?? null,
  };
}

function toHist(r: any): ReqHistoriqueItem {
  return {
    id: r.id,
    at: r.at,
    acteur: r.acteur ?? null,
    action: r.action,
    pieceId: r.piece_id ?? null,
    detail: r.detail ?? null,
  };
}

/** Le message d'erreur renvoyé par une Edge Function (plutôt que le message générique). */
async function messageServeur(error: { message: string }): Promise<string> {
  try {
    const b = await (error as { context?: { json?: () => Promise<{ error?: string }> } }).context?.json?.();
    if (b?.error) return b.error;
  } catch {
    /* corps illisible */
  }
  return error.message;
}

export const reqRepo = {
  /** Liste des inscriptions, avec l'échéance de pièce validée la plus proche. */
  async list(): Promise<ReqInscription[]> {
    const [insRes, pieceRes] = await Promise.all([
      sb.from("req_inscriptions").select("*").order("created_at", { ascending: false }),
      sb.from("req_pieces").select("inscription_id, date_fin").eq("etat", "validee"),
    ]);
    if (insRes.error) throw insRes.error;

    const echeance = new Map<string, string>();
    for (const p of pieceRes.data ?? []) {
      if (!p.date_fin) continue;
      const cur = echeance.get(p.inscription_id);
      if (!cur || p.date_fin < cur) echeance.set(p.inscription_id, p.date_fin);
    }

    return (insRes.data ?? []).map((r: any) => ({
      ...toInscription(r),
      prochaineEcheance: echeance.get(r.id) ?? null,
    }));
  },

  /** Dossier complet d'une inscription (fiche A2). */
  async dossier(id: string): Promise<ReqDossier> {
    const [insRes, pieceRes, contratRes, histRes, journeesRes, quizRes, historiquesRes] = await Promise.all([
      sb.from("req_inscriptions").select("*").eq("id", id).maybeSingle(),
      sb.from("req_pieces").select("*").eq("inscription_id", id)
        .order("type", { ascending: true }).order("version", { ascending: false }),
      sb.from("req_contrats").select("*").eq("inscription_id", id)
        .order("envoye_le", { ascending: false }),
      sb.from("req_historique").select("*").eq("inscription_id", id)
        .order("at", { ascending: false }),
      // Tables de l'espace requérant (migration 0100) : vides tant qu'elle n'est pas appliquée.
      sb.from("req_journees").select("*").eq("inscription_id", id).order("date", { ascending: false }),
      sb.from("req_quiz_tentatives").select("id, at, score, total, reussi").eq("inscription_id", id)
        .order("at", { ascending: false }),
      // Journées avant la plateforme (migration 0103) : vides tant qu'elle n'est pas appliquée.
      sb.from("journees_historique").select("id, date, client, lieu, code_postal, requis, patients_vus, places, patients_incertain")
        .eq("inscription_id", id).order("date", { ascending: false }),
    ]);
    if (insRes.error) throw insRes.error;
    if (!insRes.data) throw new Error("Inscription introuvable.");
    return {
      inscription: toInscription(insRes.data),
      pieces: (pieceRes.data ?? []).map(toPiece),
      contrats: (contratRes.data ?? []).map(toContrat),
      historique: (histRes.data ?? []).map(toHist),
      journees: (journeesRes.data ?? []).map((r: any) => ({
        id: r.id,
        date: r.date,
        client: r.client ?? null,
        lieu: r.lieu ?? null,
        facturePath: r.facture_path ?? null,
        factureDeposeeLe: r.facture_deposee_le ?? null,
        cr: r.cr ?? null,
        crLe: r.cr_le ?? null,
        crRappels: r.cr_rappels ?? 0,
      })),
      historiques: (historiquesRes.data ?? []).map((r: any) => ({
        id: r.id,
        date: r.date,
        client: r.client,
        lieu: [r.lieu, r.code_postal].filter(Boolean).join(" "),
        requis: r.requis ?? null,
        patientsVus: r.patients_vus ?? null,
        places: r.places ?? null,
        patientsIncertain: !!r.patients_incertain,
      })),
      quiz: (quizRes.data ?? []).map((r: any) => ({ id: r.id, at: r.at, score: r.score, total: r.total, reussi: !!r.reussi })),
    };
  },

  /** URL signée pour consulter une pièce (bucket selon le type). */
  async pieceUrl(piece: ReqPiece): Promise<string | null> {
    if (!piece.storagePath) return null;
    const bucket = piece.type === "identite" ? "req-identite" : "req-pieces";
    const { data } = await sb.storage.from(bucket).createSignedUrl(piece.storagePath, 3600);
    return data?.signedUrl ?? null;
  },

  /** Contrôle d'une pièce : validation (avec champs) ou refus (avec motif). */
  async controlerPiece(input: {
    pieceId: string;
    decision: "valider" | "refuser";
    assureur?: string;
    police?: string;
    dateFin?: string | null;
    dateEmission?: string | null;
    codeUrssafVerifie?: boolean;
    anneeInscription?: number;
    motif?: string;
  }): Promise<void> {
    const { error } = await sb.functions.invoke("piece-controler", { body: input });
    if (error) throw error;
  },

  /** Transition d'inscription avec motif (suspendre/refuser/résilier). */
  async action(
    id: string,
    action: "suspendre" | "refuser" | "resilier",
    motif: string,
  ): Promise<void> {
    const { error } = await sb.functions.invoke("inscription-action", {
      body: { id, action, motif },
    });
    if (error) throw new Error(await messageServeur(error));
  },

  /** Renvoie le lien de connexion par e-mail (sans changer l'état). */
  async renvoyerLien(id: string): Promise<void> {
    const { error } = await sb.functions.invoke("inscription-action", { body: { id, action: "renvoyer" } });
    if (error) throw new Error(await messageServeur(error));
  },

  /** Supprime définitivement le profil : fichiers, dossier, historique et compte du portail. */
  async supprimer(id: string): Promise<void> {
    const { error } = await sb.functions.invoke("inscription-supprimer", { body: { id } });
    if (error) throw new Error(await messageServeur(error));
  },

  /** L'équipe dépose une pièce (RCP, URSSAF ou Ordre avec l'année d'inscription). */
  async deposerPieceEquipe(input: {
    inscriptionId: string;
    type: "rcp" | "urssaf" | "ordre";
    file: File;
    anneeInscription?: number;
  }): Promise<void> {
    const { data, error } = await sb.functions.invoke("piece-admin-deposer", {
      body: { inscriptionId: input.inscriptionId, type: input.type, filename: input.file.name, anneeInscription: input.anneeInscription },
    });
    if (error) throw new Error(await messageServeur(error));
    const up = await sb.storage.from(data.bucket).uploadToSignedUrl(data.path, data.token, input.file);
    if (up.error) throw up.error;
  },

  /** Réactive une inscription suspendue (sans motif) après renouvellement. */
  async reactiver(id: string): Promise<void> {
    const { error } = await sb.functions.invoke("inscription-action", {
      body: { id, action: "reactiver" },
    });
    if (error) throw error;
  },

  /** Marque la vidéo de formation comme vue (forçage par l'équipe). */
  async validerVideo(id: string): Promise<void> {
    const { error } = await sb.functions.invoke("inscription-action", {
      body: { id, action: "valider_video" },
    });
    if (error) throw new Error(await messageServeur(error));
  },

  /** Réinitialise un dossier (refusé/clôturé) : repart à zéro (état « invitee »). */
  async reinitialiser(id: string): Promise<void> {
    const { error } = await sb.functions.invoke("inscription-action", {
      body: { id, action: "reinitialiser" },
    });
    if (error) throw error;
  },

  /** Envoie le contrat à signer (Yousign) ; passe l'inscription en contrat_envoye. */
  async envoyerContrat(id: string): Promise<{ signUrl: string | null; emailEnvoye: boolean }> {
    const { data, error } = await sb.functions.invoke("contrat-envoyer", { body: { id } });
    if (error) {
      // Remonter le vrai message serveur (409/502…) plutôt qu'un message générique.
      let msg = error.message;
      try {
        const b = await (error as { context?: { json?: () => Promise<{ error?: string }> } }).context?.json?.();
        if (b?.error) msg = b.error;
      } catch { /* ignore */ }
      throw new Error(msg);
    }
    return { signUrl: data?.signUrl ?? null, emailEnvoye: !!data?.email_envoye };
  },

  /** Met en cache l'adresse résolue + les coordonnées d'une inscription (carte). */
  async enregistrerGeo(
    id: string,
    geo: { lat: number; lng: number; adresse?: string; codePostal?: string; ville?: string },
  ): Promise<void> {
    const { error } = await sb
      .from("req_inscriptions")
      .update({
        lat: geo.lat,
        lng: geo.lng,
        adresse: geo.adresse ?? null,
        code_postal: geo.codePostal ?? null,
        ville: geo.ville ?? null,
        geocode_le: new Date().toISOString(),
      })
      .eq("id", id);
    if (error) throw error;
  },

  /** URL signée pour consulter une facture de journée (bucket req-factures). */
  async factureUrl(path: string): Promise<string | null> {
    const { data } = await sb.storage.from("req-factures").createSignedUrl(path, 3600);
    return data?.signedUrl ?? null;
  },

  /** URL signée pour télécharger un contrat signé archivé (bucket req-contrats). */
  async contratUrl(path: string): Promise<string | null> {
    const { data } = await sb.storage.from("req-contrats").createSignedUrl(path, 3600);
    return data?.signedUrl ?? null;
  },

  /** Crée une inscription (état « invitee ») et envoie le lien (Edge Function). */
  async inviter(input: {
    nom: string;
    prenom: string;
    email: string;
    rpps?: string | null;
    telephone?: string | null;
    profession?: string | null;
    adresse?: string | null;
    codePostal?: string | null;
    ville?: string | null;
  }): Promise<{ id?: string; emailEnvoye: boolean }> {
    const { data, error } = await sb.functions.invoke("inscription-inviter", { body: input });
    if (error) throw error;
    return { id: data?.id, emailEnvoye: !!data?.email_envoye };
  },

  /** Ajoute un requérant déjà validé (sans parcours) — directement « active ». */
  async ajouterValide(input: {
    nom: string;
    prenom: string;
    email: string;
    rpps?: string | null;
    telephone?: string | null;
    profession?: string | null;
    adresse?: string | null;
    codePostal?: string | null;
    ville?: string | null;
    rcpDateFin?: string | null;
    urssafDateFin?: string | null;
  }): Promise<{ id?: string }> {
    const { data, error } = await sb.functions.invoke("inscription-ajouter", { body: input });
    if (error) throw error;
    return { id: data?.id };
  },
};
