// Journées de dépistage vues côté requérant : lecture de la dernière extraction CSV (S3)
// et sélection des journées d'un requérant par son e-mail.
//
// Même bucket et mêmes secrets que la fonction journees-s3 (AWS_ACCESS_KEY_ID,
// AWS_SECRET_ACCESS_KEY, AWS_REGION, JOURNEES_S3_BUCKET, JOURNEES_S3_PREFIX). Lecture seule.
//
// Rattachement : la colonne e-mail du requérant de l'export (« Email requérant », « Mail
// requérant », « Courriel requérant »…). Tant qu'elle n'existe pas, aucune journée n'est
// rattachée (colonneEmail = false).

import { AwsClient } from "https://esm.sh/aws4fetch@1.0.20";
import { cleJournee, SEUIL_AIPD } from "./fiche-logistique.ts";
import { AUCUNE_CORRECTION, appliquerCorrections, lieuComparable, type Corrections, type LigneCorrection } from "./corrections-journees.ts";
import { COLONNES_EXPERTISES, lignesCsv, normaliserEntete, reduireExpertises, type ChampExpertise } from "./extraction-expertises.ts";
import { bilanPatients, parRequerant, suiviPatients, type AvisPatient, type BilanPatients } from "./bilan-patients.ts";

const env = (k: string) => (Deno.env.get(k) ?? "").trim();
const BUCKET = env("JOURNEES_S3_BUCKET") || "avisdoc-exports";
const PREFIXE = (env("JOURNEES_S3_PREFIX") || "journees-depistage/").replace(/^\/+/, "");
const PREFIXE_EXPERTISES = (env("EXPERTISES_S3_PREFIX") || "expertises/").replace(/^\/+/, "");
let region = env("AWS_REGION") || "eu-west-3";

const base = () =>
  BUCKET.includes(".") ? `https://s3.${region}.amazonaws.com/${BUCKET}` : `https://${BUCKET}.s3.${region}.amazonaws.com`;

export const s3Configure = () => !!env("AWS_ACCESS_KEY_ID") && !!env("AWS_SECRET_ACCESS_KEY");

async function s3(chemin: string): Promise<Response> {
  for (let essai = 0; essai < 2; essai++) {
    const client = new AwsClient({
      accessKeyId: env("AWS_ACCESS_KEY_ID"),
      secretAccessKey: env("AWS_SECRET_ACCESS_KEY"),
      region,
      service: "s3",
    });
    const res = await client.fetch(`${base()}${chemin}`, { redirect: "manual" });
    const vraie = res.headers.get("x-amz-bucket-region");
    if (essai === 0 && !res.ok && vraie && vraie !== region) {
      await res.body?.cancel();
      region = vraie;
      continue;
    }
    return res;
  }
  throw new Error("S3 injoignable.");
}

const xmlTexte = (s: string) =>
  s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
const balise = (bloc: string, nom: string) => {
  const m = bloc.match(new RegExp(`<${nom}>([\\s\\S]*?)</${nom}>`));
  return m ? xmlTexte(m[1]) : "";
};

const nomDeFichier = (key: string) => (key.split("/").pop() ?? key).toLowerCase();

