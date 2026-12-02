// Typologies de clients — ce qu'elles exigent pour qu'une journée soit confirmée,
// et le rapprochement entre le nom d'un client dans l'extraction et son client Qonto.
// Fonctions pures : testées dans typologies.test.ts.

/**
 * Ce qui doit être acquis pour qu'une journée soit confirmée : requérant confirmé et/ou requis désigné.
 * (La clé « expert » garde le nom de la colonne en base, exige_expert ; à l'écran : « Requis ».)
 * (Client, consentements et dermatoscope restent visibles dans le détail d'une journée,
 * mais ne comptent pas pour la confirmation.)
 */
export interface Regles {
  requerant: boolean;
  expert: boolean;
}

/** Client non affecté et pas de typologie par défaut en base : requérant + requis. */
export const REGLES_DEFAUT: Regles = { requerant: true, expert: true };

export const CRITERES: { cle: keyof Regles; label: string; court: string }[] = [
  { cle: "requerant", label: "Requérant confirmé", court: "requérant" },
  { cle: "expert", label: "Requis désigné", court: "requis" },
];

export interface Typologie {
  id: string;
  nom: string;
  description: string;
  exige_requerant: boolean;
  exige_expert: boolean;
  /** Colonnes conservées en base (migration 0081) mais plus utilisées. */
  exige_client?: boolean;
  exige_consentements?: boolean;
  exige_dermatoscope?: boolean;
  par_defaut: boolean;
  position: number;
}

export interface Affectation {
  qonto_client_id: string;
  nom_qonto: string;
  typologie_id: string;
  alias: string[];
}

export const reglesDe = (t: Typologie | null | undefined): Regles =>
  t
    ? { requerant: t.exige_requerant, expert: t.exige_expert }
    : REGLES_DEFAUT;

/** Ce qu'exige une typologie, en clair : « requérant, requis ». */
export const exigences = (r: Regles) => CRITERES.filter((c) => r[c.cle]).map((c) => c.court);

const FORMES = new Set(["sas", "sa", "sarl", "sasu", "eurl", "sci", "scop"]);

/** Un nom comparable : sans accents, casse, ponctuation ni forme juridique (« Viabeez SAS » = « VIABEEZ »). */
export function normaliserNom(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter((m) => m && !FORMES.has(m))
    .join(" ");
}

export type Rapprochement = { affectation: Affectation; par: "nom" | "alias" | "approche" } | null;

/**
 * Le client Qonto affecté qui correspond à un nom de l'extraction.
 * D'abord un nom ou un alias identique (après normalisation) ; sinon un nom qui contient
 * l'autre (5 lettres au moins), à condition qu'un seul client corresponde — dans le doute,
 * on ne devine pas : le client reste « non affecté » et se règle à la main par un alias.
 */
export function rapprocher(nomExtraction: string, affectations: Affectation[]): Rapprochement {
  const n = normaliserNom(nomExtraction);
  if (!n) return null;
  for (const a of affectations) if (normaliserNom(a.nom_qonto) === n) return { affectation: a, par: "nom" };
  for (const a of affectations) if (a.alias.some((x) => normaliserNom(x) === n)) return { affectation: a, par: "alias" };
  if (n.length < 5) return null;
  const proches = affectations.filter((a) => {
    const q = normaliserNom(a.nom_qonto);
    return q.length >= 5 && (q.includes(n) || n.includes(q));
  });
  return proches.length === 1 ? { affectation: proches[0], par: "approche" } : null;
}

/** La typologie d'un nom de l'extraction : celle de son client Qonto, sinon la typologie par défaut. */
export function typologieDuClient(nomExtraction: string, affectations: Affectation[], typologies: Typologie[]): Typologie | null {
  const r = rapprocher(nomExtraction, affectations);
  const t = r && typologies.find((x) => x.id === r.affectation.typologie_id);
  return t ?? typologies.find((x) => x.par_defaut) ?? null;
}

