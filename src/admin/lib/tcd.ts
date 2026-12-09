// Statistiques › Tableau croisé : un tableau croisé dynamique (TCD) sur les expertises, avec le
// nombre de photos de chaque dossier (la colonne calculée du CSV téléchargé).
// Fonctions pures : testées dans tcd.test.ts.
//
// Règle de l'AIPD : dès qu'une dimension porte sur un résultat dermatologique (recommandation,
// diagnostic préliminaire), une case de 10 dossiers ou moins est masquée.

import { enJournee, issueDe, SEUIL_AIPD, type Expertise, type Interrogatoire } from "./expertises";
import { DIAGNOSTICS, libelleDiagnostic, trancheAge, TRANCHES_AGE } from "./patients";

export interface Contexte {
  /** Client de la journée de chaque expertise (par identifiant), pour celles faites en journée. */
  clientDe: Map<string, string>;
  /** Lieu de la journée (journées historiques comprises, dont les expertises n'ont pas de lieu). */
  lieuDe: Map<string, string>;
}

/** Rubriques des « Champs disponibles », dans l'ordre d'affichage. */
export const GROUPES = ["Dates", "Journée", "Dossier", "Patient", "Interrogatoire", "Photos", "Résultat", "Identifiants"] as const;
export type Groupe = (typeof GROUPES)[number];

export interface Dimension {
  cle: string;
  label: string;
  groupe: Groupe;
  /** Porte sur un résultat dermatologique : masquage AIPD, et absente si les résultats sont masqués. */
  resultat?: boolean;
  /** Le nom d'un professionnel (affiché selon le réglage des noms). */
  nom?: boolean;
  valeur: (e: Expertise, ctx: Contexte) => string;
  /** Ordre fixe des modalités ; à défaut chronologique (mois, années) ou par effectif décroissant. */
  ordre?: readonly string[];
  chronologique?: boolean;
}

const NR = "Non renseigné";

export const TRANCHES_PHOTOS_TCD = ["0", "1", "2", "3", "4", "5", "6-10", "Plus de 10", NR] as const;
export const nombrePhotos = (e: Expertise): number | null => (e.photos ? e.photos.length : null);
const tranchePhotos = (n: number | null) => (n === null ? NR : n <= 5 ? String(n) : n <= 10 ? "6-10" : "Plus de 10");

const TRANCHES_DELAI = ["24 h ou moins", "24 à 48 h", "48 à 96 h", "Plus de 96 h", "Non mesuré"] as const;
const trancheDelai = (h: number | null) => (h === null ? "Non mesuré" : h <= 24 ? TRANCHES_DELAI[0] : h <= 48 ? TRANCHES_DELAI[1] : h <= 96 ? TRANCHES_DELAI[2] : TRANCHES_DELAI[3]);

const RECOS = ["Consultation non indispensable", "Consultation conseillée", "Exérèse indispensable", NR] as const;

const JOURS_SEMAINE = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"] as const;
const HEURES = Array.from({ length: 24 }, (_, h) => `${String(h).padStart(2, "0")} h`);
const jourDe = (t: string) => (/^\d{4}-\d{2}-\d{2}/.test(t) ? t.slice(0, 10) : "");
const utc = (j: string) => new Date(Date.UTC(Number(j.slice(0, 4)), Number(j.slice(5, 7)) - 1, Number(j.slice(8, 10))));
/** Jour de la semaine (lundi = 0) d'une date « AAAA-MM-JJ ». */
const rangJour = (j: string) => (utc(j).getUTCDay() + 6) % 7;
/** Semaine ISO 8601 : « 2026-S49 ». */
export function semaineIso(j: string): string {
  if (!j) return NR;
  const d = utc(j);
  d.setUTCDate(d.getUTCDate() + 3 - rangJour(j)); // le jeudi de la semaine
  const an = d.getUTCFullYear();
  const n = 1 + Math.floor((d.getTime() - Date.UTC(an, 0, 1)) / (7 * 86400000));
  return `${an}-S${String(n).padStart(2, "0")}`;
}
const heureDe = (t: string) => (/\d{2}:\d{2}$/.test(t) ? `${t.slice(-5, -3)} h` : NR);
const interro = (k: keyof Interrogatoire) => (e: Expertise) => e.interrogatoire?.[k] || NR;
const ORDRE_REPONSE = ["Oui", "Non", "Inconnue", NR];

