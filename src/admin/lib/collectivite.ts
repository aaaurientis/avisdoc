// Contexte d'un post de la veille « Collectivités » : la collectivité citée (commune,
// intercommunalité, département, région), et sa taille (population légale, INSEE).
//
// Le nom vient des champs que Scope remplit pour chaque post (`entreprise` : « Mairie de
// Lamballe », « Conseil départemental des Côtes-d'Armor »… ; `ville` : la ville ou le
// département). La population vient de l'API Découpage administratif (geo.api.gouv.fr, sans clé,
// CORS ouvert), gardée en mémoire pour la session.

import { DEPARTEMENTS } from "../../../supabase/functions/_shared/reseau-rpps";

export type TypeCollectivite = "commune" | "intercommunalite" | "departement" | "region";

export interface Citation {
  type: TypeCollectivite;
  /** Le nom à chercher, sans « Mairie de », « Ville de »… */
  nom: string;
  /** Département connu par le texte (code), pour départager les homonymes. */
  departement: string | null;
}

export interface Contexte {
  type: TypeCollectivite;
  nom: string;
  /** Code du département (commune), ou des départements (intercommunalité). */
  departements: string[];
  population: number | null;
  /** Communes du même nom ailleurs : la plus peuplée (ou celle du département cité) est retenue. */
  homonymes: number;
}

export const LIBELLES_TYPE: Record<TypeCollectivite, string> = {
  commune: "Commune",
  intercommunalite: "Intercommunalité",
  departement: "Département",
  region: "Région",
};