/**
 * Journées historiques : le suivi tenu à la main note « Groupama » comme client et le payeur dans
 * une colonne à part (client_precision : Nièvre, Cher, Nexson…). La précision donne le nom du
 * client Qonto ; sans précision reconnue, le client par défaut du nom (Groupama → Cher).
 */
const PRECISIONS: { client: string; mots: string[]; qonto: string }[] = [
  { client: "groupama", mots: ["nievre", "58", "nevers"], qonto: "Groupama Rhône-Alpes-Auvergne" },
  { client: "groupama", mots: ["cher", "18", "bourges"], qonto: "FED DEPART CAISSES LOCALES ASSUR DU CHER" },
  { client: "groupama", mots: ["nexson"], qonto: "NEXSON GROUP - INDUSTRY" },
  { client: "groupama", mots: ["loire", "42"], qonto: "FEDERATION GROUPAMA RHONE ALPES AUVERGNE DE LA LOIRE" },
  { client: "groupama", mots: ["savoie", "73"], qonto: "FEDERATION GROUPAMA RHONE ALPES AUVERGNE DE SAVOIE" },
];

/** Noms courts du suivi → client Qonto, quelle que soit la précision (validé le 2026-12-02). */
const RENOMMAGES: Record<string, string> = {
  ipsen: "IPSEN Paris",
  extreme: "EXTREME AGENCY",
  vinci: "EUROVIA BRETAGNE",
};

/**
 * « Groupama » sans précision reconnue : la fédération du Cher, mais seulement dans un département
 * où cette caisse a déjà des journées réellement saisies dans la plateforme (validé le 2026-12-02).
 * Ailleurs : non rapproché.
 */
const PAR_DEFAUT: Record<string, string> = {
  groupama: "FED DEPART CAISSES LOCALES ASSUR DU CHER",
};

/** Le département d'un lieu, lu dans son code postal (« 18000 Bourges » → « 18 », « 97411 » → « 974 »). */
export function departementDe(lieu: string | null | undefined): string | null {
  const cp = (lieu ?? "").match(/\b(\d{5})\b/)?.[1];
  if (!cp) return null;
  if (cp.startsWith("97") || cp.startsWith("98")) return cp.slice(0, 3);
  if (cp.startsWith("20")) return "20"; // Corse : 2A et 2B partagent les codes 20xxx
  return cp.slice(0, 2);
}

/** Départements où chaque client (nom normalisé) a déjà tenu des journées. */
export type DepartementsActifs = Map<string, Set<string>>;

export function departementsActifs(journees: { client: string; lieu: string }[]): DepartementsActifs {
  const m: DepartementsActifs = new Map();
  for (const j of journees) {
    const d = departementDe(j.lieu);
    if (!d) continue;
    const c = normaliserNom(j.client);
    m.set(c, (m.get(c) ?? new Set()).add(d));
  }
  return m;
}

/** Le payeur lu dans la précision seulement (sans client par défaut) ; null si rien de sûr. */
export function clientDeLaPrecision(client: string, precision: string | null | undefined): string | null {
  const c = normaliserNom(client);
  if (RENOMMAGES[c]) return RENOMMAGES[c];
  const mots = new Set(normaliserNom(precision ?? "").split(" ").filter(Boolean));
  const trouves = PRECISIONS.filter((p) => p.client === c && p.mots.some((m) => mots.has(m)));
  return trouves.length === 1 ? trouves[0].qonto : null;
}

export function clientHistorique(
  client: string,
  precision: string | null | undefined,
  departement: string | null = null,
  actifs: DepartementsActifs = new Map(),
): string {
  const sur = clientDeLaPrecision(client, precision);
  if (sur) return sur;
  // Sans précision reconnue : le client par défaut, s'il a déjà tenu des journées dans ce département.
  const defaut = PAR_DEFAUT[normaliserNom(client)];
  return defaut && departement && actifs.get(normaliserNom(defaut))?.has(departement) ? defaut : client;
}