function dateDansLeNom(key: string): string | null {
  const nom = nomDeFichier(key);
  const m = nom.match(/(\d{4})[-_.]?(\d{2})[-_.]?(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  const f = nom.match(/(\d{2})[-_.](\d{2})[-_.](\d{4})/);
  return f ? `${f[3]}-${f[2]}-${f[1]}` : null;
}

async function listerCsv(prefixe: string): Promise<{ key: string; modifie: string }[]> {
  const fichiers: { key: string; modifie: string }[] = [];
  let jeton = "";
  for (let page = 0; page < 20; page++) {
    const p = new URLSearchParams({ "list-type": "2", "max-keys": "1000", prefix: prefixe });
    if (jeton) p.set("continuation-token", jeton);
    const res = await s3(`/?${p}`);
    const xml = await res.text();
    if (!res.ok) throw new Error(`S3 ${res.status} : ${balise(xml, "Code") || xml.slice(0, 200)}`);
    for (const m of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
      const key = balise(m[1], "Key");
      if (/\.csv$/i.test(key)) fichiers.push({ key, modifie: balise(m[1], "LastModified") });
    }
    if (balise(xml, "IsTruncated") !== "true") break;
    jeton = balise(xml, "NextContinuationToken");
    if (!jeton) break;
  }
  return fichiers;
}

const dateFichier = (f: { key: string; modifie: string }) => dateDansLeNom(f.key) ?? f.modifie.slice(0, 10);
const plusRecent = (liste: { key: string; modifie: string }[]) =>
  [...liste].sort((a, b) => dateFichier(b).localeCompare(dateFichier(a)) || b.modifie.localeCompare(a.modifie))[0]?.key ?? null;

/** La clé de l'extraction des journées la plus récente (hors fichiers d'expertises). */
async function derniereExtraction(): Promise<string | null> {
  const fichiers = await listerCsv(PREFIXE);
  const journees = fichiers.filter((f) => /journ/.test(nomDeFichier(f.key)));
  const liste = journees.length ? journees : fichiers.filter((f) => !/expertise/.test(nomDeFichier(f.key)));
  return plusRecent(liste);
}

/** La clé de l'extraction des expertises la plus récente (dossier des expertises, sinon fichiers « expertise »). */
async function derniereExtractionExpertises(): Promise<string | null> {
  const dossier = (await listerCsv(PREFIXE_EXPERTISES)).filter((f) => /expertise/i.test(f.key));
  if (dossier.length) return plusRecent(dossier);
  return plusRecent((await listerCsv(PREFIXE)).filter((f) => /expertise/.test(nomDeFichier(f.key))));
}

/** Lit un CSV du bucket : en-tête normalisé + lignes. */
async function lireCsv(key: string): Promise<{ entete: string[]; corps: string[][] }> {
  const res = await s3(`/${key.split("/").map(encodeURIComponent).join("/")}`);
  if (!res.ok) throw new Error(`S3 ${res.status} sur ${key}`);
  const [entete, ...corps] = decouperCsv(decoder(new Uint8Array(await res.arrayBuffer())));
  return { entete: (entete ?? []).map((c) => normaliser(c).replace(/[@._-]/g, " ").replace(/\s+/g, " ")), corps };
}

function decoder(octets: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(octets).replace(/^\uFEFF/, "");
  } catch {
    return new TextDecoder("windows-1252").decode(octets).replace(/^\uFEFF/, "");
  }
}

// ── CSV (mêmes règles que src/admin/lib/journees.ts) ────────────────────────────

function separateur(texte: string): string {
  const entete = texte.split(/\r?\n/, 1)[0] ?? "";
  const n: Record<string, number> = { ";": 0, ",": 0, "\t": 0, "|": 0 };
  let q = false;
  for (const c of entete) {
    if (c === '"') q = !q;
    else if (!q && c in n) n[c]++;
  }
  const [sep, nb] = Object.entries(n).sort((a, b) => b[1] - a[1])[0];
  return nb > 0 ? sep : ",";
}

function decouperCsv(texte: string): string[][] {
  const sep = separateur(texte);
  const lignes: string[][] = [];
  let ligne: string[] = [];
  let cel = "";
  let q = false;
  for (let i = 0; i < texte.length; i++) {
    const c = texte[i];
    if (q) {
      if (c === '"') {
        if (texte[i + 1] === '"') { cel += '"'; i++; } else q = false;
      } else cel += c;
    } else if (c === '"') q = true;
    else if (c === sep) { ligne.push(cel); cel = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && texte[i + 1] === "\n") i++;
      ligne.push(cel); lignes.push(ligne); ligne = []; cel = "";
    } else cel += c;
  }
  if (cel !== "" || ligne.length) { ligne.push(cel); lignes.push(ligne); }
  return lignes.filter((l) => l.some((x) => x.trim() !== ""));
}

