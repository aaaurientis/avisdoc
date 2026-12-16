import { affichageStats } from "./masquage";
// Expertises — lecture de l'extraction CSV (une ligne = un avis) et calculs.
//
// Deux formats : l'ancien (nov. 2026 : « Identifiant dossier », « Date d'envoi »…) et le nouveau
// (déc. 2026 : « id », « Date_de_création »…, dates en UTC, numéro de journée dans « jour_de_l'événement »,
// requis par e-mail). Le serveur ne transmet que les colonnes utiles (_shared/extraction-expertises.ts).
// Une expertise faite lors d'une journée de dépistage porte Date événement + Lieu + Numéro journée :
// ce triplet retrouve sa journée sans ambiguïté (vérifié sur l'extraction du 14/11/2026).
// Les autres (colonnes vides) sont des téléexpertises hors journée.
// Fonctions pures : testées dans expertises.test.ts.

import { decouperCsv, jourDe, nettoyer, type JourneeDepistage, type LigneHistorique } from "./journees";
import { COLONNES_EXPERTISES, normaliserEntete, type ChampExpertise } from "../../../supabase/functions/_shared/extraction-expertises";

export interface Expertise {
  id: string;
  /** Date et heure d'envoi (« AAAA-MM-JJ HH:MM »). */
  envoi: string;
  affectation: string;
  reponse: string;
  /** Délai de traitement en heures ; mesuré depuis fin août 2026 seulement. */
  delaiH: number | null;
  requerant: string;
  profession: string;
  requis: string;
  /** Nouveau format (déc. 2026) : e-mail du requis ; `requis` porte alors son nom (journées) ou un nom tiré de l'e-mail. */
  requisEmail?: string;
  recommandation: string;
  delaiRecoJours: number | null;
  urgent: boolean;
  statut: string;
  /** Journée de dépistage : date (AAAA-MM-JJ), lieu, numéro — vides hors journée. */
  date: string;
  lieu: string;
  numero: number | null;
  /** Nouveau format (déc. 2026) — patient pseudonymisé : identifiant, sexe, année de naissance, département. */
  patientId?: string;
  sexe?: "F" | "H" | "";
  anneeNaissance?: number | null;
  departementPatient?: string;
  /** Réponse rédigée par le requis (texte libre). */
  reponseTexte?: string;
  /** Diagnostic préliminaire : « CA » (carcinome), « ML » (mélanome), « Non concerné » ou vide. */
  diagnostic?: string;
  /** Zone de chaque photo du dossier (« teteVisage », « hautDuDos »… ; « ? » : non précisée). */
  photos?: string[];
  /** Interrogatoire (facteurs de risque) : « Oui », « Non », « Inconnue » ; vide si la question n'a pas été posée. */
  interrogatoire?: Interrogatoire;
  /** Rattachée à une journée historique (recomposée : envoyée hors planning avant la plateforme). */
  historique?: boolean;
  /** Rattachée à une journée par une correction d'affectation (Admin › Affectations des journées). */
  corrige?: boolean;
}

const normaliser = normaliserEntete;

/** Colonnes attendues dans l'ancien format (signalées si absentes) ; le statut est facultatif (absent depuis décembre 2026). */
const ATTENDUES: ChampExpertise[] = ["id", "envoi", "affectation", "reponse", "delaiH", "requerant", "profession", "requis", "recommandation", "delaiRecoJours", "urgent", "date", "lieu", "numero"];

const nombreOuRien = (v: string): number | null => {
  const s = v.replace(",", ".");
  return s && Number.isFinite(Number(s)) ? Number(s) : null;
};

const PARIS = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/** « 2026-12-08T21:05:31.000Z » (UTC) → « 2026-12-08 22:05 » (heure de Paris) ; les autres formats sont gardés. */
export function heureParis(v: string): string {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?Z$/.test(v)) return v;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return v;
  const p = Object.fromEntries(PARIS.formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
}

/** Professions du nouveau format (codes) → libellés. */
const PROFESSIONS: Record<string, string> = { infirmier: "Infirmier(e)", infirmiere: "Infirmier(e)", medecinrequrent: "Médecin", medecinrequerant: "Médecin", medecin: "Médecin" };
const profession = (v: string) => PROFESSIONS[v.toLowerCase().replace(/[^a-z]/g, "")] ?? v;

