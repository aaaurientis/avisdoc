import { affichageStats, requisMasque } from "../lib/masquage";
// Journées de dépistage — l'extraction en cours, partagée par les pages Statistiques,
// Calendrier et le tableau de bord. Chargée une fois par session, pas à chaque écran.
//
// Ordre : le fichier le plus récent du bucket S3 ; à défaut (S3 pas branché), le dernier CSV
// importé à la main dans cet onglet. L'import est gardé en sessionStorage : il survit au
// changement d'écran et au rechargement, et disparaît à la fermeture de l'onglet — l'extraction
// contient des coordonnées de contacts, elle n'a pas à rester sur le poste.

import { useMemo, useSyncExternalStore } from "react";
import { ajouterHistorique, lireExtraction, type Extraction, type FichierS3, type JourneeDepistage, type LigneHistorique } from "../lib/journees";
import { rapprocher, reglesDe, typologieDuClient, type Affectation, type Rapprochement, type Regles, type Typologie } from "../lib/typologies";
import { ErreurJournees, listerExpertises, listerExtractions, listerHistorique, lireExtractionS3, type Source } from "./journeesRepo";
import { indexerHistorique, lireExpertises, marquerHistorique, nommerRequis, parJournee, recomposerHistorique, type Expertise, type Recomposition } from "../lib/expertises";
import { listerAffectations, listerTypologies } from "./typologiesRepo";
import { enregistrerCorrection, listerCorrections, supprimerCorrection } from "./correctionsRepo";
import { appliquerCorrections, marquerCorrigees, type CorrectionJournee } from "../lib/correctionsJournees";

export interface EtatJournees {
  statut: "initial" | "chargement" | "pret";
  source: Source | null;
  extraction: Extraction | null;
  s3: { bucket: string; prefixe: string; fichiers: FichierS3[] } | null;
  /** Pourquoi S3 n'a rien donné (pas branché, vide, erreur). */
  s3Info: { message: string; nonConfigure: boolean } | null;
  erreur: string | null;
  /** Typologies de clients et affectations (Admin › Typologies clients) : elles fixent les règles de confirmation. */
  typologies: Typologie[];
  affectations: Affectation[];
  /** Journées historiques (avant la plateforme) ajoutées à l'extraction : lignes lues dans journees_historique. */
  historique: LigneHistorique[];
}

// L'ancien import manuel gardait l'extraction dans l'onglet : on efface ce qui pourrait en rester
// (coordonnées de contacts). Les extractions viennent désormais uniquement du bucket S3.
try {
  sessionStorage.removeItem("avisdoc.journees.import");
} catch {
  /* stockage indisponible : rien à effacer */
}

let etat: EtatJournees = { statut: "initial", source: null, extraction: null, s3: null, s3Info: null, erreur: null, typologies: [], affectations: [], historique: [] };
const abonnes = new Set<() => void>();

function changer(p: Partial<EtatJournees>) {
  etat = { ...etat, ...p };
  if (p.source !== undefined || p.historique !== undefined) {
    const ex = etat.source ? lireExtraction(etat.source.texte) : null;
    etat.extraction = ex ? { ...ex, journees: ajouterHistorique(ex.journees, etat.historique) } : null;
    // Les expertises des journées historiques suivent les journées affichées.
    if (etatExp.expertises.length) {
      etatExp = { ...etatExp, ...preparer(etatExp.expertises) };
      abonnesExp.forEach((f) => f());
    }
  }
  abonnes.forEach((f) => f());
}

/**
 * Relit les typologies et affectations (après une modification dans Admin).
 * Table absente (migration pas jouée) ou erreur : on garde la règle par défaut, requérant + expert.
 */
export async function rechargerTypologies(): Promise<void> {
  try {
    const [typologies, affectations] = await Promise.all([listerTypologies(), listerAffectations()]);
    changer({ typologies, affectations });
  } catch {
    changer({ typologies: [], affectations: [] });
  }
}

/** Relit le bucket (bouton Actualiser, ou premier écran ouvert). */
export async function chargerJournees(): Promise<void> {
  changer({ statut: "chargement", erreur: null });
  void rechargerTypologies();
  historiqueLu = null;
  void lireHistorique();
  try {
    const s3 = await listerExtractions();
    if (s3.fichiers.length) {
      changer({ s3, s3Info: null, source: await lireExtractionS3(s3.fichiers[0], s3.bucket, s3.prefixe) });
    } else {
      changer({ s3, s3Info: { message: `Aucun fichier CSV dans ${s3.bucket}/${s3.prefixe}.`, nonConfigure: false }, source: null });
    }
  } catch (e) {
    changer({
      s3: null,
      s3Info: { message: e instanceof Error ? e.message : String(e), nonConfigure: e instanceof ErreurJournees && e.nonConfigure },
      source: null,
    });
  } finally {
    changer({ statut: "pret" });
  }
}