const nettoyer = (v: string | undefined) => {
  const s = (v ?? "").trim();
  const m = s.match(/^="(.*)"$/);
  return (m ? m[1] : s).trim();
};

export const normaliser = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9@._-]+/g, " ").trim();

function jourDe(v: string): string {
  const s = nettoyer(v);
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const fr = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  return fr ? `${fr[3]}-${fr[2].padStart(2, "0")}-${fr[1].padStart(2, "0")}` : "";
}

const COL_DATE = ["date evenement"];
const COL_CLIENT = ["client"];
const COL_LIEU = ["lieu"];
const COL_SALLE = ["salle"];
const COL_CONTACT = ["nom du contact"];
const COL_TEL = ["telephone du contact"];
const COL_ACCES = ["acces"];
/** En-têtes acceptés pour l'e-mail du requérant (normalisés : minuscules, sans accents). */
const COL_EMAIL = [
  "email requerant", "e mail requerant", "mail requerant", "courriel requerant",
  "requerant email", "requerant e mail", "requerant mail", "adresse email requerant", "email du requerant",
];

export interface JourneeRequerant {
  /** Clé stable : date|client|lieu normalisés. */
  cle: string;
  date: string;
  client: string;
  lieu: string;
  salle: string;
  contact: string;
  telephone: string;
  acces: string;
}

export { cleJournee };

export interface LectureExport {
  /** L'export a une colonne e-mail du requérant. */
  colonneEmail: boolean;
  /** Journées par e-mail du requérant (minuscules). */
  parEmail: Map<string, JourneeRequerant[]>;
  fichier: string | null;
}

/** Lit la dernière extraction et range les journées par e-mail du requérant. */
export async function lireJourneesParEmail(): Promise<LectureExport> {
  const key = await derniereExtraction();
  if (!key) return { colonneEmail: false, parEmail: new Map(), fichier: null };
  const res = await s3(`/${key.split("/").map(encodeURIComponent).join("/")}`);
  if (!res.ok) throw new Error(`S3 ${res.status} sur ${key}`);
  const [entete, ...corps] = decouperCsv(decoder(new Uint8Array(await res.arrayBuffer())));
  const norm = (entete ?? []).map((c) => normaliser(c).replace(/[@._-]/g, " ").replace(/\s+/g, " "));
  const col = (noms: string[]) => norm.findIndex((c) => noms.includes(c));
  const iEmail = col(COL_EMAIL);
  const parEmail = new Map<string, JourneeRequerant[]>();
  if (iEmail < 0) return { colonneEmail: false, parEmail, fichier: key };
  const [iDate, iClient, iLieu, iSalle, iContact, iTel, iAcces] =
    [COL_DATE, COL_CLIENT, COL_LIEU, COL_SALLE, COL_CONTACT, COL_TEL, COL_ACCES].map(col);
  const cel = (l: string[], i: number) => (i < 0 ? "" : nettoyer(l[i]));
  for (const l of corps) {
    const email = cel(l, iEmail).toLowerCase();
    const date = jourDe(cel(l, iDate));
    if (!email.includes("@") || !date) continue;
    const j: JourneeRequerant = {
      cle: cleJournee(date, cel(l, iClient), cel(l, iLieu)),
      date,
      client: cel(l, iClient),
      lieu: cel(l, iLieu),
      salle: cel(l, iSalle),
      contact: cel(l, iContact),
      telephone: cel(l, iTel),
      acces: cel(l, iAcces),
    };
    // Plusieurs créneaux le même jour au même endroit = une seule journée.
    for (const e of email.split(/[;,\s]+/).filter((x) => x.includes("@"))) {
      const liste = parEmail.get(e) ?? [];
      if (!liste.some((x) => x.cle === j.cle)) liste.push(j);
      parEmail.set(e, liste);
    }
  }
  for (const l of parEmail.values()) l.sort((a, b) => a.date.localeCompare(b.date));
  return { colonneEmail: true, parEmail, fichier: key };
}