/** « alice.martin@exemple.fr » → « Alice Martin » (à défaut du nom, retrouvé par les journées). */
export function nomDeEmail(email: string): string {
  const local = email.split("@")[0] ?? email;
  return local
    .split(/[._-]+/)
    .filter(Boolean)
    // Préfixes de comptes (« teleexpert.prenom.nom@… », « dr.nom@… ») et chiffres retirés.
    .filter((m, i) => !(i === 0 && /^(tele-?expert|teleexpertise|dr|docteur|pr)$/i.test(m)) && !/^\d+$/.test(m))
    .map((m) => m[0].toUpperCase() + m.slice(1).toLowerCase())
    .join(" ");
}

export interface ExtractionExpertises {
  expertises: Expertise[];
  colonnesManquantes: string[];
}

export function lireExpertises(texte: string): ExtractionExpertises {
  const [entete, ...corps] = decouperCsv(texte);
  if (!entete) return { expertises: [], colonnesManquantes: ATTENDUES };
  // Un champ peut venir de plusieurs colonnes (ancien et nouveau nom) : la première non vide gagne.
  const index = new Map<ChampExpertise, number[]>();
  entete.forEach((c, i) => {
    const champ = (COLONNES_EXPERTISES as Record<string, ChampExpertise>)[normaliser(c)];
    if (champ) index.set(champ, [...(index.get(champ) ?? []), i]);
  });
  const expertises = corps.map((cellules) => {
    const v = (champ: ChampExpertise) => {
      for (const i of index.get(champ) ?? []) {
        const x = nettoyer(cellules[i]);
        if (x) return x;
      }
      return "";
    };
    const requis = v("requis");
    const email = requis.includes("@") ? requis.toLowerCase() : undefined;
    return {
      id: v("id"),
      envoi: heureParis(v("envoi")),
      affectation: heureParis(v("affectation")),
      reponse: heureParis(v("reponse")),
      delaiH: nombreOuRien(v("delaiH")),
      requerant: v("requerant"),
      profession: profession(v("profession")),
      requis: email ? nomDeEmail(email) : requis,
      ...(email ? { requisEmail: email } : {}),
      recommandation: v("recommandation").replace(/\s+/g, " "),
      delaiRecoJours: nombreOuRien(v("delaiRecoJours")),
      urgent: /^(oui|yes|true|1)$/i.test(v("urgent")),
      statut: v("statut"),
      date: jourDe(v("date")),
      lieu: v("lieu"),
      numero: nombreOuRien(v("numero")),
      ...(index.has("patientId") ? nouveauxChamps(v) : {}),
    } satisfies Expertise;
  });
  const colonnesManquantes = ATTENDUES.filter((champ) => !index.has(champ));
  return { expertises, colonnesManquantes };
}

const ENTITES: Record<string, string> = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", eacute: "é", egrave: "è", ecirc: "ê", agrave: "à", acirc: "â", ccedil: "ç", ocirc: "ô", ucirc: "û", icirc: "î", iuml: "ï", euml: "ë", aelig: "æ", oelig: "œ", rsquo: "’", laquo: "«", raquo: "»", hellip: "…" };

/** La réponse du requis est saisie en HTML : texte brut, sans balises ni entités. */
export function texteBrut(html: string): string {
  return html
    .replace(/<\s*(br|\/p|\/div|\/li)[^>]*>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] === "#") {
        const c = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : Number(e.slice(1));
        return Number.isFinite(c) ? String.fromCodePoint(c) : m;
      }
      return ENTITES[e.toLowerCase()] ?? m;
    })
    .replace(/[ \t\u00a0]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .trim();
}

export type Reponse = "Oui" | "Non" | "Inconnue" | "";
export interface Interrogatoire {
  atcdCancer: Reponse;
  atcdFamilial: Reponse;
  phototypeClair: Reponse;
  immunodepression: Reponse;
}
const reponse = (x: string): Reponse => (/^oui$/i.test(x) ? "Oui" : /^non$/i.test(x) ? "Non" : /^inconnue?$/i.test(x) ? "Inconnue" : "");