export const DIMENSIONS: Dimension[] = [
  // Dates
  { cle: "jour", groupe: "Dates", label: "Date d'envoi (jour)", valeur: (e) => jourDe(e.envoi) || NR, chronologique: true },
  { cle: "semaine", groupe: "Dates", label: "Semaine d'envoi", valeur: (e) => semaineIso(jourDe(e.envoi)), chronologique: true },
  { cle: "mois", groupe: "Dates", label: "Mois d'envoi", valeur: (e) => e.envoi.slice(0, 7) || NR, chronologique: true },
  { cle: "annee", groupe: "Dates", label: "Année d'envoi", valeur: (e) => e.envoi.slice(0, 4) || NR, chronologique: true },
  { cle: "jourSemaine", groupe: "Dates", label: "Jour de la semaine (envoi)", valeur: (e) => (jourDe(e.envoi) ? JOURS_SEMAINE[rangJour(jourDe(e.envoi))] : NR), ordre: [...JOURS_SEMAINE, NR] },
  { cle: "heure", groupe: "Dates", label: "Heure d'envoi", valeur: (e) => heureDe(e.envoi), ordre: [...HEURES, NR] },
  { cle: "jourAffectation", groupe: "Dates", label: "Date d'affectation (jour)", valeur: (e) => jourDe(e.affectation) || NR, chronologique: true },
  { cle: "jourReponse", groupe: "Dates", label: "Date de réponse (jour)", valeur: (e) => jourDe(e.reponse) || NR, chronologique: true },
  { cle: "moisReponse", groupe: "Dates", label: "Mois de réponse", valeur: (e) => e.reponse.slice(0, 7) || NR, chronologique: true },
  // Journée de dépistage
  { cle: "journee", groupe: "Journée", label: "En journée de dépistage", valeur: (e) => (enJournee(e) ? "En journée" : "Hors journée"), ordre: ["En journée", "Hors journée"] },
  { cle: "dateJournee", groupe: "Journée", label: "Date de la journée", valeur: (e) => e.date || (enJournee(e) ? NR : "Hors journée"), chronologique: true },
  { cle: "client", groupe: "Journée", label: "Client (journées)", valeur: (e, c) => c.clientDe.get(e.id) || (enJournee(e) ? NR : "Hors journée") },
  { cle: "lieu", groupe: "Journée", label: "Lieu de la journée", valeur: (e, c) => c.lieuDe.get(e.id) || e.lieu || (enJournee(e) ? NR : "Hors journée") },
  // Dossier
  { cle: "profession", groupe: "Dossier", label: "Profession du requérant", valeur: (e) => e.profession || NR },
  { cle: "requis", groupe: "Dossier", label: "Requis (dermatologue)", nom: true, valeur: (e) => e.requis || NR },
  { cle: "delai", groupe: "Dossier", label: "Délai de réponse", valeur: (e) => trancheDelai(e.delaiH), ordre: TRANCHES_DELAI },
  { cle: "urgent", groupe: "Dossier", label: "Urgent", valeur: (e) => (e.urgent ? "Urgent" : "Non urgent"), ordre: ["Urgent", "Non urgent"] },
  // Patient
  { cle: "sexe", groupe: "Patient", label: "Sexe du patient", valeur: (e) => (e.sexe === "F" ? "Femme" : e.sexe === "H" ? "Homme" : NR), ordre: ["Femme", "Homme", NR] },
  { cle: "age", groupe: "Patient", label: "Tranche d'âge", valeur: (e) => trancheAge(e.anneeNaissance, Number(e.envoi.slice(0, 4))), ordre: TRANCHES_AGE },
  { cle: "departement", groupe: "Patient", label: "Département du patient", valeur: (e) => e.departementPatient || NR },
  // Interrogatoire (facteurs de risque)
  { cle: "atcdCancer", groupe: "Interrogatoire", label: "Antécédent de cancer cutané", valeur: interro("atcdCancer"), ordre: ORDRE_REPONSE },
  { cle: "atcdFamilial", groupe: "Interrogatoire", label: "Antécédent familial de mélanome", valeur: interro("atcdFamilial"), ordre: ORDRE_REPONSE },
  { cle: "phototypeClair", groupe: "Interrogatoire", label: "Phototype clair", valeur: interro("phototypeClair"), ordre: ORDRE_REPONSE },
  { cle: "immunodepression", groupe: "Interrogatoire", label: "Immunodépression", valeur: interro("immunodepression"), ordre: ORDRE_REPONSE },
  // Photos
  { cle: "photos", groupe: "Photos", label: "Nombre de photos", valeur: (e) => tranchePhotos(nombrePhotos(e)), ordre: TRANCHES_PHOTOS_TCD },
  // Résultat (AIPD)
  {
    cle: "recommandation",
    groupe: "Résultat",
    label: "Recommandation",
    resultat: true,
    valeur: (e) => {
      const i = issueDe(e);
      return i === "non-indispensable" ? RECOS[0] : i === "consultation" ? RECOS[1] : i === "exerese" ? RECOS[2] : NR;
    },
    ordre: RECOS,
  },
  { cle: "diagnostic", groupe: "Résultat", label: "Diagnostic préliminaire", resultat: true, valeur: (e) => libelleDiagnostic(e.diagnostic), ordre: DIAGNOSTICS },
  // Identifiants (une modalité par valeur)
  { cle: "idDossier", groupe: "Identifiants", label: "ID dossier", valeur: (e) => e.id || NR },
  { cle: "idPatient", groupe: "Identifiants", label: "ID patient", valeur: (e) => e.patientId || NR },
  { cle: "idRequerant", groupe: "Identifiants", label: "Requérant", nom: true, valeur: (e) => e.requerant || NR },
  { cle: "idJournee", groupe: "Identifiants", label: "Journée (date · lieu)", valeur: (e, c) => (e.date ? `${e.date} · ${c.lieuDe.get(e.id) || e.lieu}` : "Hors journée"), chronologique: true },
];

