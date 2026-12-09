// Statistiques › Tableau croisé : un tableau croisé dynamique (TCD) sur les expertises, avec le
// nombre de photos de chaque dossier (la colonne calculée du CSV téléchargé).
// Fonctions pures : testées dans tcd.test.ts.
//
// Règle de l'AIPD : dès qu'une dimension porte sur un résultat dermatologique (recommandation,
// diagnostic préliminaire), une case de 10 dossiers ou moins est masquée.

import { enJournee, issueDe, SEUIL_AIPD, type Expertise } from "./expertises";
import { DIAGNOSTICS, libelleDiagnostic, trancheAge, TRANCHES_AGE } from "./patients";

export interface Contexte {
  /** Client de la journée de chaque expertise (par identifiant), pour celles faites en journée. */
  clientDe: Map<string, string>;
  /** Lieu de la journée (journées historiques comprises, dont les expertises n'ont pas de lieu). */
  lieuDe: Map<string, string>;
}

export interface Dimension {
  cle: string;
  label: string;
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

export const DIMENSIONS: Dimension[] = [
  { cle: "mois", label: "Mois d'envoi", valeur: (e) => e.envoi.slice(0, 7) || NR, chronologique: true },
  { cle: "annee", label: "Année d'envoi", valeur: (e) => e.envoi.slice(0, 4) || NR, chronologique: true },
  { cle: "journee", label: "En journée de dépistage", valeur: (e) => (enJournee(e) ? "En journée" : "Hors journée"), ordre: ["En journée", "Hors journée"] },
  { cle: "client", label: "Client (journées)", valeur: (e, c) => c.clientDe.get(e.id) || (enJournee(e) ? NR : "Hors journée") },
  { cle: "lieu", label: "Lieu de la journée", valeur: (e, c) => c.lieuDe.get(e.id) || e.lieu || (enJournee(e) ? NR : "Hors journée") },
  { cle: "profession", label: "Profession du requérant", valeur: (e) => e.profession || NR },
  { cle: "requis", label: "Requis (dermatologue)", nom: true, valeur: (e) => e.requis || NR },
  { cle: "photos", label: "Nombre de photos", valeur: (e) => tranchePhotos(nombrePhotos(e)), ordre: TRANCHES_PHOTOS_TCD },
  { cle: "sexe", label: "Sexe du patient", valeur: (e) => (e.sexe === "F" ? "Femme" : e.sexe === "H" ? "Homme" : NR), ordre: ["Femme", "Homme", NR] },
  { cle: "age", label: "Tranche d'âge", valeur: (e) => trancheAge(e.anneeNaissance, Number(e.envoi.slice(0, 4))), ordre: TRANCHES_AGE },
  { cle: "departement", label: "Département du patient", valeur: (e) => e.departementPatient || NR },
  { cle: "delai", label: "Délai de réponse", valeur: (e) => trancheDelai(e.delaiH), ordre: TRANCHES_DELAI },
  { cle: "urgent", label: "Urgent", valeur: (e) => (e.urgent ? "Urgent" : "Non urgent"), ordre: ["Urgent", "Non urgent"] },
  {
    cle: "recommandation",
    label: "Recommandation",
    resultat: true,
    valeur: (e) => {
      const i = issueDe(e);
      return i === "non-indispensable" ? RECOS[0] : i === "consultation" ? RECOS[1] : i === "exerese" ? RECOS[2] : NR;
    },
    ordre: RECOS,
  },
  { cle: "diagnostic", label: "Diagnostic préliminaire", resultat: true, valeur: (e) => libelleDiagnostic(e.diagnostic), ordre: DIAGNOSTICS },
];

export type Mesure = "dossiers" | "patients" | "photos" | "photosParDossier";
export const MESURES: { cle: Mesure; label: string }[] = [
  { cle: "dossiers", label: "Nombre de dossiers" },
  { cle: "patients", label: "Nombre de patients" },
  { cle: "photos", label: "Nombre de photos" },
  { cle: "photosParDossier", label: "Photos par dossier (moyenne)" },
];

interface Accu {
  dossiers: number;
  patients: Set<string>;
  photos: number;
  /** Dossiers dont le nombre de photos est connu (nouveau format) : base de la moyenne. */
  avecPhotos: number;
}

export interface Case {
  dossiers: number;
  /** Valeur de la mesure ; null si la case est masquée (AIPD) ou sans base (moyenne sans photo connue). */
  valeur: number | null;
  masquee: boolean;
}

export interface Croisement {
  lignes: string[];
  colonnes: string[];
  /** Clé `ligne\u0000colonne`. */
  cases: Map<string, Case>;
  totalLigne: Map<string, Case>;
  totalColonne: Map<string, Case>;
  total: Case;
}

const vide = (): Accu => ({ dossiers: 0, patients: new Set(), photos: 0, avecPhotos: 0 });
const ajouter = (a: Accu, e: Expertise) => {
  a.dossiers++;
  a.patients.add(e.patientId || `dossier:${e.id}`);
  const n = nombrePhotos(e);
  if (n !== null) {
    a.photos += n;
    a.avecPhotos++;
  }
};

function mesurer(a: Accu, mesure: Mesure, masquer: boolean): Case {
  const masquee = masquer && a.dossiers > 0 && a.dossiers <= SEUIL_AIPD;
  const brut =
    mesure === "dossiers" ? a.dossiers
    : mesure === "patients" ? a.patients.size
    : mesure === "photos" ? (a.avecPhotos ? a.photos : null)
    : a.avecPhotos ? a.photos / a.avecPhotos : null;
  return { dossiers: a.dossiers, valeur: masquee ? null : brut, masquee };
}

function ordonner(d: Dimension, effectifs: Map<string, number>): string[] {
  const cles = [...effectifs.keys()];
  if (d.ordre) {
    const o = d.ordre as readonly string[];
    const rang = (k: string) => (o.includes(k) ? o.indexOf(k) : o.length);
    return cles.sort((a, b) => rang(a) - rang(b) || a.localeCompare(b));
  }
  const dernier = (k: string) => (k === NR || k === "Hors journée" ? 1 : 0);
  if (d.chronologique) return cles.sort((a, b) => dernier(a) - dernier(b) || a.localeCompare(b));
  return cles.sort((a, b) => dernier(a) - dernier(b) || effectifs.get(b)! - effectifs.get(a)! || a.localeCompare(b, "fr"));
}

/** Le tableau croisé : `lignes` × `colonnes` (null : une seule colonne, le total). */
export function croiser(liste: Expertise[], lignes: Dimension, colonnes: Dimension | null, mesure: Mesure, ctx: Contexte): Croisement {
  const masquer = !!(lignes.resultat || colonnes?.resultat);
  const cases = new Map<string, Accu>();
  const parLigne = new Map<string, Accu>();
  const parColonne = new Map<string, Accu>();
  const total = vide();
  const effL = new Map<string, number>();
  const effC = new Map<string, number>();
  for (const e of liste) {
    const l = lignes.valeur(e, ctx);
    const c = colonnes ? colonnes.valeur(e, ctx) : "Total";
    const k = `${l}\u0000${c}`;
    if (!cases.has(k)) cases.set(k, vide());
    if (!parLigne.has(l)) parLigne.set(l, vide());
    if (!parColonne.has(c)) parColonne.set(c, vide());
    ajouter(cases.get(k)!, e);
    ajouter(parLigne.get(l)!, e);
    ajouter(parColonne.get(c)!, e);
    ajouter(total, e);
    effL.set(l, (effL.get(l) ?? 0) + 1);
    effC.set(c, (effC.get(c) ?? 0) + 1);
  }
  const m = (a: Accu) => mesurer(a, mesure, masquer);
  return {
    lignes: ordonner(lignes, effL),
    colonnes: colonnes ? ordonner(colonnes, effC) : ["Total"],
    cases: new Map([...cases].map(([k, a]) => [k, m(a)])),
    totalLigne: new Map([...parLigne].map(([k, a]) => [k, m(a)])),
    totalColonne: new Map([...parColonne].map(([k, a]) => [k, m(a)])),
    total: m(total),
  };
}

/** Une case affichée : « — » si masquée, rien si vide. */
export function texteCase(c: Case | undefined, mesure: Mesure): string {
  if (!c || !c.dossiers) return "";
  if (c.masquee) return "—";
  if (c.valeur === null) return "n.d.";
  return mesure === "photosParDossier" ? c.valeur.toLocaleString("fr-FR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : c.valeur.toLocaleString("fr-FR");
}

/** Le tableau en CSV (séparateur « ; », pour Excel en français). */
export function versCsv(x: Croisement, mesure: Mesure, titreLignes: string, nomLigne: (k: string) => string = (k) => k): string {
  const q = (s: string) => `"${s.replace(/"/g, '""')}"`;
  const multi = x.colonnes.length > 1 || x.colonnes[0] !== "Total";
  const entete = [titreLignes, ...x.colonnes, ...(multi ? ["Total"] : [])];
  const lignes = x.lignes.map((l) => [
    nomLigne(l),
    ...x.colonnes.map((c) => texteCase(x.cases.get(`${l}\u0000${c}`), mesure)),
    ...(multi ? [texteCase(x.totalLigne.get(l), mesure)] : []),
  ]);
  const total = ["Total", ...x.colonnes.map((c) => texteCase(x.totalColonne.get(c), mesure)), ...(multi ? [texteCase(x.total, mesure)] : [])];
  return [entete, ...lignes, total].map((r) => r.map(q).join(";")).join("\r\n");
}

export const NON_RENSEIGNE = NR;