/** Champs du nouveau format (patient, réponse, diagnostic, photos). */
function nouveauxChamps(v: (champ: ChampExpertise) => string): Partial<Expertise> {
  const sexe = v("sexe").toLowerCase();
  const annee = nombreOuRien(v("anneeNaissance"));
  const dep = v("departementPatient").toUpperCase();
  const photos = v("photos");
  return {
    patientId: v("patientId"),
    sexe: /^(f|female|femme)$/.test(sexe) ? "F" : /^(m|h|male|homme)$/.test(sexe) ? "H" : "",
    // Année plausible seulement (saisies « 19 », « 19855 »… écartées).
    anneeNaissance: annee !== null && annee >= 1900 && annee <= new Date().getFullYear() ? annee : null,
    // « 1 » → « 01 » ; Corse et outre-mer gardés tels quels.
    departementPatient: /^\d$/.test(dep) ? `0${dep}` : dep,
    reponseTexte: texteBrut(v("reponseTexte")),
    diagnostic: v("diagnostic"),
    photos: photos ? photos.split("|") : [],
    interrogatoire: {
      atcdCancer: reponse(v("atcdCancer")),
      atcdFamilial: reponse(v("atcdFamilial")),
      phototypeClair: reponse(v("phototypeClair")),
      immunodepression: reponse(v("immunodepression")),
    },
  };
}

/**
 * Nouveau format : le requis est un e-mail. Son nom est retrouvé dans les journées où il a rendu
 * des avis (colonne Requis de l'extraction des journées) ; à défaut, il est tiré de l'e-mail.
 * Renvoie le même tableau si rien ne change.
 */
export function nommerRequis(expertises: Expertise[], journees: JourneeDepistage[]): Expertise[] {
  if (!expertises.some((e) => e.requisEmail)) return expertises;
  const index = parJournee(expertises);
  const votes = new Map<string, Map<string, number>>();
  for (const j of journees) {
    if (!j.requis) continue;
    for (const e of index.get(cleJournee(j)) ?? []) {
      if (!e.requisEmail) continue;
      const v = votes.get(e.requisEmail) ?? new Map<string, number>();
      v.set(j.requis, (v.get(j.requis) ?? 0) + 1);
      votes.set(e.requisEmail, v);
    }
  }
  const nom = new Map([...votes].map(([email, v]) => [email, [...v].sort((a, b) => b[1] - a[1])[0][0]]));
  let change = false;
  const out = expertises.map((e) => {
    if (!e.requisEmail) return e;
    const n = nom.get(e.requisEmail) ?? nomDeEmail(e.requisEmail);
    if (n === e.requis) return e;
    change = true;
    return { ...e, requis: n };
  });
  return change ? out : expertises;
}

// ── Rattachement aux journées ────────────────────────────────────────────────

/** Dans l'export, avec sa journée (date d'événement + numéro). */
const dansExport = (e: Expertise) => !!e.date && e.numero !== null;
/** Avis rendu en journée : journée de l'export, journée historique recomposée, ou rattaché par correction. */
export const enJournee = (e: Expertise) => dansExport(e) || !!e.historique || !!e.corrige;

const cle = (date: string, lieu: string, numero: number | null) => `${date}|${normaliser(lieu)}|${numero ?? ""}`;
export const cleJournee = (j: JourneeDepistage) =>
  j.historique ? `h|${j.date}|${normaliser(j.lieu)}|${normaliser(j.requerant)}` : cle(j.date, j.lieu, j.numero);

/** Les expertises de chaque journée, par clé Date + Lieu + Numéro journée. */
export function parJournee(expertises: Expertise[]): Map<string, Expertise[]> {
  const m = new Map<string, Expertise[]>();
  for (const e of expertises) {
    if (!dansExport(e)) continue;
    const k = cle(e.date, e.lieu, e.numero);
    const l = m.get(k);
    if (l) l.push(e);
    else m.set(k, [e]);
  }
  return m;
}

/**
 * Marque les expertises des journées historiques (recomposition) : elles comptent « en journée ».
 * Renvoie le même tableau si rien ne change.
 */
export function marquerHistorique(expertises: Expertise[], idsHistoriques: Iterable<string>): Expertise[] {
  const ids = new Set(idsHistoriques);
  if (!ids.size && !expertises.some((e) => e.historique)) return expertises;
  return expertises.map((e) => (ids.has(e.id) === !!e.historique ? e : { ...e, historique: ids.has(e.id) }));
}

/** Le requérant d'une expertise (e-mail du nouveau format, nom de l'ancien) est-il celui de la ligne ? */
function memeRequerant(requerant: string, l: LigneHistorique): boolean {
  const r = normaliser(requerant.split("@")[0]);
  if (!r) return false;
  const colle = r.replace(/ /g, "");
  const noms = [l.requerant_nom, l.requerant_autre_nom ?? ""].flatMap((n) => normaliser(n).split(" ")).filter((m) => m.length >= 3);
  // « egamet », « euphrasie.gamet », « Gamet Euphrasie » : le nom de famille suffit, collé ou en mot.
  return noms.some((m) => (m.length >= 4 ? colle.includes(m) : ` ${r} `.includes(` ${m} `)));
}