/** Identifiants sur lesquels compter les valeurs (renseignées) et les valeurs uniques. Une valeur vide ne compte pas. */
export const IDENTIFIANTS = [
  { cle: "dossier", label: "ID dossier", valeur: (e: Expertise) => e.id },
  { cle: "patient", label: "ID patient", valeur: (e: Expertise) => e.patientId ?? "" },
  { cle: "requerant", label: "Requérant", valeur: (e: Expertise) => e.requerant },
  { cle: "requis", label: "Requis", valeur: (e: Expertise) => e.requisEmail || e.requis },
  { cle: "journee", label: "Journée", valeur: (e: Expertise) => (e.date ? `${e.date}|${e.lieu}` : "") },
] as const;
export type CleIdentifiant = (typeof IDENTIFIANTS)[number]["cle"];

export type Mesure = "dossiers" | "patients" | "photos" | "photosParDossier" | `nb:${CleIdentifiant}` | `uniques:${CleIdentifiant}`;
export const MESURES_BASE: { cle: Mesure; label: string }[] = [
  { cle: "dossiers", label: "Nombre de dossiers" },
  { cle: "patients", label: "Nombre de patients" },
  { cle: "photos", label: "Nombre de photos" },
  { cle: "photosParDossier", label: "Photos par dossier (moyenne)" },
];
export const MESURES: { cle: Mesure; label: string }[] = [
  ...MESURES_BASE,
  ...IDENTIFIANTS.flatMap((i) => [
    { cle: `nb:${i.cle}` as Mesure, label: `${i.label} — nombre de valeurs` },
    { cle: `uniques:${i.cle}` as Mesure, label: `${i.label} — valeurs uniques` },
  ]),
];