/** Une autre extraction du bucket (menu « Extraction du … »). */
export async function choisirExtraction(f: FichierS3): Promise<void> {
  if (!etat.s3) return;
  changer({ statut: "chargement", erreur: null });
  try {
    changer({ source: await lireExtractionS3(f, etat.s3.bucket, etat.s3.prefixe) });
  } catch (e) {
    changer({ erreur: e instanceof Error ? e.message : String(e) });
  } finally {
    changer({ statut: "pret" });
  }
}

function abonner(f: () => void) {
  abonnes.add(f);
  // Le premier écran qui en a besoin lance la lecture ; les suivants profitent du résultat.
  if (etat.statut === "initial") void chargerJournees();
  return () => abonnes.delete(f);
}

export function useJournees(): EtatJournees {
  return useSyncExternalStore(abonner, () => etat);
}

/**
 * La règle de confirmation de chaque journée, selon la typologie de son client.
 * Calculée une fois par nom de client (l'extraction répète les mêmes clients).
 */
export function useRegles() {
  const { typologies, affectations } = useJournees();
  return useMemo(() => {
    const cache = new Map<string, Typologie | null>();
    const typologieDe = (client: string) => {
      if (!cache.has(client)) cache.set(client, typologieDuClient(client, affectations, typologies));
      return cache.get(client) ?? null;
    };
    const rapprochements = new Map<string, Rapprochement>();
    /** Le client Qonto rapproché d'un nom de l'extraction (null : non rapproché, typologie par défaut). */
    const rapprochementDe = (client: string) => {
      if (!rapprochements.has(client)) rapprochements.set(client, rapprocher(client, affectations));
      return rapprochements.get(client) ?? null;
    };
    return {
      typologieDe,
      rapprochementDe,
      reglesDe: (j: JourneeDepistage): Regles => reglesDe(typologieDe(j.client)),
    };
  }, [typologies, affectations]);
}

// ── Expertises ───────────────────────────────────────────────────────────────
// Chargées à la demande (le fichier pèse plusieurs Mo) : seuls les écrans qui en ont besoin
// (Expertises, Calendrier, Statistiques, rapport) les lisent ; le tableau de bord, non.

export interface EtatExpertises {
  statut: "initial" | "chargement" | "pret";
  source: Source | null;
  expertises: Expertise[];
  colonnesManquantes: string[];
  /** Les expertises de chaque journée (clé Date + Lieu + Numéro journée). */
  index: Map<string, Expertise[]>;
  fichiers: FichierS3[];
  /** Pourquoi rien n'a été lu (pas de fichier « expertise », erreur S3…). */
  info: string | null;
  /** Journées historiques recomposées sur cette extraction (dossiers retrouvés, rattachés à nouveau). */
  recomposition: Omit<Recomposition, "lignes"> | null;
}

let etatExp: EtatExpertises = { statut: "initial", source: null, expertises: [], colonnesManquantes: [], index: new Map(), fichiers: [], info: null, recomposition: null };
const abonnesExp = new Set<() => void>();

function changerExp(p: Partial<EtatExpertises>) {
  etatExp = { ...etatExp, ...p };
  abonnesExp.forEach((f) => f());
}

/** Dossiers des journées historiques recomposées (journees_historique.expertises_ids). */
const idsHistoriques = () => etat.historique.flatMap((l) => l.expertises_ids ?? []);

/** Lignes de journees_historique telles qu'enregistrées ; `etat.historique` en est la recomposition. */
let historiqueBrut: LigneHistorique[] = [];

/**
 * Recompose les journées historiques sur l'extraction des expertises affichée (dossiers retrouvés
 * par identifiant, sinon par requérant + jour d'envoi), puis met à jour journées et index.
 */
function recomposer() {
  const r = recomposerHistorique(historiqueBrut, etatExp.expertises);
  const { lignes, ...bilan } = r;
  etatExp = { ...etatExp, recomposition: etatExp.expertises.length && historiqueBrut.length ? bilan : null };
  changer({ historique: lignes });
}

/** Journées historiques lues une fois, même sans ouvrir le module Journées (Statistiques, tableau de bord). */
let historiqueLu: Promise<void> | null = null;
function lireHistorique(): Promise<void> {
  historiqueLu ??= listerHistorique().then((historique) => {
    historiqueBrut = historique;
    recomposer();
  });
  return historiqueLu;
}

/** Index des expertises par journée : export (date + lieu + numéro) et journées historiques (identifiants). */
function indexer(expertises: Expertise[]): Map<string, Expertise[]> {
  return indexerHistorique(parJournee(expertises), expertises, etat.extraction?.journees ?? []);
}

