// Secteur d'activité du public dépisté (docs/heatmap-risque.md, étape 2) : sert à corriger le taux de
// détection (le travail en extérieur expose davantage aux UV).
//
// Règle validée le 2026-12-02 :
//   - client direct : le secteur vient du SIREN de son client Qonto → code NAF et nature juridique
//     (annuaire public des entreprises) ;
//   - sinon (partenaire : la société visitée n'est pas le client) : « collectivité locale » si le nom
//     l'indique, sinon « entreprise inconnue ».
// Fonctions pures : testées dans secteurs.test.ts.

export type Secteur =
  | "agriculture"
  | "btp"
  | "espaces-verts"
  | "transport"
  | "eau-dechets-extraction"
  | "industrie"
  | "services"
  | "collectivite"
  | "inconnu";

export const SECTEURS: Record<Secteur, { label: string; exterieur: boolean | null }> = {
  agriculture: { label: "Agriculture, forêt, pêche", exterieur: true },
  btp: { label: "BTP", exterieur: true },
  "espaces-verts": { label: "Espaces verts, paysage", exterieur: true },
  transport: { label: "Transport, livraison", exterieur: true },
  "eau-dechets-extraction": { label: "Eau, déchets, carrières", exterieur: true },
  industrie: { label: "Industrie", exterieur: false },
  services: { label: "Services, bureaux, commerce", exterieur: false },
  collectivite: { label: "Collectivité locale", exterieur: null },
  inconnu: { label: "Entreprise inconnue", exterieur: null },
};

/** Ce que l'annuaire des entreprises donne d'un client Qonto. */
export interface InfoRegistre {
  siren: string;
  /** Code NAF (« 42.11Z »). */
  naf: string | null;
  /** Catégorie juridique INSEE (« 7210 » = commune). */
  natureJuridique: string | null;
}

/** Le secteur d'après le code NAF et la catégorie juridique. */
export function secteurDuRegistre(r: Pick<InfoRegistre, "naf" | "natureJuridique">): Secteur {
  const nj = r.natureJuridique ?? "";
  // 72xx : collectivités territoriales (communes, départements, régions, EPCI…) ; 7xxx : personnes morales de droit public.
  if (/^7/.test(nj)) return "collectivite";
  const naf = (r.naf ?? "").toUpperCase();
  const div = Number(naf.slice(0, 2));
  if (!naf || Number.isNaN(div)) return "inconnu";
  if (div === 84) return "collectivite";
  if (div >= 1 && div <= 3) return "agriculture";
  if (div >= 41 && div <= 43) return "btp";
  if (naf.startsWith("81.30")) return "espaces-verts";
  if (naf.startsWith("49.4") || naf.startsWith("49.3") || div === 53) return "transport";
  if ((div >= 5 && div <= 9) || (div >= 36 && div <= 39)) return "eau-dechets-extraction";
  if (div >= 10 && div <= 35) return "industrie";
  return "services";
}

const COLLECTIVITE = /\b(mairie|commune|ville de|communaute|communaute de communes|metropole|agglomeration|agglo|departement|conseil departemental|conseil regional|region|ccas|syndicat intercommunal|sivom|sivu)\b/;
const sansAccents = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Un nom qui désigne une collectivité locale (« Mairie de Saint-Thibault-des-Vignes »). */
export const nomDeCollectivite = (nom: string) => COLLECTIVITE.test(sansAccents(nom));

/** Une typologie de client direct : son nom le dit (« Client direct »). */
export const estClientDirect = (typologie: { nom: string } | null | undefined) => !!typologie && /direct/i.test(sansAccents(typologie.nom));

/**
 * Le secteur du public d'une journée.
 * `registre` : l'annuaire pour le client Qonto rapproché (absent si non rapproché ou sans SIREN).
 */
export function secteurDuClient(nom: string, direct: boolean, registre: InfoRegistre | null | undefined): Secteur {
  if (direct && registre) {
    const s = secteurDuRegistre(registre);
    if (s !== "inconnu") return s;
  }
  return nomDeCollectivite(nom) ? "collectivite" : "inconnu";
}

/** Le SIREN d'un identifiant fiscal Qonto (SIREN, SIRET ou n° de TVA FRxx…). */
export function sirenDe(taxId: string | null | undefined): string | null {
  const chiffres = (taxId ?? "").replace(/\s/g, "").replace(/^FR\d{2}/i, "").replace(/\D/g, "");
  return chiffres.length >= 9 ? chiffres.slice(0, 9) : null;
}
