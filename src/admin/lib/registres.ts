// Validation externe (docs/heatmap-risque.md) : incidence du mélanome de la peau observée par les
// registres des cancers (réseau Francim), à comparer au risque estimé par AvisDoc.
//
// Source : INCa / Francim, « Incidence observée des tumeurs invasives dans les départements couverts
// par les registres Francim entre 1988-1992 et 2018-2022 » (data.gouv.fr, jeu 67471ec9ef258604e8dd3e86,
// fichier incidence-observee-registre-1988-2022.csv, mis en ligne le 10/03/2026), période 2018-2022
// (certains registres s'arrêtent en 2020 ou 2021). Métropole seulement ; Lille-Métropole (pas un
// département entier) n'est pas reprise.
// K : cas sur la période ; PA : personnes-années ; monde : taux standardisé population mondiale (/100 000).

export interface Registre {
  dep: string;
  nom: string;
  periode: string;
  hommes: { k: number; pa: number; monde: number };
  femmes: { k: number; pa: number; monde: number };
}

const r = (dep: string, nom: string, periode: string, h: [number, number, number], f: [number, number, number]): Registre => ({
  dep,
  nom,
  periode,
  hommes: { k: h[0], pa: h[1], monde: h[2] },
  femmes: { k: f[0], pa: f[1], monde: f[2] },
});

export const REGISTRES_MELANOME: Registre[] = [
  r("14", "Calvados", "2018-2021", [287, 1342982, 10.9], [376, 1449433.5, 14.2]),
  r("16", "Charente", "2018-2022", [224, 853183, 12.6], [210, 904420.5, 11.1]),
  r("17", "Charente-Maritime", "2018-2022", [491, 1579159.5, 12.8], [447, 1717159, 12.0]),
  r("25", "Doubs", "2018-2022", [335, 1336868.5, 13.0], [326, 1393530.5, 14.9]),
  r("33", "Gironde", "2018-2022", [1015, 3949774.5, 14.0], [984, 4286095, 13.5]),
  r("34", "Hérault", "2018-2022", [655, 2853761, 12.2], [555, 3124439, 10.4]),
  r("38", "Isère", "2018-2022", [910, 3141436.5, 16.7], [913, 3263895.5, 17.8]),
  r("44", "Loire-Atlantique", "2018-2022", [901, 3532029.5, 14.8], [930, 3722701, 14.4]),
  r("50", "Manche", "2018-2022", [311, 1210578, 11.8], [370, 1268095, 14.3]),
  r("67", "Bas-Rhin", "2018-2020", [392, 1669243.5, 13.6], [359, 1761993.5, 12.6]),
  r("68", "Haut-Rhin", "2018-2022", [495, 1882627, 13.6], [437, 1953254.5, 13.3]),
  r("79", "Deux-Sèvres", "2018-2022", [218, 919386.5, 10.4], [178, 954882, 9.5]),
  r("80", "Somme", "2018-2021", [175, 1103526.5, 9.4], [242, 1170133.5, 12.9]),
  r("81", "Tarn", "2018-2022", [204, 948017.5, 10.0], [228, 1015818, 12.2]),
  r("85", "Vendée", "2018-2020", [243, 1010154.5, 11.4], [250, 1057717.5, 11.6]),
  r("86", "Vienne", "2018-2022", [228, 1060126, 10.3], [203, 1133578, 9.9]),
  r("87", "Haute-Vienne", "2018-2022", [296, 888728.5, 16.3], [314, 972523.5, 17.1]),
];

/** Taux brut deux sexes (/100 000 personnes-années) : ce que voit un dépistage, âge compris. */
export const tauxBrut = (g: Registre) => ((g.hommes.k + g.femmes.k) / (g.hommes.pa + g.femmes.pa)) * 1e5;
/** Taux standardisé (population mondiale), moyenne des deux sexes : le risque à âge égal. */
export const tauxStandardise = (g: Registre) => (g.hommes.monde + g.femmes.monde) / 2;

/** Rangs (ex aequo : rang moyen). */
function rangs(v: number[]): number[] {
  const ordre = v.map((x, i) => [x, i] as const).sort((a, b) => a[0] - b[0]);
  const out = new Array<number>(v.length);
  for (let i = 0; i < ordre.length; ) {
    let j = i;
    while (j + 1 < ordre.length && ordre[j + 1][0] === ordre[i][0]) j++;
    for (let k = i; k <= j; k++) out[ordre[k][1]] = (i + j) / 2 + 1;
    i = j + 1;
  }
  return out;
}