/**
 * Les expertises prêtes à l'affichage et leur index par journée : journées historiques marquées,
 * requis nommés, puis corrections d'affectation appliquées (elles l'emportent sur l'export).
 */
function preparer(lues: Expertise[]): { expertises: Expertise[]; index: Map<string, Expertise[]> } {
  const journees = etat.extraction?.journees ?? [];
  const base = nommerRequis(marquerHistorique(lues, idsHistoriques()), journees);
  const { corrigees } = appliquerCorrections(indexer(base), base, journees, corrections);
  const expertises = marquerCorrigees(base, corrigees);
  return { expertises, index: appliquerCorrections(indexer(expertises), expertises, journees, corrections).index };
}

function appliquer(source: Source) {
  const lues = lireExpertises(source.texte);
  const { colonnesManquantes } = lues;
  changerExp({ source, ...preparer(lues.expertises), colonnesManquantes, info: null });
  recomposer();
}

// ── Corrections d'affectation des journées ───────────────────────────────────

let corrections: CorrectionJournee[] = [];
const abonnesCorr = new Set<() => void>();
let correctionsLues: Promise<void> | null = null;

/** Applique les corrections à jour : index et expertises recalculés, écrans prévenus. */
function changerCorrections(liste: CorrectionJournee[]) {
  corrections = liste;
  if (etatExp.expertises.length) changerExp(preparer(etatExp.expertises));
  abonnesCorr.forEach((f) => f());
}

function lireCorrections(): Promise<void> {
  correctionsLues ??= listerCorrections().then(changerCorrections);
  return correctionsLues;
}

/** Les corrections enregistrées (lues à la première demande). */
export function useCorrections(): CorrectionJournee[] {
  return useSyncExternalStore(
    (f) => {
      abonnesCorr.add(f);
      void lireCorrections();
      return () => abonnesCorr.delete(f);
    },
    () => corrections,
  );
}

/** Enregistre la correction d'une journée et l'applique aussitôt. */
export async function corrigerJournee(c: CorrectionJournee): Promise<void> {
  const n = await enregistrerCorrection(c);
  changerCorrections([n, ...corrections.filter((x) => x.journee_cle !== c.journee_cle)]);
}

/** Retire la correction d'une journée : elle reprend les expertises de l'extraction. */
export async function annulerCorrection(journeeCle: string): Promise<void> {
  await supprimerCorrection(journeeCle);
  changerCorrections(corrections.filter((x) => x.journee_cle !== journeeCle));
}

export async function chargerExpertises(): Promise<void> {
  changerExp({ statut: "chargement" });
  void lireHistorique();
  void lireCorrections();
  try {
    const liste = await listerExpertises();
    changerExp({ fichiers: liste.fichiers });
    if (!liste.fichiers.length) {
      changerExp({ info: `Aucune extraction « expertise » dans ${liste.bucket}/${liste.prefixe}.`, source: null, expertises: [], index: new Map() });
    } else {
      appliquer(await lireExtractionS3(liste.fichiers[0], liste.bucket, liste.prefixe));
    }
  } catch (e) {
    changerExp({ info: e instanceof Error ? e.message : String(e), source: null, expertises: [], index: new Map() });
  } finally {
    changerExp({ statut: "pret" });
  }
}

/** Une autre extraction des expertises (menu « Extraction du … »). */
export async function choisirExpertises(f: FichierS3): Promise<void> {
  changerExp({ statut: "chargement" });
  try {
    const liste = await listerExpertises();
    appliquer(await lireExtractionS3(f, liste.bucket, liste.prefixe));
  } catch (e) {
    changerExp({ info: e instanceof Error ? e.message : String(e) });
  } finally {
    changerExp({ statut: "pret" });
  }
}

function abonnerExp(f: () => void) {
  abonnesExp.add(f);
  if (etatExp.statut === "initial") void chargerExpertises();
  return () => abonnesExp.delete(f);
}

export function useExpertises(): EtatExpertises {
  return useSyncExternalStore(abonnerExp, () => etatExp);
}

/**
 * Expertises vues par le module Statistiques : sans les avis des requis masqués
 * (Admin › Réglages › Statistiques). Le rapport client, lui, garde `useExpertises`.
 */
export function useExpertisesStats(): EtatExpertises {
  const e = useExpertises();
  const masques = affichageStats().requisMasques;
  const cle = masques.join("\u0000");
  return useMemo(() => {
    if (!masques.length) return e;
    const garder = (x: Expertise) => !requisMasque(x.requis);
    const index = new Map<string, Expertise[]>();
    for (const [k, l] of e.index) index.set(k, l.filter(garder));
    return { ...e, expertises: e.expertises.filter(garder), index };
  }, [e, cle]); // eslint-disable-line react-hooks/exhaustive-deps
}
