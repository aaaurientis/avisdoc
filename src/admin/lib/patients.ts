// Expertises, nouveau format (décembre 2026) : patients, diagnostic préliminaire, photos, réponses
// des requis, requérants. Fonctions pures : testées dans patients.test.ts.
// Les patients sont pseudonymisés (patient_id) ; tout s'affiche en agrégé, sous les seuils de l'AIPD.

import { issueDe, type Expertise, type Part } from "./expertises";

/** Le nouveau format est-il là (patient, diagnostic, photos…) ? */
export const avecPatients = (liste: Expertise[]) => liste.some((e) => e.patientId !== undefined);

/** Clé d'un patient : son identifiant, à défaut le dossier (ancien format). */
const clePatient = (e: Expertise) => e.patientId || `dossier:${e.id}`;

/** Patients distincts (un patient vu deux fois le même jour ou sur deux journées compte une fois). */
export const nombrePatients = (liste: Expertise[]) => new Set(liste.map(clePatient)).size;

/** Un dossier par patient (le plus récent). */
export function unParPatient(liste: Expertise[]): Expertise[] {
  const m = new Map<string, Expertise>();
  for (const e of liste) {
    const k = clePatient(e);
    const x = m.get(k);
    if (!x || e.envoi > x.envoi) m.set(k, e);
  }
  return [...m.values()];
}

const parts = (n: Map<string, number>, ordre?: string[]): Part[] =>
  [...n.entries()]
    .map(([cle, nombre]) => ({ cle, nombre }))
    .sort((a, b) => (ordre ? ordre.indexOf(a.cle) - ordre.indexOf(b.cle) : b.nombre - a.nombre || a.cle.localeCompare(b.cle)));

const compter = <T,>(liste: T[], cle: (x: T) => string | null) => {
  const n = new Map<string, number>();
  for (const x of liste) {
    const k = cle(x);
    if (k !== null) n.set(k, (n.get(k) ?? 0) + 1);
  }
  return n;
};

// ── Diagnostic préliminaire ──────────────────────────────────────────────────

export const DIAGNOSTICS = ["Carcinome (CA)", "Mélanome (ML)", "Non concerné", "Non renseigné"] as const;

export function libelleDiagnostic(d: string | undefined): (typeof DIAGNOSTICS)[number] {
  const s = (d ?? "").trim().toUpperCase();
  if (s === "CA") return "Carcinome (CA)";
  if (s === "ML") return "Mélanome (ML)";
  if (s) return "Non concerné";
  return "Non renseigné";
}

export interface Diagnostics {
  /** Dossiers qui demandent une consultation ou une exérèse. */
  total: number;
  /** Dont le diagnostic préliminaire est renseigné. */
  renseignes: number;
  parts: Part[];
  /** Par recommandation (consultation, exérèse) : CA / ML / non concerné / non renseigné. */
  parIssue: { issue: "consultation" | "exerese"; total: number; parts: Part[] }[];
  /** Premier envoi dont le diagnostic est renseigné (le champ est récent). */
  depuis: string | null;
}

/** Diagnostic préliminaire des dossiers qui demandent une consultation ou une exérèse. */
export function diagnostics(liste: Expertise[]): Diagnostics {
  const demandes = liste.filter((e) => {
    const i = issueDe(e);
    return i === "consultation" || i === "exerese";
  });
  const depuis = liste.filter((e) => (e.diagnostic ?? "").trim()).reduce<string | null>((m, e) => (m === null || e.envoi < m ? e.envoi : m), null);
  const repartir = (l: Expertise[]) => parts(compter(l, (e) => libelleDiagnostic(e.diagnostic)), [...DIAGNOSTICS]);
  return {
    total: demandes.length,
    renseignes: demandes.filter((e) => (e.diagnostic ?? "").trim()).length,
    parts: repartir(demandes),
    parIssue: (["exerese", "consultation"] as const).map((issue) => {
      const l = demandes.filter((e) => issueDe(e) === issue);
      return { issue, total: l.length, parts: repartir(l) };
    }),
    depuis,
  };
}

// ── Patients : sexe, âge, département ───────────────────────────────────────