// ── Journées d'un client (espace client.avisdoc.fr) ──────────────────────────

/** Nom de client comparable : sans accents, ponctuation ni forme juridique. */
export const nomComparable = (s: string) =>
  normaliser(s).replace(/[@._-]/g, " ").replace(/\b(sas|sasu|sa|sarl|eurl|sci|scop|groupe|group)\b/g, " ").replace(/\s+/g, " ").trim();

/** L'extraction parle-t-elle de ce client ? Même nom, ou l'un contient l'autre (≥ 4 caractères). */
export function memeClient(extraction: string, nomEspace: string): boolean {
  const a = nomComparable(extraction);
  const b = nomComparable(nomEspace);
  if (!a || !b) return false;
  if (a === b) return true;
  const court = a.length < b.length ? a : b;
  const long = a.length < b.length ? b : a;
  return court.length >= 4 && ` ${long} `.includes(` ${court} `);
}

export interface JourneeClient {
  /** Clé stable : date|client|lieu normalisés (une journée = un jour, un lieu). */
  cle: string;
  date: string;
  client: string;
  lieu: string;
  salle: string;
  acces: string;
  contactNom: string;
  contactTel: string;
  contactEmail: string;
  autres: string;
  /** Numéros de journée du devis (plusieurs créneaux le même jour = plusieurs numéros). */
  numeros: number[];
  devis: string;
  /** Journée historique recomposée (avant la plateforme) : identifiants de ses expertises. */
  historique?: boolean;
  expertisesIds?: string[];
}

const COL = {
  date: ["date evenement"], client: ["client"], lieu: ["lieu"], salle: ["salle"], acces: ["acces"],
  contactNom: ["nom du contact"], contactTel: ["telephone du contact"], contactEmail: ["email du contact"],
  autres: ["autres informations"], numero: ["numero journee"], devis: ["numero devis"],
};

/** Les journées de la dernière extraction dont le client correspond au nom de l'espace. */
export async function lireJourneesClient(nomEspace: string): Promise<{ journees: JourneeClient[]; fichier: string | null }> {
  const key = await derniereExtraction();
  if (!key) return { journees: [], fichier: null };
  const { entete, corps } = await lireCsv(key);
  const i = Object.fromEntries(Object.entries(COL).map(([k, noms]) => [k, entete.findIndex((c) => noms.includes(c))])) as Record<keyof typeof COL, number>;
  const cel = (l: string[], k: keyof typeof COL) => (i[k] < 0 ? "" : nettoyer(l[i[k]]));
  const parCle = new Map<string, JourneeClient>();
  for (const l of corps) {
    const client = cel(l, "client");
    const date = jourDe(cel(l, "date"));
    if (!date || !memeClient(client, nomEspace)) continue;
    const cle = cleJournee(date, client, cel(l, "lieu"));
    const numero = Number(cel(l, "numero"));
    const j = parCle.get(cle) ?? {
      cle, date, client, lieu: cel(l, "lieu"), salle: cel(l, "salle"), acces: cel(l, "acces"),
      contactNom: cel(l, "contactNom"), contactTel: cel(l, "contactTel"), contactEmail: cel(l, "contactEmail"),
      autres: cel(l, "autres"), numeros: [], devis: cel(l, "devis"),
    };
    if (cel(l, "numero") && Number.isFinite(numero) && !j.numeros.includes(numero)) j.numeros.push(numero);
    parCle.set(cle, j);
  }
  return { journees: [...parCle.values()].sort((a, b) => a.date.localeCompare(b.date)), fichier: key };
}

// ── Statistiques d'une journée passée (extraction des expertises) ───────────

export { SEUIL_AIPD };

export interface StatsJournee {
  /** Avis rendus = personnes dépistées ayant fait l'objet d'une téléexpertise. */
  avis: number;
  /** Répartition des recommandations — null si ≤ SEUIL_AIPD dossiers. */
  resultats: { nonIndispensable: number; consultation: number; exerese: number } | null;
  /** Délai médian de réponse, en heures. */
  delaiMedianH: number | null;
}