interface Accu {
  dossiers: number;
  patients: Set<string>;
  photos: number;
  /** Dossiers dont le nombre de photos est connu (nouveau format) : base de la moyenne. */
  avecPhotos: number;
  /** Par identifiant demandé : nombre de valeurs renseignées. */
  nb: Map<string, number>;
  /** Par identifiant demandé (en valeurs uniques) : l'ensemble des valeurs vues. */
  uniques: Map<string, Set<string>>;
}

/** Identifiants à suivre pour les mesures demandées. */
function suivis(mesures: Mesure[]) {
  const nb = IDENTIFIANTS.filter((i) => mesures.includes(`nb:${i.cle}`));
  const uniques = IDENTIFIANTS.filter((i) => mesures.includes(`uniques:${i.cle}`));
  return { nb, uniques };
}

/** Une case : la valeur de chaque mesure (null : masquée par l'AIPD, ou sans base). */
export interface Case {
  dossiers: number;
  valeurs: Partial<Record<Mesure, number | null>>;
  masquee: boolean;
}

/** Une ligne affichée : une feuille (tous les niveaux) ou un sous-total (préfixe). */
export interface LigneTcd {
  cle: string;
  /** Valeurs des niveaux, de la racine à cette ligne. */
  chemin: string[];
  niveau: number;
  sousTotal: boolean;
}

export interface Croisement {
  lignes: LigneTcd[];
  /** Combinaisons de colonnes (tuples), dans l'ordre d'affichage ; [[]] sans dimension en colonne. */
  colonnes: string[][];
  /** Case de la ligne `cle` (préfixe ou feuille) et de la colonne `cleColonne(c)` ; « * » : total. */
  cases: Map<string, Case>;
  /** Le masquage AIPD s'applique (un résultat dermatologique est croisé ou filtré). */
  masquage: boolean;
  dossiers: number;
}

export interface Config {
  lignes: string[];
  colonnes: string[];
  mesures: Mesure[];
  /** Valeurs retenues par dimension (absente ou vide : toutes). */
  filtres: Record<string, string[]>;
  /** Ordre des lignes : naturel (dates, tranches…) ou par la première mesure, décroissante. */
  tri: "naturel" | "valeur";
  sousTotaux: boolean;
}

const SEP = "\u0001";
export const cleChemin = (chemin: string[]) => chemin.join(SEP);
export const cleCase = (ligne: string, colonne: string) => `${ligne}\u0000${colonne}`;
export const TOTAL = "*";

const vide = (): Accu => ({ dossiers: 0, patients: new Set(), photos: 0, avecPhotos: 0, nb: new Map(), uniques: new Map() });
const ajouter = (a: Accu, e: Expertise, s: ReturnType<typeof suivis> = { nb: [], uniques: [] }) => {
  a.dossiers++;
  for (const i of s.nb) if (i.valeur(e)) a.nb.set(i.cle, (a.nb.get(i.cle) ?? 0) + 1);
  for (const i of s.uniques) {
    const v = i.valeur(e);
    if (!v) continue;
    let ens = a.uniques.get(i.cle);
    if (!ens) a.uniques.set(i.cle, (ens = new Set()));
    ens.add(v);
  }
  a.patients.add(e.patientId || `dossier:${e.id}`);
  const n = nombrePhotos(e);
  if (n !== null) {
    a.photos += n;
    a.avecPhotos++;
  }
};

function valeur(a: Accu, m: Mesure): number | null {
  if (m === "dossiers") return a.dossiers;
  if (m === "patients") return a.patients.size;
  if (m.startsWith("nb:")) return a.nb.get(m.slice(3)) ?? 0;
  if (m.startsWith("uniques:")) return a.uniques.get(m.slice(8))?.size ?? 0;
  if (!a.avecPhotos) return null;
  return m === "photos" ? a.photos : a.photos / a.avecPhotos;
}

function mesurer(a: Accu, mesures: Mesure[], masquer: boolean): Case {
  const masquee = masquer && a.dossiers > 0 && a.dossiers <= SEUIL_AIPD;
  return { dossiers: a.dossiers, masquee, valeurs: Object.fromEntries(mesures.map((m) => [m, masquee ? null : valeur(a, m)])) };
}

