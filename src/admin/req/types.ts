// Inscription & validation des infirmières requérantes — modèles côté app.
// Miroir des tables req_* (migration 0057).

import type { CompteRendu } from "../../../supabase/functions/_shared/compte-rendu";

export type ReqEtat =
  | "invitee"
  | "identite_a_controler"
  | "identite_verifiee"
  | "pieces_a_valider"
  | "a_completer"
  | "pret_a_signer"
  | "contrat_envoye"
  | "active"
  | "suspendue"
  | "refusee"
  | "resiliee"
  | "abandonnee";

export type PieceType = "rcp" | "urssaf" | "identite" | "ordre";
export type PieceEtat = "deposee" | "validee" | "refusee" | "expiree" | "remplacee";

export type MotifRefus =
  | "illisible"
  | "incomplete"
  | "mauvais_document"
  | "nom_non_concordant"
  | "periode_non_couverte"
  | "exercice_liberal_absent"
  | "code_urssaf_non_verifiable"
  | "autre";

export interface ReqInscription {
  id: string;
  nom: string;
  prenom: string;
  email: string;
  telephone: string | null;
  rpps: string | null;
  identiteSource: "psc" | "secours" | null;
  // Informations pour le contrat (reprises de l'annuaire, complétées au portail).
  civilite?: string | null;
  profession?: string | null;
  dateNaissance?: string | null;
  lieuNaissance?: string | null;
  infosCompletes?: boolean;
  // Détails assurance RCP saisis par le requérant.
  rcpAssureur?: string | null;
  rcpPolice?: string | null;
  rcpDateFin?: string | null;
  // Formation et quiz (espace requérant).
  formationVideoCouverture?: number;
  formationVideoVueLe?: string | null;
  formationPdfsVus?: Record<string, string>;
  formationTermineeLe?: string | null;
  quizScore?: number | null;
  quizTotal?: number | null;
  quizTentatives?: number;
  quizReussiLe?: string | null;
  etat: ReqEtat;
  motif: string | null;
  authUserId: string | null;
  inviteExpireLe: string | null;
  derniereActionLe: string;
  createdAt: string;
  updatedAt: string;
  /** Échéance utile la plus proche (calculée) : ISO date ou null. */
  prochaineEcheance?: string | null;
  // Localisation (adresse d'exercice résolue depuis le RPPS, géocodée — Lot 7b).
  adresse?: string | null;
  codePostal?: string | null;
  ville?: string | null;
  lat?: number | null;
  lng?: number | null;
}

export interface ReqPiece {
  id: string;
  inscriptionId: string;
  type: PieceType;
  version: number;
  etat: PieceEtat;
  storagePath: string | null;
  assureur: string | null;
  police: string | null;
  dateEmission: string | null;
  dateFin: string | null;
  codeUrssafVerifie: boolean | null;
  /** Ordre : année d'inscription. */
  anneeInscription: number | null;
  motif: string | null;
  deposeeLe: string;
  controleeLe: string | null;
  controleePar: string | null;
}

export interface ReqContrat {
  id: string;
  inscriptionId: string;
  modeleVersion: string;
  statut: "envoye" | "signe" | "refuse" | "expire";
  signUrl: string | null;
  signedPath: string | null;
  preuvePath: string | null;
  envoyeLe: string;
  signeLe: string | null;
  expireLe: string | null;
}

/** Suivi d'une journée par le requérant : facture et compte rendu (table req_journees). */
export interface ReqJourneeSuivi {
  id: string;
  date: string;
  client: string | null;
  lieu: string | null;
  facturePath: string | null;
  factureDeposeeLe: string | null;
  cr: CompteRendu | null;
  crLe: string | null;
  crRappels: number;
}

/** Journée tenue avant la plateforme, rattachée à l'inscription (table journees_historique). */
export interface ReqJourneeHistorique {
  id: string;
  date: string;
  client: string;
  lieu: string;
  requis: string | null;
  patientsVus: number | null;
  places: number | null;
  patientsIncertain: boolean;
}