const cleExpertise = (date: string, lieu: string, numero: number | null) =>
  `${date}|${normaliser(lieu).replace(/[@._-]/g, " ").replace(/\s+/g, " ")}|${numero ?? ""}`;

/**
 * `patient` : identifiant pseudonymisé du patient, à défaut le dossier (ancien format).
 * `requerant` ne quitte jamais le serveur : le bilan ne renvoie que « Requérant 1 », « Requérant 2 »…
 */
interface AvisBrut {
  /** Identifiant du dossier, jour d'envoi et requis (valeur brute) : pour les corrections d'affectation. */
  id: string;
  jour: string;
  requis: string;
  reco: string;
  delaiH: number | null;
  patient: string;
  sexe: "F" | "H" | "";
  age: number | null;
  requerant: string;
}

/** Les expertises de la dernière extraction : en journée (date|lieu|numéro) et par identifiant de dossier. */
export interface IndexAvis {
  parCle: Map<string, AvisBrut[]>;
  /** Toutes les expertises, pour les journées historiques recomposées (envoyées hors planning). */
  parId: Map<string, AvisBrut>;
  /** Corrections d'affectation (journees_corrections), appliquées par corrigerIndex. */
  corrections: Corrections<AvisBrut>;
}

export type { LigneCorrection };

/** L'index, corrigé par les corrections d'affectation des journées (Hub › Admin › Affectations des journées). */
export function corrigerIndex(index: IndexAvis, lignes: LigneCorrection[]): IndexAvis {
  return { ...index, corrections: appliquerCorrections([...index.parId.values()], lignes) };
}

/** Index vide. */
export const indexVide = (): IndexAvis => ({ parCle: new Map(), parId: new Map(), corrections: AUCUNE_CORRECTION });

export async function lireExpertisesParJournee(): Promise<IndexAvis> {
  const key = await derniereExtractionExpertises();
  if (!key) return indexVide();
  const res = await s3(`/${key.split("/").map(encodeURIComponent).join("/")}`);
  if (!res.ok) throw new Error(`S3 ${res.status} sur ${key}`);
  return indexerAvis(new Uint8Array(await res.arrayBuffer()));
}

/**
 * Index des avis d'une extraction des expertises. Extraction complète (571 colonnes, 20 Mo et plus) :
 * réduite sur les octets aux colonnes utiles, ancien comme nouveau format (mêmes colonnes que le Hub).
 */
export function indexerAvis(octets: Uint8Array): IndexAvis {
  const idx: IndexAvis = indexVide();
  const [entete, ...corps] = lignesCsv(reduireExpertises(octets));
  const index = new Map<ChampExpertise, number[]>();
  (entete ?? []).forEach((c, i) => {
    const champ = (COLONNES_EXPERTISES as Record<string, ChampExpertise>)[normaliserEntete(c)];
    if (champ) index.set(champ, [...(index.get(champ) ?? []), i]);
  });
  for (const l of corps) {
    const v = (champ: ChampExpertise) => {
      for (const i of index.get(champ) ?? []) {
        const x = nettoyer(l[i]);
        if (x) return x;
      }
      return "";
    };
    const d = v("delaiH").replace(",", ".");
    const id = v("id");
    const avis: AvisBrut = {
      id,
      jour: jourDe(v("envoi")),
      requis: v("requis"),
      reco: v("recommandation").replace(/\s+/g, " ").toLowerCase(),
      delaiH: d && Number.isFinite(Number(d)) ? Number(d) : null,
      patient: v("patientId") || `dossier:${id}`,
      sexe: /^(f|female|femme)$/i.test(v("sexe")) ? "F" : /^(m|h|male|homme)$/i.test(v("sexe")) ? "H" : "",
      age: ageA(v("anneeNaissance"), jourDe(v("envoi"))),
      requerant: v("requerant"),
    };
    if (id) idx.parId.set(id, avis);
    const date = jourDe(v("date"));
    const num = v("numero");
    if (!date || !num || !Number.isFinite(Number(num))) continue;
    const k = cleExpertise(date, v("lieu"), Number(num));
    idx.parCle.set(k, [...(idx.parCle.get(k) ?? []), avis]);
  }
  return idx;
}