export const TRANCHES_AGE = ["Moins de 30 ans", "30-44 ans", "45-59 ans", "60-74 ans", "75 ans et plus", "Âge inconnu"];

export function trancheAge(anneeNaissance: number | null | undefined, anneeAvis: number): string {
  if (!anneeNaissance) return "Âge inconnu";
  const a = anneeAvis - anneeNaissance;
  if (a < 0 || a > 110) return "Âge inconnu";
  if (a < 30) return TRANCHES_AGE[0];
  if (a < 45) return TRANCHES_AGE[1];
  if (a < 60) return TRANCHES_AGE[2];
  if (a < 75) return TRANCHES_AGE[3];
  return TRANCHES_AGE[4];
}

export interface ProfilPatients {
  patients: number;
  sexe: Part[];
  ages: Part[];
  ageMedian: number | null;
  departements: Part[];
}

/** Profil des patients distincts (un dossier par patient). */
export function profilPatients(liste: Expertise[]): ProfilPatients {
  const p = unParPatient(liste);
  const age = (e: Expertise) => (e.anneeNaissance ? Number(e.envoi.slice(0, 4)) - e.anneeNaissance : null);
  const ages = p.map(age).filter((a): a is number => a !== null && a >= 0 && a <= 110).sort((a, b) => a - b);
  return {
    patients: p.length,
    sexe: parts(compter(p, (e) => (e.sexe === "F" ? "Femmes" : e.sexe === "H" ? "Hommes" : "Non renseigné")), ["Femmes", "Hommes", "Non renseigné"]).filter((x) => x.nombre),
    ages: parts(compter(p, (e) => trancheAge(e.anneeNaissance, Number(e.envoi.slice(0, 4)))), TRANCHES_AGE),
    ageMedian: ages.length ? ages[Math.floor(ages.length / 2)] : null,
    departements: parts(compter(p, (e) => e.departementPatient || "Non renseigné")),
  };
}

// ── Photos ──────────────────────────────────────────────────────────────────

/** « teteVisage » → « Tête, visage » (zones de l'application requérant). */
const ZONES: Record<string, string> = {
  teteVisage: "Tête, visage",
  tete: "Tête",
  cou: "Cou",
  cuirCheveluNuque: "Cuir chevelu, nuque",
  epaules: "Épaules",
  thorax: "Thorax",
  poitrine: "Poitrine",
  abdomen: "Abdomen",
  hautDuDos: "Haut du dos",
  dosSuperieur: "Haut du dos",
  basDuDos: "Bas du dos",
  dosInferieur: "Bas du dos",
  fesses: "Fesses",
  brasGauche: "Bras",
  brasDroite: "Bras",
  brasDroit: "Bras",
  avantBrasGauche: "Avant-bras",
  avantBrasDroit: "Avant-bras",
  avantBrasDroite: "Avant-bras",
  mains: "Mains",
  cuisseGauche: "Cuisses",
  cuisseDroite: "Cuisses",
  jambeGauche: "Jambes",
  jambeDroite: "Jambes",
  molletGauche: "Mollets",
  molletDroit: "Mollets",
  pieds: "Pieds",
  "?": "Non précisée",
};

export function libelleZone(z: string): string {
  if (ZONES[z]) return ZONES[z];
  // Zone inconnue : « organesGenitaux » → « Organes genitaux ».
  const s = z.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
  return s ? s[0].toUpperCase() + s.slice(1) : "Non précisée";
}

export const TRANCHES_PHOTOS = ["1", "2-3", "4-6", "7-10", "Plus de 10"];
const tranchePhotos = (n: number) => (n <= 1 ? "1" : n <= 3 ? "2-3" : n <= 6 ? "4-6" : n <= 10 ? "7-10" : "Plus de 10");

export interface Photos {
  photos: number;
  dossiers: number;
  patients: number;
  parDossier: number | null;
  parPatient: number | null;
  /** Patients selon leur nombre de photos (tous dossiers confondus). */
  repartition: Part[];
  /** Photos par zone du corps. */
  zones: Part[];
  /** Patients ayant au moins une photo de la zone. */
  patientsParZone: Map<string, number>;
}

