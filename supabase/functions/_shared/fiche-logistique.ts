// Fiche logistique établissement (modèle AvisDoc v1.0, avril 2026) — une par journée de dépistage.
// Partagé : fonction client-journees (validation), espace client (formulaire), Hub (affichage).
// Pur, sans import : lisible par Deno et par Vite.

/** Normalisation des clés de journée : minuscules, sans accents, ponctuation → espace. */
export const normaliserCle = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9@._-]+/g, " ").trim();

/** Clé d'une journée (une journée = un jour, un client, un lieu) — commune S3, Hub et espaces. */
export const cleJournee = (date: string, client: string, lieu: string) =>
  `${date}|${normaliserCle(client)}|${normaliserCle(lieu)}`;

/** Seuil de l'AIPD : en dessous (≤ 10 dossiers), les résultats d'une journée ne sont pas montrés. */
export const SEUIL_AIPD = 10;

export type TypeChamp = "texte" | "adresse" | "long" | "nombre" | "tel" | "email" | "case" | "ouiNon";

export interface ChampFiche {
  cle: string;
  label: string;
  type: TypeChamp;
  /** Rempli par AvisDoc (Hub) ; en lecture seule pour le client. */
  avisdoc?: boolean;
  /** Repris de la journée (entreprise, date) : jamais modifiable. */
  fige?: boolean;
  /** N'apparaît que si la condition (autre champ) est remplie. */
  si?: { cle: string; valeur: boolean };
}

export interface SectionFiche {
  titre: string;
  champs: ChampFiche[];
}

export const FICHE_LOGISTIQUE: SectionFiche[] = [
  {
    titre: "Identification de l'établissement",
    champs: [
      { cle: "entreprise", label: "Entreprise", type: "texte", fige: true },
      { cle: "societeVisitee", label: "Société visitée (si la journée a lieu chez votre client)", type: "texte" },
      { cle: "adresse", label: "Adresse", type: "adresse" },
      { cle: "acces", label: "Code d'accès / étage / bâtiment", type: "texte" },
      { cle: "dates", label: "Date(s) de la journée", type: "texte", fige: true },
      { cle: "salaries", label: "Nombre de salariés attendus", type: "nombre" },
    ],
  },
  {
    titre: "Contact sur place le jour J",
    champs: [
      { cle: "contactNom", label: "Nom / prénom", type: "texte" },
      { cle: "contactFonction", label: "Fonction", type: "texte" },
      { cle: "contactTel", label: "Téléphone", type: "tel" },
      { cle: "contactEmail", label: "E-mail", type: "email" },
    ],
  },
  {
    titre: "Infirmier(e) prestataire",
    champs: [
      { cle: "idelNom", label: "Nom / prénom de l'IDEL", type: "texte", avisdoc: true },
      { cle: "idelTel", label: "Téléphone", type: "tel", avisdoc: true },
    ],
  },
  {
    titre: "Salle et conditions d'accueil",
    champs: [
      { cle: "salle", label: "Nom / localisation de la salle", type: "texte" },
      { cle: "salariesInformes", label: "Salariés informés en amont de la journée (documents ou session de sensibilisation Dr Pawin)", type: "case" },
      { cle: "consentementRemis", label: "Formulaire de consentement remis aux salariés", type: "case" },
    ],
  },
  {
    titre: "Informations pratiques pour l'infirmier(e)",
    champs: [
      { cle: "repas", label: "Un ticket repas / accès à la restauration est-il prévu pour l'infirmier(e) ?", type: "ouiNon" },
      { cle: "repasModalites", label: "Modalités (tarif, lieu, bon repas…)", type: "texte", si: { cle: "repas", valeur: true } },
      { cle: "restaurationProximite", label: "Y a-t-il des lieux de restauration à proximité ?", type: "ouiNon", si: { cle: "repas", valeur: false } },
      { cle: "repasPrecisions", label: "Précisions (restauration)", type: "texte" },
      { cle: "parking", label: "Y a-t-il un parking disponible pour l'infirmier(e) ?", type: "ouiNon" },
      { cle: "parkingPayant", label: "Si payant : tarif ou badge temporaire disponible", type: "texte", si: { cle: "parking", valeur: true } },
      { cle: "parkingPrecisions", label: "Précisions (parking)", type: "texte" },
    ],
  },
];

/** Contact AvisDoc le jour J (fixe sur le modèle). */
export const CONTACT_AVISDOC = {
  nom: "Emmanuelle Gomez",
  fonction: "Cellule de coordination",
  telephone: "06 18 49 09 98",
};

export type ValeurFiche = string | number | boolean | null;
export type Fiche = Record<string, ValeurFiche>;

/** Date de la fiche, en toutes lettres : « jeudi 3 décembre 2026 ». */
export const dateFiche = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** Champs figés : toujours ceux de la journée, quoi qu'envoie le formulaire. */
export const champsFiges = (entreprise: string, dateIso: string): Fiche => ({ entreprise, dates: dateFiche(dateIso) });

const CHAMPS = FICHE_LOGISTIQUE.flatMap((s) => s.champs);

/**
 * Garde les seuls champs connus, au bon type. `parAvisdoc` : sinon les champs réservés à
 * AvisDoc sont repris de la fiche existante (le client ne peut pas les modifier).
 */
export function nettoyerFiche(entree: unknown, existante: Fiche = {}, parAvisdoc = false): Fiche {
  const src = (entree && typeof entree === "object" ? entree : {}) as Record<string, unknown>;
  const out: Fiche = {};
  for (const c of CHAMPS) {
    if (c.avisdoc && !parAvisdoc) {
      if (existante[c.cle] !== undefined) out[c.cle] = existante[c.cle];
      continue;
    }
    const v = src[c.cle];
    if (c.type === "case") out[c.cle] = v === true;
    else if (c.type === "ouiNon") out[c.cle] = v === true ? true : v === false ? false : null;
    else if (c.type === "nombre") {
      const n = typeof v === "number" ? v : Number(String(v ?? "").trim());
      out[c.cle] = String(v ?? "").trim() !== "" && Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
    } else out[c.cle] = typeof v === "string" ? v.trim().slice(0, c.type === "long" ? 1000 : 300) : "";
  }
  return out;
}

/** Champs que le client doit remplir pour que la fiche soit « complète ». */
const ESSENTIELS = ["adresse", "salaries", "contactNom", "contactTel", "salle", "repas", "parking"];

export function ficheComplete(f: Fiche | null | undefined): boolean {
  if (!f) return false;
  return ESSENTIELS.every((k) => f[k] !== undefined && f[k] !== null && f[k] !== "");
}

/** Une valeur lisible (Hub, espace client). */
export function valeurLisible(c: ChampFiche, v: ValeurFiche | undefined): string {
  if (v === undefined || v === null || v === "") return "";
  if (c.type === "case" || c.type === "ouiNon") return v === true ? "Oui" : v === false ? "Non" : "";
  return String(v);
}