/** Âge à la date de l'avis (année d'envoi − année de naissance), null si l'une manque. */
function ageA(naissance: string, envoi: string): number | null {
  const n = Number(naissance);
  const a = Number(envoi.slice(0, 4));
  return naissance && Number.isFinite(n) && n >= 1900 && a ? a - n : null;
}

/**
 * Les avis d'une journée : par numéro (export) et par identifiant (journée historique), sauf ceux
 * qu'une correction rattache ailleurs. Un numéro (ou une journée historique) corrigé prend les avis
 * de sa correction à la place de ceux de l'extraction.
 */
function avisDe(j: JourneeClient, idx: IndexAvis): AvisBrut[] {
  const { appliquees, reclamees } = idx.corrections;
  const lieu = lieuComparable(j.lieu);
  const siennes = appliquees.filter((c) => c.date === j.date && lieuComparable(c.lieu) === lieu && memeClient(c.client, j.client));
  const numerosCorriges = new Set(siennes.map((c) => c.numero));
  const libre = (a: AvisBrut) => !a.id || !reclamees.has(a.id);
  const vus = new Set<AvisBrut>();
  const out: AvisBrut[] = [];
  const ajouter = (a: AvisBrut) => {
    if (vus.has(a)) return;
    vus.add(a);
    out.push(a);
  };
  for (const n of j.numeros) {
    if (numerosCorriges.has(n)) continue;
    for (const a of idx.parCle.get(cleExpertise(j.date, j.lieu, n)) ?? []) if (libre(a)) ajouter(a);
  }
  if (!(j.historique && numerosCorriges.has(null))) {
    for (const id of j.expertisesIds ?? []) {
      const a = idx.parId.get(id);
      if (a && libre(a)) ajouter(a);
    }
  }
  for (const c of siennes) c.avis.forEach(ajouter);
  return out;
}

/** Ligne de journees_historique (migrations 0104, 0105). */
export interface LigneHistorique {
  date: string;
  client: string;
  lieu: string;
  code_postal: string | null;
  expertises_ids: string[] | null;
}

/**
 * Journées historiques du client (tenues avant la plateforme), recomposées : une par jour et par
 * lieu, avec les expertises de tous leurs requérants. Un jour déjà présent dans l'export est ignoré.
 */
export function journeesHistoriquesClient(lignes: LigneHistorique[], nomEspace: string, existantes: JourneeClient[]): JourneeClient[] {
  const jours = new Set(existantes.map((j) => j.date));
  const parCle = new Map<string, JourneeClient>();
  for (const l of lignes) {
    if (!memeClient(l.client ?? "", nomEspace) || jours.has(l.date)) continue;
    const lieu = [l.lieu, l.code_postal].filter(Boolean).join(" ");
    const cle = cleJournee(l.date, l.client, lieu);
    const j = parCle.get(cle) ?? {
      cle, date: l.date, client: l.client, lieu, salle: "", acces: "", contactNom: "", contactTel: "", contactEmail: "",
      autres: "", numeros: [], devis: "", historique: true, expertisesIds: [],
    };
    for (const id of l.expertises_ids ?? []) if (!j.expertisesIds!.includes(id)) j.expertisesIds!.push(id);
    parCle.set(cle, j);
  }
  return [...parCle.values()];
}