/** Rang des modalités d'une dimension : ordre fixe, chronologique, ou effectif décroissant. */
function rangs(d: Dimension, effectifs: Map<string, number>): Map<string, number> {
  const cles = [...effectifs.keys()];
  const dernier = (k: string) => (k === NR || k === "Hors journée" ? 1 : 0);
  if (d.ordre) {
    const o = d.ordre as readonly string[];
    const r = (k: string) => (o.includes(k) ? o.indexOf(k) : o.length);
    cles.sort((a, b) => r(a) - r(b) || a.localeCompare(b));
  } else if (d.chronologique) cles.sort((a, b) => dernier(a) - dernier(b) || a.localeCompare(b));
  else cles.sort((a, b) => dernier(a) - dernier(b) || effectifs.get(b)! - effectifs.get(a)! || a.localeCompare(b, "fr"));
  return new Map(cles.map((k, i) => [k, i]));
}

/** Les modalités d'une dimension sur la liste, dans leur ordre naturel (pour les filtres). */
export function modalites(liste: Expertise[], d: Dimension, ctx: Contexte): { valeur: string; dossiers: number }[] {
  const eff = new Map<string, number>();
  for (const e of liste) {
    const v = d.valeur(e, ctx);
    eff.set(v, (eff.get(v) ?? 0) + 1);
  }
  const r = rangs(d, eff);
  return [...eff].sort((a, b) => r.get(a[0])! - r.get(b[0])!).map(([valeur, dossiers]) => ({ valeur, dossiers }));
}

const parCle = (cles: string[]) => cles.map((k) => DIMENSIONS.find((d) => d.cle === k)).filter((d): d is Dimension => !!d);

/** Le tableau croisé : plusieurs dimensions en lignes (imbriquées) et en colonnes, plusieurs mesures, filtres. */
export function croiser(liste: Expertise[], config: Config, ctx: Contexte): Croisement {
  const dl = parCle(config.lignes);
  const dc = parCle(config.colonnes);
  const filtres = Object.entries(config.filtres)
    .filter(([, v]) => v.length)
    .map(([k, v]) => ({ d: DIMENSIONS.find((x) => x.cle === k), garder: new Set(v) }))
    .filter((f): f is { d: Dimension; garder: Set<string> } => !!f.d);
  const masquer = [...dl, ...dc, ...filtres.map((f) => f.d)].some((d) => d.resultat);
  const retenus = liste.filter((e) => filtres.every((f) => f.garder.has(f.d.valeur(e, ctx))));

  const mesures = config.mesures.length ? config.mesures : (["dossiers"] as Mesure[]);
  const s = suivis(mesures);
  const accus = new Map<string, Accu>();
  const acc = (k: string) => {
    let a = accus.get(k);
    if (!a) accus.set(k, (a = vide()));
    return a;
  };
  const effL = dl.map(() => new Map<string, number>());
  const effC = dc.map(() => new Map<string, number>());
  const feuilles = new Map<string, string[]>();
  const cols = new Map<string, string[]>();
  for (const e of retenus) {
    const r = dl.map((d, i) => {
      const v = d.valeur(e, ctx);
      effL[i].set(v, (effL[i].get(v) ?? 0) + 1);
      return v;
    });
    const c = dc.map((d, i) => {
      const v = d.valeur(e, ctx);
      effC[i].set(v, (effC[i].get(v) ?? 0) + 1);
      return v;
    });
    const kc = cleChemin(c);
    cols.set(kc, c);
    feuilles.set(cleChemin(r), r);
    for (let p = 0; p <= r.length; p++) {
      const kl = p === 0 ? TOTAL : cleChemin(r.slice(0, p));
      ajouter(acc(cleCase(kl, TOTAL)), e, s);
      if (dc.length) ajouter(acc(cleCase(kl, kc)), e, s);
    }
  }
  const rl = dl.map((d, i) => rangs(d, effL[i]));
  const rc = dc.map((d, i) => rangs(d, effC[i]));
  const premiere = config.mesures[0] ?? "dossiers";
  const val = (kl: string) => {
    const a = accus.get(cleCase(kl, TOTAL));
    return a ? (valeur(a, premiere) ?? -1) : -1;
  };
  const comparer = (a: string[], b: string[]) => {
    for (let i = 0; i < Math.min(a.length, b.length); i++) {
      if (a[i] === b[i]) continue;
      if (config.tri === "valeur") {
        const d = val(cleChemin(a.slice(0, i + 1))) - val(cleChemin(b.slice(0, i + 1)));
        if (d) return -d;
      }
      return rl[i].get(a[i])! - rl[i].get(b[i])!;
    }
    return a.length - b.length;
  };
  // Lignes : chaque préfixe (sous-total, avant ses enfants) puis les feuilles.
  const chemins = new Map<string, string[]>();
  for (const r of feuilles.values()) {
    for (let p = 1; p <= r.length; p++) {
      if (p < r.length && !config.sousTotaux) continue;
      chemins.set(cleChemin(r.slice(0, p)), r.slice(0, p));
    }
  }
  const lignes: LigneTcd[] = [...chemins.values()]
    .sort(comparer)
    .map((chemin) => ({ cle: cleChemin(chemin), chemin, niveau: chemin.length - 1, sousTotal: chemin.length < dl.length }));
  const colonnes = dc.length
    ? [...cols.values()].sort((a, b) => {
        for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return rc[i].get(a[i])! - rc[i].get(b[i])!;
        return 0;
      })
    : [[]];
  return {
    lignes,
    colonnes,
    cases: new Map([...accus].map(([k, a]) => [k, mesurer(a, mesures, masquer)])),
    masquage: masquer,
    dossiers: retenus.length,
  };
}