export function photos(liste: Expertise[]): Photos {
  const avec = liste.filter((e) => e.photos?.length);
  const parPatient = new Map<string, string[]>();
  for (const e of avec) parPatient.set(clePatient(e), [...(parPatient.get(clePatient(e)) ?? []), ...e.photos!]);
  const total = avec.reduce((s, e) => s + e.photos!.length, 0);
  const patientsParZone = new Map<string, number>();
  for (const zs of parPatient.values()) for (const z of new Set(zs.map(libelleZone))) patientsParZone.set(z, (patientsParZone.get(z) ?? 0) + 1);
  return {
    photos: total,
    dossiers: avec.length,
    patients: parPatient.size,
    parDossier: avec.length ? total / avec.length : null,
    parPatient: parPatient.size ? total / parPatient.size : null,
    repartition: parts(compter([...parPatient.values()], (zs) => tranchePhotos(zs.length)), TRANCHES_PHOTOS),
    zones: parts(compter(avec.flatMap((e) => e.photos!), libelleZone)),
    patientsParZone,
  };
}

// ── Réponses des requis : ce qui revient le plus ─────────────────────────────

const MOTS_VIDES = new Set(
  (
    "a au aux avec ce ces cet cette dans de des du elle en et eux il ils je la le les leur lui ma mais me mes moi mon ne nos notre nous on ou par pas pour qu que qui sa se ses son sur ta te tes toi ton tu un une vos votre vous y " +
    "est sont etre être ete été a ai as avons avez ont avoir fait faire peut peuvent plus tres très bien si sans comme aussi donc car ni dont ici the l d j n s c m t qu' " +
    "bonjour merci cordialement madame monsieur mme mr dr docteur bonne journee journée pendant type agit faut font semble semblent cela ceci celle celui tout tous toute toutes autre autres entre"
  ).split(/\s+/),
);

/** Variantes regroupées : nævus / naevus, bénin / bénigne, pluriels. */
const LEMMES: Record<string, string> = { benigne: "benin", benins: "benin", benignes: "benin", naevi: "naevus", nevus: "naevus", nevi: "naevus" };
const normaliserMot = (m: string) => {
  const s = m.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/æ/g, "ae").replace(/œ/g, "oe");
  const l = LEMMES[s] ?? s;
  // Pluriel simple (« lésions » → « lésion ») ; les mots courts et en « -us » sont gardés.
  const sing = l.length > 4 && /[sx]$/.test(l) && !/us$/.test(l) ? l.slice(0, -1) : l;
  return LEMMES[sing] ?? sing;
};

export interface Expression {
  expression: string;
  /** Dossiers où elle apparaît. */
  dossiers: number;
}

/**
 * Expressions de 1 à 3 mots les plus fréquentes dans les réponses, comptées une fois par dossier.
 * Les mots vides sont retirés ; une expression courte presque toujours incluse dans une plus longue
 * (80 % de ses dossiers ou plus) n'est pas répétée.
 */
