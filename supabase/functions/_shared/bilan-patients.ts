// Bilan des patients d'un rapport client : orientation et profil (sexe, tranche d'âge).
// Partagé entre le Hub (rapport d'un contrat ou d'une journée) et l'Edge Function client-journees
// (rapport de l'espace client) : les deux rapports comptent de la même façon.
//
// Un patient est dédupliqué sur chaque journée (patient_id ; ancien format : un patient par dossier),
// puis les journées sont additionnées, comme les « patients vus » des chiffres clés.

export type IssueAvis = "non" | "consultation" | "exerese";

/** Ce qu'il faut savoir d'un avis pour le bilan des patients. */
export interface AvisPatient {
  patient: string;
  issue: IssueAvis | null;
  sexe: "F" | "H" | "";
  /** Âge à la date de l'avis, null si inconnu. */
  age: number | null;
  /** Requérant (e-mail ou nom) : jamais affiché, sert à regrouper (« Requérant 1 », « Requérant 2 »…). */
  requerant: string;
}

export const TRANCHES_AGE_RAPPORT = ["Moins de 30 ans", "30-44 ans", "45-59 ans", "60-74 ans", "75 ans et plus", "Âge inconnu"] as const;

export function indiceTranche(age: number | null): number {
  if (age === null || age < 0 || age > 110) return 5;
  return age < 30 ? 0 : age < 45 ? 1 : age < 60 ? 2 : age < 75 ? 3 : 4;
}

export interface BilanPatients {
  patients: number;
  /** Patients dont au moins un avis porte une recommandation (base des pourcentages). */
  renseignes: number;
  /** Orientés vers un professionnel de santé : consultation conseillée ou exérèse. */
  orientes: number;
  /** Au moins une exérèse jugée indispensable. */
  exerese: number;
  sexe: { femmes: number; hommes: number; inconnu: number };
  /** Patients par tranche d'âge, dans l'ordre de TRANCHES_AGE_RAPPORT. */
  ages: number[];
}

const RANG: Record<IssueAvis, number> = { non: 1, consultation: 2, exerese: 3 };

/** `groupes` : les avis de chaque journée (un patient vu sur deux journées compte deux fois). */
export function bilanPatients(groupes: AvisPatient[][]): BilanPatients {
  const b: BilanPatients = { patients: 0, renseignes: 0, orientes: 0, exerese: 0, sexe: { femmes: 0, hommes: 0, inconnu: 0 }, ages: TRANCHES_AGE_RAPPORT.map(() => 0) };
  for (const avis of groupes) {
    const parPatient = new Map<string, { issue: IssueAvis | null; sexe: "F" | "H" | ""; age: number | null }>();
    for (const a of avis) {
      const p = parPatient.get(a.patient) ?? { issue: null, sexe: "", age: null };
      if (a.issue && (!p.issue || RANG[a.issue] > RANG[p.issue])) p.issue = a.issue;
      if (!p.sexe && a.sexe) p.sexe = a.sexe;
      if (p.age === null && a.age !== null) p.age = a.age;
      parPatient.set(a.patient, p);
    }
    for (const p of parPatient.values()) {
      b.patients++;
      if (p.issue) b.renseignes++;
      if (p.issue === "consultation" || p.issue === "exerese") b.orientes++;
      if (p.issue === "exerese") b.exerese++;
      if (p.sexe === "F") b.sexe.femmes++;
      else if (p.sexe === "H") b.sexe.hommes++;
      else b.sexe.inconnu++;
      b.ages[indiceTranche(p.age)]++;
    }
  }
  return b;
}

/** Suivi nécessaire d'une journée : patients orientés, sur les patients dont l'avis est renseigné. */
export function suiviPatients(avis: AvisPatient[]): { patients: number; orientes: number; renseignes: number } {
  const b = bilanPatients([avis]);
  return { patients: b.patients, orientes: b.orientes, renseignes: b.renseignes };
}

const cleRequerant = (r: string) => r.trim().toLowerCase();

/**
 * Les avis d'une journée regroupés par requérant, anonymisés : « Requérant 1 », « Requérant 2 »…
 * `numeros` est partagé par tout le rapport, pour qu'un requérant garde son numéro d'une journée à
 * l'autre (numéroté dans l'ordre d'apparition). Requérant vide : « Requérant non précisé », en dernier.
 */
export function parRequerant(avis: AvisPatient[], numeros: Map<string, number>): { libelle: string; avis: AvisPatient[] }[] {
  const groupes = new Map<string, AvisPatient[]>();
  for (const a of avis) {
    const k = cleRequerant(a.requerant);
    groupes.set(k, [...(groupes.get(k) ?? []), a]);
  }
  for (const k of groupes.keys()) if (k && !numeros.has(k)) numeros.set(k, numeros.size + 1);
  return [...groupes.entries()]
    .sort(([a], [b]) => (a ? numeros.get(a)! : Infinity) - (b ? numeros.get(b)! : Infinity))
    .map(([k, liste]) => ({ libelle: k ? `Requérant ${numeros.get(k)}` : "Requérant non précisé", avis: liste }));
}
