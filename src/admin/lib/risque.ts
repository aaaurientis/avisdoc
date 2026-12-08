// Zones à risque — taux de détection normalisé (docs/heatmap-risque.md, étape 1).
//
// Chaque avis renseigné est un essai : « positif » s'il recommande une exérèse (indicateur
// « exerese ») ou une exérèse ou une consultation (indicateur « orientation »).
// 1. Un modèle logistique estime la probabilité attendue d'un avis positif SANS la zone :
//    sévérité du dermatologue (requis), saison et secteur du public dépisté (étape 2). Les effets des requis sont pénalisés (ridge) :
//    un requis à peu d'avis reste proche de la moyenne, comme un effet aléatoire.
// 2. Par zone : observé / attendu (1,3 = 30 % d'avis positifs de plus qu'attendu avec les mêmes
//    dermatologues à la même saison), lissé par un a priori gamma (bayésien empirique, méthode
//    des moments de Clayton et Kaldor) pour ne pas faire ressortir les zones à quelques avis.
// Fonctions pures : testées dans risque.test.ts.

export type Indicateur = "exerese" | "orientation";

export interface AvisZone {
  /** Identifiant de la zone (ex. code de département). */
  zone: string;
  requis: string;
  /** Mois de l'avis (1–12), pour la saison ; null si inconnu. */
  mois: number | null;
  /** Secteur du public dépisté (lib/secteurs) ; absent : pas de correction par secteur. */
  secteur?: string;
  /**
   * Facteurs individuels du patient (« Âge : 60-74 ans », « Sexe : homme », « Phototype clair : oui »…),
   * niveaux de référence omis. Ils corrigent l'attendu : une zone n'est « à risque » que si elle a plus
   * d'avis positifs que ne l'expliquent l'âge, le sexe et l'interrogatoire de ses patients.
   */
  facteurs?: string[];
  positif: boolean;
}

// ── Régression logistique pénalisée (Newton) ─────────────────────────────────

/** Résout A x = b (A symétrique définie positive, petite taille) par élimination de Gauss avec pivot. */
export function resoudre(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((l, i) => [...l, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    const piv = M[c][c] || 1e-12;
    for (let r = c + 1; r < n; r++) {
      const f = M[r][c] / piv;
      if (f) for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r][n];
    for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k];
    x[r] = s / (M[r][r] || 1e-12);
  }
  return x;
}

const sigmoide = (z: number) => 1 / (1 + Math.exp(-z));
const saisonDe = (mois: number | null) => (mois === null ? null : Math.floor((mois - 1) / 3)); // 0 = hiver (janv.–mars)

export interface Modele {
  intercept: number;
  /** Effet de chaque requis sur l'échelle logit (0 = moyenne). */
  requis: Map<string, number>;
  /** Effet de chaque saison (0 : janv.–mars … 3 : oct.–déc.). */
  saisons: number[];
  /** Effet de chaque secteur sur l'échelle logit (0 = moyenne). */
  secteurs: Map<string, number>;
  /** Effet de chaque facteur individuel (logit, rapport des cotes = exp) et son écart-type. */
  facteurs: Map<string, { effet: number; ecartType: number }>;
  /** Probabilité attendue de chaque avis, dans l'ordre d'entrée. */
  attendus: number[];
}

/**
 * Ajuste logit P(positif) = intercept + effet requis + effet saison.
 * `lambdaRequis` : pénalité des effets requis (plus elle est forte, plus un requis à peu d'avis
 * est ramené vers la moyenne). Les saisons sont faiblement pénalisées.
 */