export function expressionsFrequentes(liste: Expertise[], max = 20, minDossiers = 3): Expression[] {
  const n = new Map<string, number>();
  const forme = new Map<string, Map<string, number>>();
  for (const e of liste) {
    const texte = e.reponseTexte ?? "";
    if (!texte) continue;
    const vus = new Set<string>();
    // Phrases : une expression ne franchit pas une ponctuation.
    for (const phrase of texte.split(/[.,;:!?()\n\r"«»\-–—/]+/)) {
      const mots = phrase.split(/[\s']+/).filter((m) => m && /\p{L}/u.test(m));
      for (let i = 0; i < mots.length; i++) {
        for (let k = 1; k <= 3 && i + k <= mots.length; k++) {
          const groupe = mots.slice(i, i + k);
          const cles = groupe.map(normaliserMot);
          if (MOTS_VIDES.has(cles[0]) || MOTS_VIDES.has(cles[k - 1])) continue;
          if (k === 1 && cles[0].length < 4) continue;
          const cle = cles.join(" ");
          if (vus.has(cle)) continue;
          vus.add(cle);
          n.set(cle, (n.get(cle) ?? 0) + 1);
          const f = forme.get(cle) ?? new Map<string, number>();
          const affiche = groupe.join(" ").toLowerCase();
          f.set(affiche, (f.get(affiche) ?? 0) + 1);
          forme.set(cle, f);
        }
      }
    }
  }
  const candidats = [...n.entries()].filter(([, c]) => c >= minDossiers).sort((a, b) => b[1] - a[1] || b[0].split(" ").length - a[0].split(" ").length);
  // Retire une expression incluse dans une plus longue presque aussi fréquente.
  const longues = candidats.filter(([c]) => c.includes(" "));
  const out: Expression[] = [];
  for (const [cle, c] of candidats) {
    if (longues.some(([l, cl]) => l !== cle && ` ${l} `.includes(` ${cle} `) && cl >= 0.8 * c)) continue;
    const f = [...forme.get(cle)!.entries()].sort((a, b) => b[1] - a[1])[0][0];
    out.push({ expression: f, dossiers: c });
    if (out.length >= max) break;
  }
  return out;
}

/** Lésions et diagnostics cherchés dans les réponses (texte sans accents, minuscules). */
export const LESIONS: { libelle: string; motif: RegExp }[] = [
  { libelle: "Nævus", motif: /\bn(ae|e)v(us|i)\b/ },
  { libelle: "Kératose séborrhéique", motif: /\bkeratoses? seborrheiques?\b/ },
  { libelle: "Kératose actinique", motif: /\bkeratoses? actiniques?\b/ },
  { libelle: "Carcinome basocellulaire", motif: /\b(carcinomes? basocellulaires?|cbc)\b/ },
  { libelle: "Carcinome épidermoïde", motif: /\b(carcinomes? (epidermoides?|spinocellulaires?)|cec)\b/ },
  { libelle: "Carcinome (sans précision)", motif: /\bcarcinomes?\b(?! (basocellulaire|epidermoide|spinocellulaire))/ },
  { libelle: "Mélanome", motif: /\bmelanomes?\b/ },
  { libelle: "Lentigo", motif: /\blentigo|lentigines?\b/ },
  { libelle: "Angiome", motif: /\bangiomes?\b/ },
  { libelle: "Dermatofibrome", motif: /\bdermatofibromes?|histiocytofibromes?\b/ },
  { libelle: "Verrue", motif: /\bverrues?\b/ },
  { libelle: "Kyste", motif: /\bkystes?\b/ },
  { libelle: "Molluscum", motif: /\bmolluscum\b/ },
  { libelle: "Eczéma", motif: /\beczemas?\b/ },
  { libelle: "Psoriasis", motif: /\bpsoriasis\b/ },
  { libelle: "Mycose", motif: /\b(mycoses?|dermatophytie)\b/ },
  { libelle: "Acné", motif: /\bacnes?\b/ },
  { libelle: "Rosacée", motif: /\brosacees?\b/ },
];

/** Dossiers dont la réponse cite chaque lésion (une fois par dossier), du plus au moins fréquent. */
export function lesionsCitees(liste: Expertise[]): { parts: Part[]; reponses: number } {
  const n = new Map<string, number>();
  let reponses = 0;
  for (const e of liste) {
    if (!e.reponseTexte) continue;
    reponses++;
    const t = e.reponseTexte.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/æ/g, "ae");
    for (const l of LESIONS) if (l.motif.test(t)) n.set(l.libelle, (n.get(l.libelle) ?? 0) + 1);
  }
  return { parts: parts(n), reponses };
}

// ── Requérants ──────────────────────────────────────────────────────────────

export interface CompteRequerant {
  id: string;
  nom: string;
}

export interface LigneRequerant {
  email: string;
  compte: CompteRequerant | null;
  avis: number;
  patients: number;
  enJournee: number;
  dernier: string;
}

/** Avis par requérant (e-mail), relié à son compte requerants.avisdoc.fr quand il existe. */
export function parRequerant(liste: Expertise[], comptes: Map<string, CompteRequerant>, enJournee: (e: Expertise) => boolean): LigneRequerant[] {
  const m = new Map<string, Expertise[]>();
  for (const e of liste) {
    const k = (e.requerant || "(non renseigné)").toLowerCase();
    m.set(k, [...(m.get(k) ?? []), e]);
  }
  return [...m.entries()]
    .map(([email, l]) => ({
      email,
      compte: comptes.get(email) ?? null,
      avis: l.length,
      patients: nombrePatients(l),
      enJournee: l.filter(enJournee).length,
      dernier: l.reduce((d, e) => (e.envoi > d ? e.envoi : d), ""),
    }))
    .sort((a, b) => b.avis - a.avis);
}

// ── Patients à plusieurs dossiers ───────────────────────────────────────────

const jourEnvoi = (e: Expertise) => e.envoi.slice(0, 10);
const oriente = (e: Expertise) => {
  const i = issueDe(e);
  return i === null ? null : i !== "non-indispensable";
};
/** Un ensemble de dossiers : orienté si l'un conseille une consultation ou une exérèse ; null si aucun n'est renseigné. */
const orienteUnDe = (l: Expertise[]) => {
  const r = l.map(oriente).filter((x): x is boolean => x !== null);
  return r.length ? r.some(Boolean) : null;
};
const quartiles = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? { q1: s[Math.floor((s.length - 1) / 4)], mediane: s[Math.floor((s.length - 1) / 2)], q3: s[Math.floor((3 * (s.length - 1)) / 4)] } : null;
};
const medianeDe = (xs: number[]) => quartiles(xs)?.mediane ?? null;
const ageDe = (e: Expertise) => {
  const a = e.anneeNaissance ? Number(e.envoi.slice(0, 4)) - e.anneeNaissance : null;
  return a !== null && a >= 0 && a <= 110 ? a : null;
};
const ages = (l: Expertise[]) => l.map(ageDe).filter((a): a is number => a !== null);

export const EVOLUTIONS = ["Rassurant → rassurant", "Rassurant → orienté", "Orienté → rassurant", "Orienté → orienté"] as const;
export const TRANCHES_DOSSIERS = ["2 dossiers", "3 dossiers", "4 dossiers", "5 dossiers et plus"];

export interface DossiersMultiples {
  patients: number;
  /** Patients à deux dossiers ou plus, et leurs dossiers. */
  multiples: number;
  dossiers: number;
  tailles: Part[];
  /** Tous leurs dossiers le même jour (plusieurs lésions vues ensemble). */
  memeJour: number;
  /** Revenus un autre jour (nouveau passage). */
  revenus: number;
  /** Orientation (consultation ou exérèse) comptée par dossier et par patient, sur tous les patients. */
  orientation: { dossiers: { n: number; sur: number }; patients: { n: number; sur: number } };
  /** Patients vus le même jour pour plusieurs lésions : au moins une orientée. */
  memeJourOrientes: { n: number; sur: number };
  /** Jours entre le premier et le deuxième passage. */
  ecartJours: { q1: number; mediane: number; q3: number } | null;
  /** Recommandation du premier passage → des passages suivants. */
  evolution: Part[];
  /** Revenus sans passer par une journée de dépistage. */
  revenusHorsJournee: number;
  ageMedian: { uniques: number | null; memeJour: number | null; revenus: number | null };
}

/** Patients à plusieurs dossiers : plusieurs lésions le même jour, ou retour un autre jour. */
export function dossiersMultiples(liste: Expertise[], enJournee: (e: Expertise) => boolean): DossiersMultiples {
  const par = new Map<string, Expertise[]>();
  for (const e of liste) {
    const k = clePatient(e);
    const l = par.get(k);
    if (l) l.push(e);
    else par.set(k, [e]);
  }
  const tous = [...par.values()];
  const multi = tous.filter((l) => l.length > 1).map((l) => [...l].sort((a, b) => a.envoi.localeCompare(b.envoi)));
  const memeJour = multi.filter((l) => new Set(l.map(jourEnvoi)).size === 1);
  const revenus = multi.filter((l) => new Set(l.map(jourEnvoi)).size > 1);
  const ecarts: number[] = [];
  const evolution = new Map<string, number>();
  for (const l of revenus) {
    const jours = [...new Set(l.map(jourEnvoi))].sort();
    ecarts.push(Math.round((Date.parse(jours[1]) - Date.parse(jours[0])) / 864e5));
    const avant = orienteUnDe(l.filter((e) => jourEnvoi(e) === jours[0]));
    const apres = orienteUnDe(l.filter((e) => jourEnvoi(e) !== jours[0]));
    if (avant === null || apres === null) continue;
    const k = `${avant ? "Orienté" : "Rassurant"} → ${apres ? "orienté" : "rassurant"}`;
    evolution.set(k, (evolution.get(k) ?? 0) + 1);
  }
  const parPatient = tous.map(orienteUnDe).filter((x): x is boolean => x !== null);
  const parDossier = liste.map(oriente).filter((x): x is boolean => x !== null);
  const mjo = memeJour.map(orienteUnDe).filter((x): x is boolean => x !== null);
  return {
    patients: tous.length,
    multiples: multi.length,
    dossiers: multi.reduce((s, l) => s + l.length, 0),
    tailles: parts(compter(multi, (l) => TRANCHES_DOSSIERS[Math.min(l.length, 5) - 2]), TRANCHES_DOSSIERS).filter((x) => x.nombre),
    memeJour: memeJour.length,
    revenus: revenus.length,
    orientation: {
      dossiers: { n: parDossier.filter(Boolean).length, sur: parDossier.length },
      patients: { n: parPatient.filter(Boolean).length, sur: parPatient.length },
    },
    memeJourOrientes: { n: mjo.filter(Boolean).length, sur: mjo.length },
    ecartJours: quartiles(ecarts),
    evolution: parts(evolution, [...EVOLUTIONS]),
    revenusHorsJournee: revenus.filter((l) => !l.some(enJournee)).length,
    ageMedian: {
      uniques: medianeDe(ages(tous.filter((l) => l.length === 1).map((l) => l[0]))),
      memeJour: medianeDe(ages(memeJour.map((l) => l[0]))),
      revenus: medianeDe(ages(revenus.map((l) => l[0]))),
    },
  };
}

// ── Requérants hors journées de dépistage ───────────────────────────────────

export interface Profil {
  dossiers: number;
  patients: number;
  /** Consultation ou exérèse, et exérèse seule, sur les recommandations renseignées. */
  orientation: { n: number; exerese: number; sur: number };
  delaiMedianH: number | null;
  ageMedian: number | null;
  femmes: { n: number; sur: number };
}

export interface LigneHorsJournee {
  email: string;
  compte: CompteRequerant | null;
  hors: number;
  enJournee: number;
  /** Première journée de dépistage du requérant (jour d'envoi de son premier avis en journée). */
  premiereJournee: string | null;
  /** Dossiers hors journée envoyés après sa première journée. */
  apresPremiereJournee: number;
  /** Dont envoyés le jour même ou dans les 3 jours suivant une de ses journées : sans doute des dossiers de la journée, sans date d'événement. */
  procheJournee: number;
  dernierHors: string;
}

export interface HorsJournee {
  hors: Profil;
  enJournee: Profil;
  requerants: { tous: number; horsSeulement: number; journeeSeulement: number; mixtes: number; poursuivent: number };
  /** Dossiers hors journée envoyés dans les 3 jours qui suivent une journée du même requérant. */
  procheJournee: number;
  professions: Part[];
  /** Part des dossiers hors journée envoyés par les 10 requérants les plus actifs hors journée. */
  top10: number;
  lignes: LigneHorsJournee[];
}

function profil(l: Expertise[]): Profil {
  const r = l.map(issueDe).filter((x) => x !== null);
  const p = unParPatient(l);
  const sexes = p.filter((e) => e.sexe === "F" || e.sexe === "H");
  return {
    dossiers: l.length,
    patients: nombrePatients(l),
    orientation: { n: r.filter((x) => x !== "non-indispensable").length, exerese: r.filter((x) => x === "exerese").length, sur: r.length },
    delaiMedianH: medianeDe(l.map((e) => e.delaiH).filter((x): x is number => x !== null)),
    ageMedian: medianeDe(ages(p)),
    femmes: { n: sexes.filter((e) => e.sexe === "F").length, sur: sexes.length },
  };
}

/** Activité des requérants hors journées de dépistage, comparée aux journées. */
export function horsJournee(liste: Expertise[], comptes: Map<string, CompteRequerant>, enJournee: (e: Expertise) => boolean): HorsJournee {
  const hors = liste.filter((e) => !enJournee(e));
  const par = new Map<string, Expertise[]>();
  for (const e of liste) {
    const k = (e.requerant || "(non renseigné)").toLowerCase();
    const l = par.get(k);
    if (l) l.push(e);
    else par.set(k, [e]);
  }
  const lignes: LigneHorsJournee[] = [];
  let journeeSeulement = 0;
  for (const [email, l] of par) {
    const h = l.filter((e) => !enJournee(e));
    const j = l.filter(enJournee);
    if (!h.length) {
      journeeSeulement++;
      continue;
    }
    const premiere = j.length ? j.reduce((d, e) => (e.envoi < d ? e.envoi : d), j[0].envoi) : null;
    const journees = [...new Set(j.map((e) => e.date || jourEnvoi(e)))].map((d) => Date.parse(d));
    const proche = (e: Expertise) => {
      const t = Date.parse(jourEnvoi(e));
      return journees.some((d) => t >= d && t - d <= 3 * 864e5);
    };
    lignes.push({
      email,
      compte: comptes.get(email) ?? null,
      hors: h.length,
      enJournee: j.length,
      premiereJournee: premiere ? premiere.slice(0, 10) : null,
      apresPremiereJournee: premiere ? h.filter((e) => e.envoi > premiere).length : 0,
      procheJournee: h.filter(proche).length,
      dernierHors: h.reduce((d, e) => (e.envoi > d ? e.envoi : d), ""),
    });
  }
  lignes.sort((a, b) => b.hors - a.hors || a.email.localeCompare(b.email));
  return {
    hors: profil(hors),
    enJournee: profil(liste.filter(enJournee)),
    requerants: {
      tous: par.size,
      horsSeulement: lignes.filter((l) => !l.enJournee).length,
      journeeSeulement,
      mixtes: lignes.filter((l) => l.enJournee).length,
      poursuivent: lignes.filter((l) => l.apresPremiereJournee > 0).length,
    },
    procheJournee: lignes.reduce((s, l) => s + l.procheJournee, 0),
    professions: parts(compter(hors, (e) => e.profession || "Non renseignée")),
    top10: lignes.slice(0, 10).reduce((s, l) => s + l.hors, 0),
    lignes,
  };
}

// ── Facteurs individuels pour le modèle des zones à risque ──────────────────

/** Questions de l'interrogatoire retenues comme facteurs de risque de cancer cutané. */
export const QUESTIONS_RISQUE = [
  ["atcdCancer", "Antécédent de cancer cutané"],
  ["atcdFamilial", "Antécédent familial de mélanome"],
  ["phototypeClair", "Phototype clair"],
  ["immunodepression", "Immunodépression"],
] as const;

/** Références (sans facteur) : femme, 45-59 ans, réponse « non » à chaque question. */
export const REFERENCES_RISQUE = "femme de 45 à 59 ans, « non » à chaque question";

/**
 * Facteurs individuels d'un dossier (âge, sexe, interrogatoire), niveaux de référence omis.
 * Ancien format (sans données patient) : aucun facteur.
 */
export function facteursPatient(e: Expertise): string[] | undefined {
  if (!e.interrogatoire) return undefined;
  const f: string[] = [];
  const age = trancheAge(e.anneeNaissance, Number(e.envoi.slice(0, 4)));
  if (age !== "45-59 ans") f.push(`Âge : ${age === "Âge inconnu" ? "inconnu" : age}`);
  if (e.sexe === "H") f.push("Sexe : homme");
  else if (e.sexe !== "F") f.push("Sexe : non renseigné");
  for (const [cle, label] of QUESTIONS_RISQUE) {
    const r = e.interrogatoire[cle];
    if (r !== "Non") f.push(`${label} : ${r === "Oui" ? "oui" : r === "Inconnue" ? "inconnue" : "non renseigné"}`);
  }
  return f;
}