export interface Recomposition {
  lignes: LigneHistorique[];
  /** Dossiers retrouvés par leur identifiant (rattachement enregistré). */
  retrouves: number;
  /** Dossiers rattachés à nouveau par requérant + jour d'envoi (identifiants absents de l'extraction). */
  rattaches: number;
  /** Lignes sans aucune expertise dans l'extraction. */
  sansExpertise: number;
}

/**
 * Recompose les journées historiques sur l'extraction affichée. Les identifiants enregistrés
 * (journees_historique.expertises_ids) qui sont dans l'extraction sont gardés ; pour une ligne dont
 * aucun ne l'est (identifiants d'un autre format, rattachement jamais fait), ses expertises sont
 * retrouvées comme lors de la reconstitution : même requérant, envoyées le jour de la journée, hors
 * planning (sans journée dans l'export). Un dossier n'est rattaché qu'à une ligne.
 */
export function recomposerHistorique(lignes: LigneHistorique[], expertises: Expertise[]): Recomposition {
  const r: Recomposition = { lignes, retrouves: 0, rattaches: 0, sansExpertise: 0 };
  if (!lignes.length || !expertises.length) return r;
  const ids = new Set(expertises.map((e) => e.id));
  const pris = new Set<string>();
  const gardes = lignes.map((l) => [...new Set((l.expertises_ids ?? []).filter((id) => ids.has(id)))]);
  gardes.flat().forEach((id) => pris.add(id));
  // Hors planning, par jour d'envoi.
  const parJour = new Map<string, Expertise[]>();
  for (const e of expertises) {
    if (dansExport(e) || !e.envoi || pris.has(e.id)) continue;
    const j = e.envoi.slice(0, 10);
    parJour.set(j, [...(parJour.get(j) ?? []), e]);
  }
  r.lignes = lignes.map((l, k) => {
    let liste = gardes[k];
    if (liste.length) r.retrouves += liste.length;
    else {
      liste = (parJour.get(l.date) ?? []).filter((e) => !pris.has(e.id) && memeRequerant(e.requerant, l)).map((e) => e.id);
      liste.forEach((id) => pris.add(id));
      r.rattaches += liste.length;
    }
    if (!liste.length) r.sansExpertise++;
    const avant = l.expertises_ids ?? [];
    return liste.length === avant.length && liste.every((id, i) => id === avant[i]) ? l : { ...l, expertises_ids: liste };
  });
  return r;
}

/**
 * L'index complété par les journées historiques : leurs expertises, envoyées hors planning, n'ont
 * ni date d'événement ni numéro de journée ; chaque journée historique porte leurs identifiants.
 */
export function indexerHistorique(index: Map<string, Expertise[]>, expertises: Expertise[], journees: JourneeDepistage[]): Map<string, Expertise[]> {
  const historiques = journees.filter((j) => j.historique && j.expertisesIds?.length);
  if (!historiques.length) return index;
  const parId = new Map(expertises.map((e) => [e.id, e]));
  const m = new Map(index);
  for (const j of historiques) {
    const liste = (j.expertisesIds ?? []).map((id) => parId.get(id)).filter((e): e is Expertise => !!e);
    if (liste.length) m.set(cleJournee(j), liste);
  }
  return m;
}

// ── Statistiques ─────────────────────────────────────────────────────────────

export interface Part {
  cle: string;
  nombre: number;
}

const compter = (liste: Expertise[], champ: (e: Expertise) => string): Part[] => {
  const n = new Map<string, number>();
  for (const e of liste) {
    const k = champ(e) || "(non renseigné)";
    n.set(k, (n.get(k) ?? 0) + 1);
  }
  return [...n.entries()].map(([cle, nombre]) => ({ cle, nombre })).sort((a, b) => b.nombre - a.nombre || a.cle.localeCompare(b.cle));
};

/** Valeur au rang p (0–1) d'une liste triée. */
const quantile = (tries: number[], p: number) => tries[Math.min(tries.length - 1, Math.floor(p * tries.length))];
const mediane = (v: number[]) => {
  if (!v.length) return null;
  const t = [...v].sort((a, b) => a - b);
  const m = Math.floor(t.length / 2);
  return t.length % 2 ? t[m] : (t[m - 1] + t[m]) / 2;
};