export function statsJournee(j: JourneeClient, index: IndexAvis): StatsJournee {
  const avis = avisDe(j, index);
  const r = { nonIndispensable: 0, consultation: 0, exerese: 0 };
  for (const a of avis) {
    if (/ex[eé]r[eè]se/.test(a.reco)) r.exerese++;
    else if (/non indispensable/.test(a.reco)) r.nonIndispensable++;
    else if (/consultation/.test(a.reco)) r.consultation++;
  }
  const delais = avis.map((a) => a.delaiH).filter((x): x is number => x !== null).sort((a, b) => a - b);
  const mediane = delais.length
    ? delais.length % 2 ? delais[(delais.length - 1) / 2] : (delais[delais.length / 2 - 1] + delais[delais.length / 2]) / 2
    : null;
  return { avis: avis.length, resultats: avis.length > SEUIL_AIPD ? r : null, delaiMedianH: mediane };
}

// ── Moyenne AvisDoc et bilan d'une période (espace client) ──────────────────

type Issue = "non" | "consultation" | "exerese" | null;
const issue = (reco: string): Issue =>
  /ex[eé]r[eè]se/.test(reco) ? "exerese" : /non indispensable/.test(reco) ? "non" : /consultation/.test(reco) ? "consultation" : null;

/** Répartition en % des avis dont la recommandation est renseignée. */
export interface Moyenne { renseignes: number; pConsultation: number; pExerese: number; pOrientation: number }

function repartir(avis: AvisBrut[]) {
  const r = { renseignes: 0, non: 0, consultation: 0, exerese: 0 };
  for (const a of avis) {
    const i = issue(a.reco);
    if (!i) continue;
    r.renseignes++;
    r[i]++;
  }
  return r;
}

/**
 * Moyenne AvisDoc : tous les avis rendus lors des journées de dépistage (toute la plateforme),
 * journées historiques recomposées comprises (`idsHistoriques`).
 */
export function moyenneAvisdoc(index: IndexAvis, idsHistoriques: string[] = []): Moyenne | null {
  const historiques = [...new Set(idsHistoriques)].map((id) => index.parId.get(id)).filter((a): a is AvisBrut => !!a);
  // Avis en journée : export, journées historiques et rattachements par correction, chacun une fois.
  const enJournee = new Set([...[...index.parCle.values()].flat(), ...historiques, ...index.corrections.appliquees.flatMap((c) => c.avis)]);
  const r = repartir([...enJournee]);
  if (!r.renseignes) return null;
  const p = (n: number) => (n / r.renseignes) * 100;
  return { renseignes: r.renseignes, pConsultation: p(r.consultation), pExerese: p(r.exerese), pOrientation: p(r.consultation + r.exerese) };
}

const versAvisPatient = (a: AvisBrut): AvisPatient => {
  const i = issue(a.reco);
  return { patient: a.patient, issue: i, sexe: a.sexe, age: a.age, requerant: a.requerant };
};

/** Suivi d'une ligne : rien sur SEUIL_AIPD avis ou moins. */
const suiviLigne = (avis: AvisBrut[]) => {
  const s = suiviPatients(avis.map(versAvisPatient));
  return { patients: s.patients, suivi: avis.length > SEUIL_AIPD ? { orientes: s.orientes, renseignes: s.renseignes } : null };
};

type Suivi = { orientes: number; renseignes: number } | null;

/** Une journée du bilan. */
export interface LigneBilan {
  date: string;
  lieu: string;
  avis: number;
  patients: number;
  suivi: Suivi;
}

/** Un requérant (« Requérant 1 »…, jamais le nom) et ses journées. */
export interface RequerantBilan {
  libelle: string;
  patients: number;
  suivi: Suivi;
  journees: { date: string; lieu: string; patients: number; suivi: Suivi }[];
}

export interface BilanPeriode {
  du: string;
  au: string;
  journees: LigneBilan[];
  avis: number;
  /** Patients vus : dédupliqués sur chaque journée, additionnés. */
  patients: number;
  /** null si ≤ SEUIL_AIPD avis sur la période. */
  resultats: { renseignes: number; nonIndispensable: number; consultation: number; exerese: number } | null;
  /** null si trop peu de délais mesurés. */
  delais: { mesures: number; medianeH: number; sous24h: number; sous48h: number; sous96h: number } | null;
  /** Orientation et profil des patients ; null si ≤ SEUIL_AIPD avis sur la période. */
  bilanPatients: BilanPatients | null;
  /** Requérants distincts ayant envoyé au moins un avis. */
  requerantsMobilises: number;
  /** Les journées groupées par requérant anonymisé. */
  requerants: RequerantBilan[];
}

