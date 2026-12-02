// Modèles de données du back-office AvisDoc.
// Les identifiants sont des chaînes (uuid côté Supabase, uuid généré côté mock)
// pour que la couche mock et la couche Supabase soient interchangeables.

// « Requis » = ex-« Expert » (renommé au Lot 7). « Requérant » reste pour les
// contacts annuaire historiques (les requérants actifs viennent du parcours).
export type ContactType = "Requérant" | "Requis" | "Réseau d'Aval";
export type ContactStatut = "Accepté" | "En attente" | "Refusé";

/** Annuaire du réseau (requérants, experts, réseau d'aval). */
export interface NetworkContact {
  id: string;
  /** Nom d'affichage complet (compat, dérivé de prénom + nom si connus). */
  name: string;
  role: string;
  /** Rôle principal (compat) = 1er de `types`. */
  type: ContactType;
  /** Rôles multiples : un contact peut cumuler Requérant / Expert / Réseau d'Aval. */
  types?: ContactType[];
  statut: ContactStatut;
  ville: string;
  adresse: string;
  email: string;
  tel: string;
  last: string; // dernier contact, libellé fr ("12 juil.")
  notes: string;
  // Champs structurés (0014) — remplis par l'Annuaire Santé ou à la main.
  prenom?: string;
  nom?: string;
  rpps?: string;
  profession?: string;
  /** 1er savoir-faire (affichage court). */
  specialite?: string;
  structure?: string;
  codePostal?: string;
  source?: string; // 'manuel' | 'annuaire_sante'
  // Coordonnées géographiques (0020) — géocodées depuis l'adresse, mises en cache.
  lat?: number;
  lng?: number;
  // 0015 — listes complètes de l'Annuaire Santé
  savoirFaire?: string[];
  diplomes?: string[];
  activites?: ActiviteContact[];
  /** 0016 — réponse FHIR brute (Practitioner + exercices), pour vérification. */
  fhirBrut?: unknown;
}

/** Un exercice (activité) d'un professionnel de santé. */
export interface ActiviteContact {
  fonction?: string;
  savoir_faire?: string[];
  structure?: string;
  adresse?: string;
  code_postal?: string;
  ville?: string;
  telephone?: string;
  email?: string;
}

/** Étape du pipeline : le LIBELLÉ d'une colonne (`admin_pipeline_stages`).
 *  Libre depuis la migration 0023 — l'équipe ajoute et renomme ses colonnes. */
export type Stage = string;

/** Un pipeline : un tableau à lui, avec son nom, son assigné et ses colonnes. */
export interface Pipeline {
  id: string;
  nom: string;
  /** Le commercial responsable. Une étiquette : tout le monde voit tous les pipelines. */
  assigneA: string | null;
}

/** Une colonne du pipeline, telle que l'équipe l'a définie. */
export interface PipelineStage {
  id: string;
  label: string;
  position: number;
  tone: StageTone;
  /** Le tableau auquel cette colonne appartient (migration 0050). */
  pipelineId: string;
}

export type StageTone = "slate" | "teal" | "coral" | "emerald" | "violet" | "rose";
export type PropoStatut = "Brouillon" | "Envoyée" | "Acceptée" | "Refusée";
export type DocExt = "PDF" | "DOC" | "XLS" | "PPT";

/** Catégorie documentaire (niveau 1) et ses sous-catégories (niveau 2). */
export interface DocCategory {
  name: string;
  subs: string[];
}

/** Contact rattaché à un projet CRM. */
export interface ProjectContact {
  id: string;
  /** Nom d'affichage complet (« prénom nom ») — conservé pour compat. */
  name: string;
  prenom: string;
  nom: string;
  role: string;
  email: string;
  tel: string;
}

/** Document partagé au sein d'un projet CRM. */
export interface ProjectDoc {
  id: string;
  name: string;
  ext: DocExt;
  date: string; // libellé fr
}

/** Action de suivi avec échéance. */
export interface Suivi {
  id: string;
  text: string;
  deadline: string | null; // ISO "2026-07-23" ou null
  done: boolean;
  when?: string; // libellé historique quand pas d'échéance
}