/** Une valeur affichée : « — » si masquée, « n.d. » sans base, rien si la case est vide. */
export function texteCase(c: Case | undefined, mesure: Mesure): string {
  if (!c || !c.dossiers) return "";
  if (c.masquee) return "—";
  const v = c.valeurs[mesure];
  if (v === null || v === undefined) return "n.d.";
  return mesure === "photosParDossier" ? v.toLocaleString("fr-FR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : v.toLocaleString("fr-FR");
}

/** Le tableau à plat en CSV (séparateur « ; », pour Excel en français). */
export function versCsv(x: Croisement, config: Config, libelle: (cle: string, v: string) => string = (_, v) => v): string {
  const q = (s: string) => `"${s.replace(/"/g, '""')}"`;
  const dl = parCle(config.lignes);
  const mesures = config.mesures.length ? config.mesures : (["dossiers"] as Mesure[]);
  const lbl = (m: Mesure) => MESURES.find((x) => x.cle === m)!.label;
  const avecColonnes = config.colonnes.length > 0;
  const colonnes = [...(avecColonnes ? x.colonnes : []), null];
  const entete = [
    ...dl.map((d) => d.label),
    ...colonnes.flatMap((c) =>
      mesures.map((m) => {
        const nom = c === null ? "Total" : c.map((v, i) => libelle(config.colonnes[i], v)).join(" · ");
        return mesures.length > 1 || avecColonnes ? `${nom} — ${lbl(m)}` : lbl(m);
      }),
    ),
  ];
  const ligne = (kl: string, tete: string[]) => [
    ...tete,
    ...colonnes.flatMap((c) => mesures.map((m) => texteCase(x.cases.get(cleCase(kl, c === null ? TOTAL : cleChemin(c))), m))),
  ];
  const corps = x.lignes.map((l) => ligne(l.cle, dl.map((_, i) => (i < l.chemin.length ? libelle(config.lignes[i], l.chemin[i]) : i === l.chemin.length ? "Sous-total" : ""))));
  const total = ligne(TOTAL, dl.map((_, i) => (i === 0 ? "Total" : "")));
  return [entete, ...corps, total].map((r) => r.map(q).join(";")).join("\r\n");
}

export const NON_RENSEIGNE = NR;