export interface Delais {
  /** Nombre d'avis dont le délai est mesuré. */
  mesures: number;
  mediane: number | null;
  moyenne: number | null;
  p90: number | null;
  sous24h: number;
  sous48h: number;
  sous96h: number;
}

export function delais(liste: Expertise[]): Delais {
  const v = liste.map((e) => e.delaiH).filter((x): x is number => x !== null).sort((a, b) => a - b);
  return {
    mesures: v.length,
    mediane: mediane(v),
    moyenne: v.length ? v.reduce((s, x) => s + x, 0) / v.length : null,
    p90: v.length ? quantile(v, 0.9) : null,
    sous24h: v.filter((x) => x <= 24).length,
    sous48h: v.filter((x) => x <= 48).length,
    sous96h: v.filter((x) => x <= 96).length,
  };
}

export interface Resume {
  total: number;
  urgentes: number;
  enJournee: number;
  recommandations: Part[];
  professions: Part[];
  requis: Part[];
  delais: Delais;
  /** Délai recommandé médian (jours), parmi les avis qui en donnent un. */
  delaiRecoMedian: number | null;
  /** Avis distincts par requérant (combien de professionnels ont envoyé). */
  requerants: number;
}

export function resumer(liste: Expertise[]): Resume {
  return {
    total: liste.length,
    urgentes: liste.filter((e) => e.urgent).length,
    enJournee: liste.filter(enJournee).length,
    recommandations: compter(liste, (e) => e.recommandation),
    professions: compter(liste, (e) => e.profession),
    requis: compter(liste, (e) => e.requis),
    delais: delais(liste),
    delaiRecoMedian: mediane(liste.map((e) => e.delaiRecoJours).filter((x): x is number => x !== null && x > 0)),
    requerants: new Set(liste.map((e) => e.requerant).filter(Boolean)).size,
  };
}

export interface Mois {
  mois: string;
  total: number;
  enJournee: number;
}

/** Expertises par mois d'envoi (AAAA-MM), sans trou entre le premier et le dernier mois. */
export function parMois(liste: Expertise[]): Mois[] {
  const n = new Map<string, Mois>();
  for (const e of liste) {
    const m = e.envoi.slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(m)) continue;
    const x = n.get(m) ?? { mois: m, total: 0, enJournee: 0 };
    x.total++;
    if (enJournee(e)) x.enJournee++;
    n.set(m, x);
  }
  const cles = [...n.keys()].sort();
  if (!cles.length) return [];
  const out: Mois[] = [];
  let [a, mo] = cles[0].split("-").map(Number);
  for (;;) {
    const k = `${a}-${String(mo).padStart(2, "0")}`;
    out.push(n.get(k) ?? { mois: k, total: 0, enJournee: 0 });
    if (k >= cles[cles.length - 1]) break;
    if (++mo > 12) {
      mo = 1;
      a++;
    }
  }
  return out;
}

export interface LigneRequis {
  requis: string;
  total: number;
  delaiMedian: number | null;
  /** Avis dont la recommandation est renseignée : base des taux ci-dessous. */
  renseignes: number;
  nonIndispensables: number;
  consultations: number;
  exereses: number;
  /** Avis qui orientent vers un dermatologue : consultation conseillée ou exérèse. */
  orientations: number;
  urgentes: number;
  /** Délai de suivi recommandé (jours) : somme et nombre d'avis qui en donnent un (> 0). */
  delaiSuiviSomme: number;
  delaiSuiviMesures: number;
}

/** Délai moyen de suivi recommandé (jours), ou null s'il n'y en a aucun. */
export const delaiSuiviMoyen = (l: { delaiSuiviSomme: number; delaiSuiviMesures: number }) =>
  l.delaiSuiviMesures ? l.delaiSuiviSomme / l.delaiSuiviMesures : null;

/** Trois issues possibles d'un avis. */
export type Issue = "non-indispensable" | "consultation" | "exerese" | null;
export function issueDe(e: Expertise): Issue {
  const r = e.recommandation.toLowerCase();
  if (!r) return null;
  if (/ex[eé]r[eè]se/.test(r)) return "exerese";
  if (/non indispensable/.test(r)) return "non-indispensable";
  if (/consultation/.test(r)) return "consultation";
  return null;
}

/**
 * Une ligne par requis : volume, délai médian, et ce que ses avis recommandent.
 * Le « taux de consultation » = orientations / avis renseignés.
 */