export function ajusterModele(avis: AvisZone[], lambdaRequis = 2, lambdaSaison = 0.5, lambdaSecteur = 0.5, lambdaFacteur = 0.5): Modele {
  const lesRequis = [...new Set(avis.map((a) => a.requis))].sort();
  const indexRequis = new Map(lesRequis.map((r, i) => [r, 1 + i]));
  const lesSecteurs = [...new Set(avis.map((a) => a.secteur).filter((x): x is string => !!x))].sort();
  const colSaison = (s: number) => 1 + lesRequis.length + s;
  const indexSecteur = new Map(lesSecteurs.map((x, i) => [x, colSaison(4) + i]));
  const lesFacteurs = [...new Set(avis.flatMap((a) => a.facteurs ?? []))].sort();
  const debutFacteurs = colSaison(4) + lesSecteurs.length;
  const indexFacteur = new Map(lesFacteurs.map((x, i) => [x, debutFacteurs + i]));
  const nbParam = debutFacteurs + lesFacteurs.length;
  const penalite = Array.from({ length: nbParam }, (_, j) =>
    j === 0 ? 0 : j < colSaison(0) ? lambdaRequis : j < colSaison(4) ? lambdaSaison : j < debutFacteurs ? lambdaSecteur : lambdaFacteur,
  );
  const colonnes = avis.map((a) => {
    const c = [0, indexRequis.get(a.requis)!];
    const s = saisonDe(a.mois);
    if (s !== null) c.push(colSaison(s));
    if (a.secteur) c.push(indexSecteur.get(a.secteur)!);
    for (const f of new Set(a.facteurs ?? [])) c.push(indexFacteur.get(f)!);
    return c;
  });
  const moyenne = avis.length ? avis.filter((a) => a.positif).length / avis.length : 0.5;
  const beta = new Array<number>(nbParam).fill(0);
  beta[0] = Math.log(Math.min(0.999, Math.max(0.001, moyenne)) / (1 - Math.min(0.999, Math.max(0.001, moyenne))));
  let H: number[][] = [];
  for (let iter = 0; iter < 50; iter++) {
    H = Array.from({ length: nbParam }, () => new Array<number>(nbParam).fill(0));
    const g = new Array<number>(nbParam).fill(0);
    avis.forEach((a, i) => {
      const cols = colonnes[i];
      const p = sigmoide(cols.reduce((s, j) => s + beta[j], 0));
      const w = p * (1 - p);
      const r = (a.positif ? 1 : 0) - p;
      for (const j of cols) {
        g[j] += r;
        for (const k of cols) H[j][k] += w;
      }
    });
    for (let j = 0; j < nbParam; j++) {
      g[j] -= penalite[j] * beta[j];
      H[j][j] += penalite[j] + 1e-9;
    }
    const pas = resoudre(H, g);
    let max = 0;
    for (let j = 0; j < nbParam; j++) {
      beta[j] += pas[j];
      max = Math.max(max, Math.abs(pas[j]));
    }
    if (max < 1e-8) break;
  }
  return {
    intercept: beta[0],
    requis: new Map(lesRequis.map((r) => [r, beta[indexRequis.get(r)!]])),
    saisons: [0, 1, 2, 3].map((s) => beta[colSaison(s)]),
    secteurs: new Map(lesSecteurs.map((x) => [x, beta[indexSecteur.get(x)!]])),
    // Écart-type : racine de la diagonale de l'inverse de la hessienne (pénalisée) au dernier pas.
    facteurs: new Map(
      lesFacteurs.map((x) => {
        const j = indexFacteur.get(x)!;
        const e = new Array<number>(nbParam).fill(0);
        e[j] = 1;
        return [x, { effet: beta[j], ecartType: Math.sqrt(Math.max(0, resoudre(H, e)[j])) }];
      }),
    ),
    attendus: colonnes.map((cols) => sigmoide(cols.reduce((s, j) => s + beta[j], 0))),
  };
}

// ── Lissage gamma et intervalle ──────────────────────────────────────────────