function pearson(x: number[], y: number[]): number | null {
  const n = x.length;
  if (n < 3) return null;
  const mx = x.reduce((s, a) => s + a, 0) / n;
  const my = y.reduce((s, a) => s + a, 0) / n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (x[i] - mx) * (y[i] - my);
    sxx += (x[i] - mx) ** 2;
    syy += (y[i] - my) ** 2;
  }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : null;
}

/** Corrélation de rang de Spearman (null sous 3 paires ou sans variation). */
export const spearman = (x: number[], y: number[]): number | null => pearson(rangs(x), rangs(y));

/**
 * Seuil (bilatéral, 5 %) au-delà duquel une corrélation de rang n'est plus compatible avec le hasard,
 * approximation t de Student : r = t / √(n − 2 + t²), t ≈ 2,1 pour 15 à 20 paires.
 */
export function seuilSpearman(n: number): number {
  if (n < 4) return 1;
  const t = n <= 6 ? 2.78 : n <= 10 ? 2.36 : n <= 20 ? 2.12 : 2.03;
  return t / Math.sqrt(n - 2 + t * t);
}

export interface LigneValidation {
  registre: Registre;
  /** Rapport à la moyenne des départements à registre (1 : dans la moyenne). */
  brut: number;
  standardise: number;
  /** Risque moyen estimé par le modèle (pondéré par les 15 ans ou plus), rapporté à la moyenne des mêmes départements. */
  modele: number | null;
  /** Ratio lissé des avis du département (null sans avis). */
  avis: { lisse: number; nb: number } | null;
}

export interface Validation {
  lignes: LigneValidation[];
  /** Spearman modèle ↔ registre (standardisé, puis brut) et nombre de départements comparés. */
  modele: { standardise: number | null; brut: number | null; n: number };
  /** Spearman ratio des avis ↔ registre, sur les départements qui ont des avis. */
  avis: { standardise: number | null; brut: number | null; n: number };
}

/**
 * Met en regard registres et AvisDoc. `risqueDep` : risque moyen du modèle par département ;
 * `zones` : ratio lissé des avis par département.
 */
export function valider(risqueDep: Map<string, number>, zones: Map<string, { lisse: number; avis: number }>, registres = REGISTRES_MELANOME): Validation {
  const moy = (v: number[]) => v.reduce((s, a) => s + a, 0) / (v.length || 1);
  const mb = moy(registres.map(tauxBrut));
  const ms = moy(registres.map(tauxStandardise));
  const avecModele = registres.filter((g) => risqueDep.has(g.dep));
  const mm = moy(avecModele.map((g) => risqueDep.get(g.dep)!));
  const lignes = registres.map((g) => {
    const z = zones.get(g.dep);
    return {
      registre: g,
      brut: tauxBrut(g) / mb,
      standardise: tauxStandardise(g) / ms,
      modele: risqueDep.has(g.dep) && mm ? risqueDep.get(g.dep)! / mm : null,
      avis: z && z.avis > 0 ? { lisse: z.lisse, nb: z.avis } : null,
    };
  });
  const paires = (f: (l: LigneValidation) => number | null, cible: "brut" | "standardise") => {
    const l = lignes.filter((x) => f(x) != null);
    return spearman(
      l.map((x) => f(x)!),
      l.map((x) => x[cible]),
    );
  };
  const nModele = lignes.filter((l) => l.modele != null).length;
  const nAvis = lignes.filter((l) => l.avis != null).length;
  return {
    lignes,
    modele: { standardise: paires((l) => l.modele, "standardise"), brut: paires((l) => l.modele, "brut"), n: nModele },
    avis: { standardise: paires((l) => l.avis?.lisse ?? null, "standardise"), brut: paires((l) => l.avis?.lisse ?? null, "brut"), n: nAvis },
  };
}

/**
 * Accord simple avec les registres (incidence à âge égal) : le département est-il du même côté de la
 * moyenne ? Le hasard donne environ un accord sur deux.
 */
export function accords(lignes: LigneValidation[], valeur: (l: LigneValidation) => number | null): { accords: number; n: number; min: number; max: number } {
  let n = 0;
  let ok = 0;
  let min = Infinity;
  let max = -Infinity;
  for (const l of lignes) {
    const v = valeur(l);
    if (v == null) continue;
    n++;
    if (v >= 1 === l.standardise >= 1) ok++;
    min = Math.min(min, v);
    max = Math.max(max, v);
  }
  return { accords: ok, n, min, max };
}