export function parRequis(liste: Expertise[]): LigneRequis[] {
  const m = new Map<string, Expertise[]>();
  for (const e of liste) m.set(e.requis || "(non renseigné)", [...(m.get(e.requis || "(non renseigné)") ?? []), e]);
  return [...m.entries()]
    .map(([requis, l]) => ({
      requis,
      total: l.length,
      delaiMedian: mediane(l.map((e) => e.delaiH).filter((x): x is number => x !== null)),
      renseignes: l.filter((e) => issueDe(e) !== null).length,
      nonIndispensables: l.filter((e) => issueDe(e) === "non-indispensable").length,
      consultations: l.filter((e) => issueDe(e) === "consultation").length,
      exereses: l.filter((e) => issueDe(e) === "exerese").length,
      orientations: l.filter((e) => issueDe(e) === "consultation" || issueDe(e) === "exerese").length,
      urgentes: l.filter((e) => e.urgent).length,
      ...(() => {
        const d = l.map((e) => e.delaiRecoJours).filter((x): x is number => x !== null && x > 0);
        return { delaiSuiviSomme: d.reduce((s, x) => s + x, 0), delaiSuiviMesures: d.length };
      })(),
    }))
    .sort((a, b) => b.total - a.total);
}

/** Recommandation la plus forte : l'exérèse. */
export const estExerese = (e: Expertise) => /ex[eé]r[eè]se/i.test(e.recommandation);

/** Période d'envoi, comptée en arrière depuis aujourd'hui. */
export type PeriodeExpertises = "12m" | "24m" | "annee" | "tout";
export function dansLaPeriode(liste: Expertise[], periode: PeriodeExpertises, aujourdhui = new Date()): Expertise[] {
  if (periode === "tout") return liste;
  const d = new Date(aujourdhui);
  if (periode === "annee") return liste.filter((e) => e.envoi.startsWith(String(d.getFullYear())));
  d.setMonth(d.getMonth() - (periode === "12m" ? 12 : 24));
  const borne = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  return liste.filter((e) => e.envoi.slice(0, 7) >= borne);
}

/**
 * Règle de l'AIPD : aucun détail sur le résultat (recommandation, exérèse, urgence, taux de
 * consultation) quand il porte sur 10 dossiers ou moins. Vaut pour le rapport client comme pour
 * les statistiques du Hub ; les volumes (nombre d'avis) et les délais restent visibles.
 */
export const SEUIL_RAPPORT = 10;
export const SEUIL_AIPD = SEUIL_RAPPORT;
// Admin › Réglages › Statistiques : les résultats dermatologiques peuvent être masqués partout dans le module.
export const resultatsVisibles = (nbDossiers: number) => affichageStats().resultatsDermato && nbDossiers > SEUIL_AIPD;
/** Rapport client : seuil de l'AIPD seulement (le réglage d'affichage des statistiques ne le change pas). */
export const rapportPossible = (nbDossiers: number) => nbDossiers > SEUIL_RAPPORT;
/** Ce qui s'affiche à la place d'un résultat masqué, et pourquoi. */
export const MASQUE = "—";
export const MOTIF_MASQUE = `Masqué : ${SEUIL_AIPD} dossiers ou moins (règle de l'AIPD).`;

// ── Besoins de consultation et moyenne AvisDoc ──────────────────────────────

export interface Repartition {
  /** Avis dont la recommandation est renseignée (base des pourcentages). */
  renseignes: number;
  non: number;
  consultation: number;
  exerese: number;
  /** Proportions (0–100, non arrondies) sur les avis renseignés. */
  pConsultation: number;
  pExerese: number;
  /** Consultation conseillée + exérèse : besoins de nouvelles consultations. */
  pOrientation: number;
}

export function repartition(liste: Expertise[]): Repartition {
  const r = { renseignes: 0, non: 0, consultation: 0, exerese: 0 };
  for (const e of new Map(liste.map((x) => [x.id, x])).values()) {
    const i = issueDe(e);
    if (!i) continue;
    r.renseignes++;
    if (i === "non-indispensable") r.non++;
    else if (i === "consultation") r.consultation++;
    else r.exerese++;
  }
  const p = (n: number) => (r.renseignes ? (n / r.renseignes) * 100 : 0);
  return { ...r, pConsultation: p(r.consultation), pExerese: p(r.exerese), pOrientation: p(r.consultation + r.exerese) };
}

/** Moyenne AvisDoc : tous les avis rendus lors des journées de dépistage. */
export const moyenneAvisdoc = (index: Map<string, Expertise[]>): Repartition => repartition([...index.values()].flat());