/** Projet CRM = une entreprise cliente. */
export interface Client {
  id: string;
  company: string;
  siren: string;
  siret?: string;
  naf: string;
  adresse: string; // adresse complète (affichage)
  codePostal?: string;
  ville?: string;
  effectif: string;
  stage: Stage;
  /** Le tableau où l'affaire est rangée (migration 0050). */
  pipelineId: string;
  /** Son secteur, repris du prospect d'origine ou posé à la main (migration 0053). */
  secteur?: string | null;
  /** Son CRM (« demarcher » = CRM Entreprise…), migration 0085. */
  crm?: string;
  /** Le commercial qui suit l'affaire. */
  referent?: string | null;
  /** La fiche du fichier client a déjà été créée : ne pas la recréer. */
  ficheClientCreee?: boolean;
  /** Le contact a répondu : une pastille sur la carte, pas une étape (migration 0065). */
  aRepondu?: boolean;
  jours: number;
  tarif: number;
  depistes: number;
  orientes: number;
  resultat: string | null;
  statutPropo: PropoStatut;
  contacts: ProjectContact[];
  docs: ProjectDoc[];
  suivis: Suivi[];
}

/** Document dans la gestion documentaire globale. */
export interface DocItem {
  id: string;
  name: string;
  ext: DocExt;
  /** Catégorie parente (niveau 1), ex. « Doc. Profil ». */
  catParent: string;
  /** Sous-catégorie (niveau 2, feuille), ex. « Prospection Clients ». */
  cat: string;
  size: string;
  date: string;
  owner: string;
  version: number;
  /** Date d'ajout (ISO), pour le tri ; absente en démo. */
  createdAt?: string;
  /** Tags standardisés (0 à n), choisis dans la liste gérée en Réglages. */
  tags: string[];
  /** Disponible dans l'onglet « Supports » de l'espace requérant. */
  espaceRequerant?: boolean;
  /** Chemin de l'objet dans le bucket Storage `admin-documents` (backend Supabase). */
  storagePath?: string;
}

export interface ActivityItem {
  id: string;
  dot: string; // classe Tailwind du point coloré
  text: string;
  when: string;
}

/** Utilisateur authentifié via Google SSO (@avisdoc.fr). */
export interface AdminUser {
  name: string;
  email: string;
}

/** Catégorie d'un événement du journal d'audit. */
export type AuditCategory = "auth" | "data" | "error";

/** Une entrée du journal d'auditabilité (lecture super-admin). */
export interface AuditEntry {
  id: string;
  at: string; // ISO
  actorEmail: string;
  category: AuditCategory;
  action: string;
  entity: string | null;
  entityId: string | null;
  success: boolean | null;
  detail: Record<string, unknown> | null;
  userAgent: string | null;
}

/** Résultat d'une recherche entreprise via l'API Pappers. */
export interface PappersResult {
  company: string;
  siren: string;
  siret?: string;
  naf: string;
  adresse: string;
  effectif: string;
  dirigeant: string;
}

/* ── Fichier client (migration 0024) ──────────────────────────────────── */

export type FieldType = "texte" | "nombre" | "date" | "email" | "telephone" | "lien" | "multiligne";

/** Une colonne du fichier client, telle que l'équipe l'a définie. */
export interface AccountField {
  id: string;
  /** Clé technique : range la valeur dans `data`. Jamais affichée. */
  key: string;
  label: string;
  type: FieldType;
  position: number;
  /** Colonne du socle (Établissement, Date, Secteur) : renommable, pas supprimable. */
  protege: boolean;
}

/** Une fiche client. Les trois colonnes du socle ont leur champ ; le reste vit dans `data`. */
export interface Account {
  id: string;
  name: string;
  signedOn: string | null;
  sector: string | null;
  data: Record<string, string>;
  /** L'affaire du Pipeline dont la fiche est née, s'il y en a une. */
  clientId: string | null;
  /** Son CRM (« demarcher » = CRM Entreprise…), migration 0085. */
  crm?: string;
}