const normaliser = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[’']/g, " ").replace(/[^a-z0-9]+/g, " ").trim();

const NOMS_DEP = new Map(Object.entries(DEPARTEMENTS).map(([code, nom]) => [normaliser(nom), code]));

/**
 * Le code d'un département écrit dans un texte : « Côtes-d'Armor », « 22 », « Lamballe (22) ».
 * `inclus` : aussi un nom de département dans une phrase (« Conseil départemental du Finistère ») ;
 * jamais pour un nom de commune (« Villeneuve-sur-Lot » n'est pas le Lot).
 */
export function departementDans(texte: string, inclus = false): string | null {
  const t = normaliser(texte);
  if (!t) return null;
  if (NOMS_DEP.has(t)) return NOMS_DEP.get(t)!;
  const seul = texte.trim().match(/^\(?\s*(2[AB]|\d{2,3})\s*\)?$/i)?.[1]?.toUpperCase();
  if (seul && DEPARTEMENTS[seul]) return seul;
  // Le nom de département le plus long écrit dans le texte (« Haute-Garonne » avant « Garonne »).
  let trouve: string | null = null;
  if (inclus) for (const [nom, code] of NOMS_DEP) {
    if (` ${t} `.includes(` ${nom} `) && (!trouve || nom.length > normaliser(DEPARTEMENTS[trouve]).length)) trouve = code;
  }
  if (trouve) return trouve;
  const entre = texte.match(/\(\s*(2[AB]|\d{2,3})\s*\)/i)?.[1]?.toUpperCase();
  return entre && DEPARTEMENTS[entre] ? entre : null;
}

const PREFIXES =
  /^(la |le |les )?(mairie|ville|commune|municipalit[ée]|conseil municipal|cit[ée]|village|h[ôo]tel de ville|ccas)(\s+de la\s+|\s+de l['’]|\s+des\s+|\s+du\s+|\s+de\s+|\s+d['’]|\s+)/i;
const RE_EPCI = /\b(communaute|communautes|agglomeration|agglo|metropole|intercommunal\w*|epci|syndicat|pole metropolitain|eurometropole|cc|ca|cu)\b/;
const RE_DEP = /\b(departement|departemental\w*|conseil general|collectivite europeenne)\b/;
const RE_REGION = /\b(region|regional\w*|conseil regional)\b/;

/** Ce que cite un post : le type de collectivité et le nom à chercher. null : rien d'exploitable. */
export function citation(entreprise: string | null, ville: string | null): Citation | null {
  const e = (entreprise ?? "").trim();
  const v = (ville ?? "").trim();
  const ne = normaliser(e);
  // « Lamballe-Armor (22) » : la commune, et son département entre parenthèses.
  const villeNom = v.replace(/\s*\(.*\)\s*$/, "").trim();
  const villeEstDep = villeNom ? departementDans(villeNom) : null;
  const depVille = villeEstDep ?? (v ? departementDans(v) : null);
  if (!e && !v) return null;
  if (ne && RE_REGION.test(ne) && !RE_DEP.test(ne)) {
    const nom = e.replace(/^(la |le )?(conseil r[ée]gional|r[ée]gion)(\s+de la\s+|\s+de l['’]|\s+des\s+|\s+du\s+|\s+de\s+|\s+d['’]|\s+)?/i, "").trim() || v;
    return nom ? { type: "region", nom, departement: null } : null;
  }
  if (ne && RE_DEP.test(ne)) {
    const code = departementDans(e, true) ?? depVille;
    return code ? { type: "departement", nom: DEPARTEMENTS[code], departement: code } : null;
  }
  if (ne && RE_EPCI.test(ne)) return { type: "intercommunalite", nom: e, departement: depVille };
  // Une commune : le nom sans « Mairie de… », sinon la ville quand elle n'est pas un département.
  const nom = ne ? e.replace(PREFIXES, "").replace(/\s*\(.*\)\s*$/, "").trim() : "";
  if (nom && !departementDans(nom)) return { type: "commune", nom, departement: depVille ?? departementDans(e) };
  if (villeNom && !villeEstDep) return { type: "commune", nom: villeNom, departement: depVille };
  if (depVille) return { type: "departement", nom: DEPARTEMENTS[depVille], departement: depVille };
  return null;
}

/** La taille, en mots (tranches usuelles de l'INSEE pour les communes). */
export function taille(type: TypeCollectivite, population: number | null): string | null {
  if (population === null) return null;
  if (type !== "commune") return null;
  if (population < 2_000) return "village";
  if (population < 10_000) return "petite ville";
  if (population < 50_000) return "ville moyenne";
  if (population < 200_000) return "grande ville";
  return "très grande ville";
}

export const habitants = (n: number) => `${n.toLocaleString("fr-FR")} hab.`;

// ── Recherche (geo.api.gouv.fr) ──────────────────────────────────────────────

const API = "https://geo.api.gouv.fr";
const cache = new Map<string, Promise<Contexte | null>>();

async function lire<T>(chemin: string): Promise<T | null> {
  try {
    const r = await fetch(`${API}${chemin}`, { signal: AbortSignal.timeout(15_000) });
    return r.ok ? ((await r.json()) as T) : null;
  } catch {
    return null;
  }
}

interface CommuneApi { nom: string; code: string; codeDepartement?: string; population?: number }

/** Parmi les communes de l'API, celles du nom exact ; celle du département cité, sinon la plus peuplée. */
export function choisirCommune(nom: string, liste: CommuneApi[], departement: string | null): { c: CommuneApi; homonymes: number } | null {
  const exactes = liste.filter((c) => normaliser(c.nom) === normaliser(nom));
  if (!exactes.length) return null;
  const dansDep = departement ? exactes.find((c) => c.codeDepartement === departement) : undefined;
  const c = dansDep ?? [...exactes].sort((a, b) => (b.population ?? 0) - (a.population ?? 0))[0];
  return { c, homonymes: exactes.length - 1 };
}

async function chercher(ci: Citation): Promise<Contexte | null> {
  if (ci.type === "commune") {
    const p = new URLSearchParams({ nom: ci.nom, fields: "nom,code,codeDepartement,population", boost: "population", limit: "20" });
    const liste = (await lire<CommuneApi[]>(`/communes?${p}`)) ?? [];
    const r = choisirCommune(ci.nom, liste, ci.departement);
    if (!r) return null;
    return { type: "commune", nom: r.c.nom, departements: r.c.codeDepartement ? [r.c.codeDepartement] : [], population: r.c.population ?? null, homonymes: r.homonymes };
  }
  if (ci.type === "intercommunalite") {
    const liste = (await lire<{ nom: string; codesDepartements?: string[]; population?: number }[]>(`/epcis?${new URLSearchParams({ nom: ci.nom, limit: "5" })}`)) ?? [];
    const e = (ci.departement ? liste.find((x) => x.codesDepartements?.includes(ci.departement!)) : undefined) ?? liste[0];
    if (!e) return { type: "intercommunalite", nom: ci.nom, departements: ci.departement ? [ci.departement] : [], population: null, homonymes: 0 };
    return { type: "intercommunalite", nom: e.nom, departements: e.codesDepartements ?? [], population: e.population ?? null, homonymes: 0 };
  }
  if (ci.type === "departement" && ci.departement) {
    const communes = await lire<{ population?: number }[]>(`/departements/${encodeURIComponent(ci.departement)}/communes?fields=population`);
    const population = communes?.length ? communes.reduce((s, c) => s + (c.population ?? 0), 0) : null;
    return { type: "departement", nom: ci.nom, departements: [ci.departement], population, homonymes: 0 };
  }
  return { type: ci.type, nom: ci.nom, departements: [], population: null, homonymes: 0 };
}

/** Le contexte d'un post (en mémoire pour la session) ; null si rien n'est cité ou trouvé. */
export function contexteCollectivite(entreprise: string | null, ville: string | null): Promise<Contexte | null> {
  const ci = citation(entreprise, ville);
  if (!ci) return Promise.resolve(null);
  const cle = `${ci.type}|${normaliser(ci.nom)}|${ci.departement ?? ""}`;
  if (!cache.has(cle)) cache.set(cle, chercher(ci));
  return cache.get(cle)!;
}