/** Bilan agrégé des journées passées comprises entre `du` et `au` (bornes incluses, vides = sans borne). */
export function bilanPeriode(js: JourneeClient[], index: IndexAvis, du: string, au: string): BilanPeriode {
  const retenues = js.filter((j) => (!du || j.date >= du) && (!au || j.date <= au));
  const lignes = retenues.map((j) => ({ j, avis: avisDe(j, index) }));
  const tous = lignes.flatMap((l) => l.avis);
  const r = repartir(tous);
  const delais = tous.map((a) => a.delaiH).filter((x): x is number => x !== null).sort((a, b) => a - b);
  const m = delais.length;
  return {
    du,
    au,
    journees: lignes.map((l) => ({ date: l.j.date, lieu: l.j.lieu, avis: l.avis.length, ...suiviLigne(l.avis) })),
    avis: tous.length,
    patients: lignes.reduce((s, l) => s + new Set(l.avis.map((a) => a.patient)).size, 0),
    resultats: tous.length > SEUIL_AIPD ? { renseignes: r.renseignes, nonIndispensable: r.non, consultation: r.consultation, exerese: r.exerese } : null,
    delais: m > SEUIL_AIPD
      ? {
          mesures: m,
          medianeH: m % 2 ? delais[(m - 1) / 2] : (delais[m / 2 - 1] + delais[m / 2]) / 2,
          sous24h: delais.filter((d) => d <= 24).length,
          sous48h: delais.filter((d) => d <= 48).length,
          sous96h: delais.filter((d) => d <= 96).length,
        }
      : null,
    bilanPatients: tous.length > SEUIL_AIPD ? bilanPatients(lignes.map((l) => l.avis.map(versAvisPatient))) : null,
    requerantsMobilises: new Set(tous.map((a) => a.requerant.trim().toLowerCase()).filter(Boolean)).size,
    requerants: requerantsDe(lignes),
  };
}

/** Les journées groupées par requérant, numérotés dans l'ordre de leur première journée. */
function requerantsDe(lignes: { j: JourneeClient; avis: AvisBrut[] }[]): RequerantBilan[] {
  const numeros = new Map<string, number>();
  const groupes = new Map<string, { libelle: string; journees: { j: JourneeClient; avis: AvisPatient[] }[] }>();
  for (const l of [...lignes].sort((a, b) => a.j.date.localeCompare(b.j.date))) {
    for (const r of parRequerant(l.avis.map(versAvisPatient), numeros)) {
      const g = groupes.get(r.libelle) ?? { libelle: r.libelle, journees: [] };
      g.journees.push({ j: l.j, avis: r.avis });
      groupes.set(r.libelle, g);
    }
  }
  const rang = (libelle: string) => Number(libelle.replace(/\D/g, "")) || Infinity;
  const suivi = (n: number, s: { orientes: number; renseignes: number }): Suivi =>
    n > SEUIL_AIPD ? { orientes: s.orientes, renseignes: s.renseignes } : null;
  return [...groupes.values()].sort((a, b) => rang(a.libelle) - rang(b.libelle)).map((g) => {
    const total = bilanPatients(g.journees.map((x) => x.avis));
    const nAvis = g.journees.reduce((s, x) => s + x.avis.length, 0);
    return {
      libelle: g.libelle,
      patients: total.patients,
      suivi: suivi(nAvis, total),
      journees: g.journees.map((x) => {
        const s = suiviPatients(x.avis);
        return { date: x.j.date, lieu: x.j.lieu, patients: s.patients, suivi: suivi(x.avis.length, s) };
      }),
    };
  });
}