export interface ReqQuizTentative {
  id: string;
  at: string;
  score: number;
  total: number;
  reussi: boolean;
}

export interface ReqHistoriqueItem {
  id: string;
  at: string;
  acteur: string | null;
  action: string;
  pieceId: string | null;
  detail: Record<string, unknown> | null;
}

export interface ReqDossier {
  inscription: ReqInscription;
  pieces: ReqPiece[];
  contrats: ReqContrat[];
  historique: ReqHistoriqueItem[];
  journees: ReqJourneeSuivi[];
  /** Journées avant la plateforme (historique reconstitué). */
  historiques: ReqJourneeHistorique[];
  quiz: ReqQuizTentative[];
}

// --- Libellés & styles (jetons Tailwind) -----------------------------------

export const ETAT_LABEL: Record<ReqEtat, string> = {
  invitee: "Invitée",
  identite_a_controler: "Identité à contrôler",
  identite_verifiee: "Identité vérifiée",
  pieces_a_valider: "Pièces à valider",
  a_completer: "À compléter",
  pret_a_signer: "Prêt à signer",
  contrat_envoye: "Contrat envoyé",
  active: "Active",
  suspendue: "Suspendue",
  refusee: "Refusée",
  resiliee: "Résiliée",
  abandonnee: "Abandonnée",
};

export const ETAT_BADGE: Record<ReqEtat, string> = {
  invitee: "bg-slate-100 text-slate-600",
  identite_a_controler: "bg-amber-100 text-amber-700",
  identite_verifiee: "bg-sky-100 text-sky-700",
  pieces_a_valider: "bg-amber-100 text-amber-700",
  a_completer: "bg-orange-100 text-orange-700",
  pret_a_signer: "bg-sky-100 text-sky-700",
  contrat_envoye: "bg-indigo-100 text-indigo-700",
  active: "bg-emerald-100 text-emerald-700",
  suspendue: "bg-rose-100 text-rose-700",
  refusee: "bg-rose-100 text-rose-700",
  resiliee: "bg-slate-200 text-slate-600",
  abandonnee: "bg-slate-200 text-slate-600",
};

export const PIECE_TYPE_LABEL: Record<PieceType, string> = {
  rcp: "Responsabilité civile (RCP)",
  urssaf: "Attestation URSSAF",
  identite: "Pièce d'identité",
  ordre: "Attestation d'inscription à l'Ordre (annuelle)",
};

export const PIECE_ETAT_LABEL: Record<PieceEtat, string> = {
  deposee: "Déposée",
  validee: "Validée",
  refusee: "Refusée",
  expiree: "Expirée",
  remplacee: "Remplacée",
};

export const MOTIF_LABEL: Record<MotifRefus, string> = {
  illisible: "Illisible",
  incomplete: "Incomplète",
  mauvais_document: "Mauvais document",
  nom_non_concordant: "Nom non concordant",
  periode_non_couverte: "Période non couverte",
  exercice_liberal_absent: "Exercice libéral absent",
  code_urssaf_non_verifiable: "Code URSSAF non vérifiable",
  autre: "Autre",
};

/** États où l'admin a une action à faire (vue « À traiter »). */
export const ETATS_A_TRAITER: ReqEtat[] = [
  "identite_a_controler",
  "pieces_a_valider",
  "pret_a_signer",
];

/** États sans retour (seule la réinitialisation les rouvre). */
export const ETATS_TERMINAUX: ReqEtat[] = ["refusee", "resiliee", "abandonnee"];

/** Les actions possibles depuis un état — mêmes règles dans la liste et sur la fiche. */
export function actionsPossibles(etat: ReqEtat) {
  const terminal = ETATS_TERMINAUX.includes(etat);
  return {
    suspendre: etat === "active",
    refuser: !terminal,
    resilier: etat === "active",
    renvoyer: !terminal,
  };
}