/** Quantile de la loi normale centrée réduite (approximation d'Acklam, erreur < 1e-9). */
export function quantileNormal(p: number): number {
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const queue = (t: number) =>
    (((((c[0] * t + c[1]) * t + c[2]) * t + c[3]) * t + c[4]) * t + c[5]) / ((((d[0] * t + d[1]) * t + d[2]) * t + d[3]) * t + 1);
  if (p <= 0) return -Infinity;
  if (p >= 1) return Infinity;
  if (p < 0.02425) return queue(Math.sqrt(-2 * Math.log(p)));
  if (p > 1 - 0.02425) return -queue(Math.sqrt(-2 * Math.log(1 - p)));
  const q = p - 0.5;
  const r = q * q;
  return ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

/** Quantile d'une loi gamma (forme k, taux θ) par l'approximation de Wilson–Hilferty. */
export function quantileGamma(p: number, forme: number, taux: number): number {
  const z = quantileNormal(p);
  const v = 1 / (9 * forme);
  return Math.max(0, (forme * Math.pow(1 - v + z * Math.sqrt(v), 3)) / taux);
}

export interface ResultatZone {
  zone: string;
  avis: number;
  observes: number;
  attendus: number;
  /** Observé / attendu, brut. */
  ratio: number;
  /** Ratio lissé (moyenne a posteriori) et son intervalle à 90 %. */
  lisse: number;
  bas: number;
  haut: number;
  /** « haut » : significativement au-dessus de l'attendu ; « bas » : en dessous. */
  signal: "haut" | "bas" | null;
  /** Nombre de requis différents ayant rendu les avis de la zone. */
  requisDistincts: number;
  /** Part des avis de la zone rendus par son requis principal (proche de 1 : effet requis et effet zone se confondent). */
  partRequisPrincipal: number;
}

export interface Analyse {
  zones: ResultatZone[];
  modele: Modele;
  /** A priori gamma (forme = taux quand le ratio moyen vaut 1) ; null : zones homogènes, lissage total. */
  apriori: { forme: number; taux: number } | null;
  /** Part des avis dans une zone servie par au moins deux requis : en dessous d'environ 0,5, prudence. */
  chevauchement: number;
}

/** Le taux normalisé par zone. */
export function analyserZones(avis: AvisZone[], options: { lambdaRequis?: number } = {}): Analyse {
  const modele = ajusterModele(avis, options.lambdaRequis);
  const parZone = new Map<string, { o: number; e: number; n: number; requis: Map<string, number> }>();
  avis.forEach((a, i) => {
    const z = parZone.get(a.zone) ?? { o: 0, e: 0, n: 0, requis: new Map() };
    z.o += a.positif ? 1 : 0;
    z.e += modele.attendus[i];
    z.n++;
    z.requis.set(a.requis, (z.requis.get(a.requis) ?? 0) + 1);
    parZone.set(a.zone, z);
  });
  const zs = [...parZone.entries()].filter(([, z]) => z.e > 0);

  // A priori gamma par la méthode des moments (Clayton et Kaldor) sur les ratios bruts.
  const sommeO = zs.reduce((s, [, z]) => s + z.o, 0);
  const sommeE = zs.reduce((s, [, z]) => s + z.e, 0);
  const m = sommeE ? sommeO / sommeE : 1;
  const eMoyen = zs.length ? sommeE / zs.length : 1;
  const variance = sommeE ? zs.reduce((s, [, z]) => s + z.e * (z.o / z.e - m) ** 2, 0) / sommeE - m / eMoyen : 0;
  const apriori = variance > 1e-9 && m > 0 ? { forme: (m * m) / variance, taux: m / variance } : null;

  const zones: ResultatZone[] = zs.map(([zone, z]) => {
    // Sans dispersion entre zones : un a priori très fort (tout est ramené au ratio moyen).
    const forme = (apriori?.forme ?? 1e6 * m) + z.o;
    const taux = (apriori?.taux ?? 1e6) + z.e;
    const lisse = forme / taux;
    const bas = quantileGamma(0.05, forme, taux);
    const haut = quantileGamma(0.95, forme, taux);
    return {
      zone,
      avis: z.n,
      observes: z.o,
      attendus: z.e,
      ratio: z.o / z.e,
      lisse,
      bas,
      haut,
      signal: bas > 1 ? "haut" : haut < 1 ? "bas" : null,
      requisDistincts: z.requis.size,
      partRequisPrincipal: Math.max(...z.requis.values()) / z.n,
    };
  });
  zones.sort((a, b) => b.lisse - a.lisse || b.avis - a.avis);
  const enChevauchement = zs.filter(([, z]) => z.requis.size >= 2).reduce((s, [, z]) => s + z.n, 0);
  return { zones, modele, apriori, chevauchement: avis.length ? enChevauchement / avis.length : 0 };
}

// ── Départements ─────────────────────────────────────────────────────────────

export const DEPARTEMENTS: Record<string, string> = {
  "01": "Ain", "02": "Aisne", "03": "Allier", "04": "Alpes-de-Haute-Provence", "05": "Hautes-Alpes", "06": "Alpes-Maritimes",
  "07": "Ardèche", "08": "Ardennes", "09": "Ariège", "10": "Aube", "11": "Aude", "12": "Aveyron", "13": "Bouches-du-Rhône",
  "14": "Calvados", "15": "Cantal", "16": "Charente", "17": "Charente-Maritime", "18": "Cher", "19": "Corrèze",
  "2A": "Corse-du-Sud", "2B": "Haute-Corse", "21": "Côte-d'Or", "22": "Côtes-d'Armor", "23": "Creuse", "24": "Dordogne",
  "25": "Doubs", "26": "Drôme", "27": "Eure", "28": "Eure-et-Loir", "29": "Finistère", "30": "Gard", "31": "Haute-Garonne",
  "32": "Gers", "33": "Gironde", "34": "Hérault", "35": "Ille-et-Vilaine", "36": "Indre", "37": "Indre-et-Loire", "38": "Isère",
  "39": "Jura", "40": "Landes", "41": "Loir-et-Cher", "42": "Loire", "43": "Haute-Loire", "44": "Loire-Atlantique", "45": "Loiret",
  "46": "Lot", "47": "Lot-et-Garonne", "48": "Lozère", "49": "Maine-et-Loire", "50": "Manche", "51": "Marne", "52": "Haute-Marne",
  "53": "Mayenne", "54": "Meurthe-et-Moselle", "55": "Meuse", "56": "Morbihan", "57": "Moselle", "58": "Nièvre", "59": "Nord",
  "60": "Oise", "61": "Orne", "62": "Pas-de-Calais", "63": "Puy-de-Dôme", "64": "Pyrénées-Atlantiques", "65": "Hautes-Pyrénées",
  "66": "Pyrénées-Orientales", "67": "Bas-Rhin", "68": "Haut-Rhin", "69": "Rhône", "70": "Haute-Saône", "71": "Saône-et-Loire",
  "72": "Sarthe", "73": "Savoie", "74": "Haute-Savoie", "75": "Paris", "76": "Seine-Maritime", "77": "Seine-et-Marne",
  "78": "Yvelines", "79": "Deux-Sèvres", "80": "Somme", "81": "Tarn", "82": "Tarn-et-Garonne", "83": "Var", "84": "Vaucluse",
  "85": "Vendée", "86": "Vienne", "87": "Haute-Vienne", "88": "Vosges", "89": "Yonne", "90": "Territoire de Belfort",
  "91": "Essonne", "92": "Hauts-de-Seine", "93": "Seine-Saint-Denis", "94": "Val-de-Marne", "95": "Val-d'Oise",
  "971": "Guadeloupe", "972": "Martinique", "973": "Guyane", "974": "La Réunion", "976": "Mayotte",
};
