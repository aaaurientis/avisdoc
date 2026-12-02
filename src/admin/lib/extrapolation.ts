// Zones à risque, étapes 3 et 4 (docs/heatmap-risque.md) : extrapoler le risque des communes où
// AvisDoc a dépisté à toutes les communes, d'après leur profil (recensement, revenus, accès au
// dermatologue, latitude).
//
// 1. Chaque commune observée apporte ses avis positifs observés O et attendus E (modèle de
//    lib/risque : dermatologue, saison, secteur retirés).
// 2. Régression de Poisson pénalisée (ridge) : log(O / E) = b0 + Σ βk·xk, xk centrées réduites.
//    La pénalité est choisie par validation croisée par département (on prédit chaque département
//    sans ses propres avis) ; la part de déviance expliquée hors échantillon est affichée.
// 3. Prédiction partout : risque relatif par personne dépistée (1 = la moyenne attendue). Dans une
//    commune observée, la prédiction sert d'a priori à ses propres avis (gamma, bayésien empirique,
//    force estimée par la méthode des moments).
// 4. Charge (choix des journées) = 15 ans ou plus × risque × éloignement du dermatologue
//    (×2 à 20 km du plus proche, plafonné à 60 km).
// Fonctions pures : testées dans extrapolation.test.ts.

import { resoudre } from "./risque";

export type Point = [number, number]; // [lng, lat]

export interface Commune {
  code: string;
  nom: string;
  dep: string;
  lat: number | null;
  lng: number | null;
  population: number | null;
  surfaceHa: number | null;
  /** 15 ans ou plus (recensement). */
  pop15: number | null;
  pcs: {
    agriculteurs: number | null;
    artisans: number | null;
    cadres: number | null;
    intermediaires: number | null;
    employes: number | null;
    ouvriers: number | null;
    retraites: number | null;
    autres: number | null;
  };
  /** Niveau de vie médian (€/an). */
  revenu: number | null;
  /** Anneaux extérieurs du contour. */
  anneaux: Point[][];
}

// ── Rattacher un lieu à sa commune ───────────────────────────────────────────

export function pointDansAnneau(lng: number, lat: number, anneau: Point[]): boolean {
  let dedans = false;
  for (let i = 0, j = anneau.length - 1; i < anneau.length; j = i++) {
    const [xi, yi] = anneau[i];
    const [xj, yj] = anneau[j];
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) dedans = !dedans;
  }
  return dedans;
}

const CELLULE = 0.1; // degrés
const cle = (lng: number, lat: number) => `${Math.floor(lng / CELLULE)}:${Math.floor(lat / CELLULE)}`;

/** Index spatial des communes : la commune qui contient un point (à défaut, la plus proche du même département). */
export function indexerCommunes(communes: Commune[]) {
  const grille = new Map<string, number[]>();
  const boites = communes.map((c, i) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; // prettier-ignore
    for (const a of c.anneaux) for (const [x, y] of a) {
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
    if (x0 === Infinity && c.lng !== null && c.lat !== null) [x0, x1, y0, y1] = [c.lng, c.lng, c.lat, c.lat];
    if (x0 !== Infinity && x1 - x0 < 5 && y1 - y0 < 5) {
      for (let gx = Math.floor(x0 / CELLULE); gx <= Math.floor(x1 / CELLULE); gx++)
        for (let gy = Math.floor(y0 / CELLULE); gy <= Math.floor(y1 / CELLULE); gy++) {
          const k = `${gx}:${gy}`;
          grille.set(k, [...(grille.get(k) ?? []), i]);
        }
    }
    return [x0, y0, x1, y1];
  });
  const parDep = new Map<string, number[]>();
  communes.forEach((c, i) => parDep.set(c.dep, [...(parDep.get(c.dep) ?? []), i]));

  return {
    /** Le code de la commune du point, ou null. */
    localiser(lat: number, lng: number, dep?: string): string | null {
      for (const i of grille.get(cle(lng, lat)) ?? []) {
        const [x0, y0, x1, y1] = boites[i];
        if (lng < x0 || lng > x1 || lat < y0 || lat > y1) continue;
        if (communes[i].anneaux.some((a) => pointDansAnneau(lng, lat, a))) return communes[i].code;
      }
      // Simplification des contours, lieu en bord de mer… : la commune la plus proche du département.
      const candidats = (dep && parDep.get(dep)) || [];
      let mieux: number | null = null;
      let dMin = Infinity;
      for (const i of candidats) {
        const c = communes[i];
        if (c.lat === null || c.lng === null) continue;
        const d = (c.lat - lat) ** 2 + ((c.lng - lng) * Math.cos((lat * Math.PI) / 180)) ** 2;
        if (d < dMin) {
          dMin = d;
          mieux = i;
        }
      }
      return mieux !== null && dMin < 0.15 ** 2 ? communes[mieux].code : null;
    },
  };
}

// ── Distance au dermatologue le plus proche ──────────────────────────────────

export function km(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const r = Math.PI / 180;
  const s = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lng - a.lng) * r) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(s)));
}

/** Distance à vol d'oiseau (km) du centre de chaque commune au dermatologue le plus proche. */
export function distancesDermato(communes: Commune[], dermatos: { lat: number; lng: number }[]): Map<string, number> {
  const pas = 0.5;
  const grille = new Map<string, { lat: number; lng: number }[]>();
  for (const d of dermatos) {
    const k = `${Math.floor(d.lng / pas)}:${Math.floor(d.lat / pas)}`;
    grille.set(k, [...(grille.get(k) ?? []), d]);
  }
  const out = new Map<string, number>();
  if (!dermatos.length) return out;
  for (const c of communes) {
    if (c.lat === null || c.lng === null) continue;
    const p = { lat: c.lat, lng: c.lng };
    const gx = Math.floor(c.lng / pas);
    const gy = Math.floor(c.lat / pas);
    let best = Infinity;
    // Anneaux de cellules autour de la commune, jusqu'à ce qu'aucune cellule plus loin ne puisse faire mieux.
    for (let r = 0; r <= 12; r++) {
      for (let dx = -r; dx <= r; dx++)
        for (let dy = -r; dy <= r; dy++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          for (const d of grille.get(`${gx + dx}:${gy + dy}`) ?? []) best = Math.min(best, km(p, d));
        }
      if (best < r * pas * 70) break; // une cellule de 0,5° fait au moins ~35 km
    }
    if (best < Infinity) out.set(c.code, best);
  }
  return out;
}

// ── Covariables ──────────────────────────────────────────────────────────────

export const VARIABLES: { cle: string; label: string }[] = [
  { cle: "agriculteurs", label: "Agriculteurs (part des 15 ans ou plus)" },
  { cle: "artisans", label: "Artisans, commerçants, chefs d'entreprise" },
  { cle: "ouvriers", label: "Ouvriers" },
  { cle: "cadres", label: "Cadres" },
  { cle: "retraites", label: "Retraités" },
  { cle: "densite", label: "Densité de population (log)" },
  { cle: "revenu", label: "Niveau de vie médian (log)" },
  { cle: "latitude", label: "Latitude (vers le nord)" },
  { cle: "dermato", label: "Distance au premier dermatologue (log)" },
];

const part = (x: number | null, pop15: number | null) => (x !== null && pop15 ? x / pop15 : null);

/** Valeurs brutes des covariables (null = inconnue, remplacée par la moyenne). */
function brutes(c: Commune, distance: number | undefined): (number | null)[] {
  const densite = c.population !== null && c.surfaceHa ? Math.log(1 + c.population / (c.surfaceHa / 100)) : null;
  return [
    part(c.pcs.agriculteurs, c.pop15),
    part(c.pcs.artisans, c.pop15),
    part(c.pcs.ouvriers, c.pop15),
    part(c.pcs.cadres, c.pop15),
    part(c.pcs.retraites, c.pop15),
    densite,
    c.revenu ? Math.log(c.revenu) : null,
    c.lat,
    distance !== undefined ? Math.log(1 + distance) : null,
  ];
}

/** Covariables centrées réduites de chaque commune (les inconnues valent 0, la moyenne). */
export function covariables(communes: Commune[], distances: Map<string, number>): Map<string, number[]> {
  const lignes = communes.map((c) => brutes(c, distances.get(c.code)));
  const p = VARIABLES.length;
  const moy = new Array(p).fill(0);
  const ect = new Array(p).fill(0);
  for (let k = 0; k < p; k++) {
    const v = lignes.map((l) => l[k]).filter((x): x is number => x !== null);
    moy[k] = v.length ? v.reduce((s, x) => s + x, 0) / v.length : 0;
    ect[k] = v.length > 1 ? Math.sqrt(v.reduce((s, x) => s + (x - moy[k]) ** 2, 0) / (v.length - 1)) : 0;
  }
  const out = new Map<string, number[]>();
  communes.forEach((c, i) => out.set(c.code, lignes[i].map((x, k) => (x === null || !ect[k] ? 0 : (x - moy[k]) / ect[k]))));
  return out;
}

// ── Régression de Poisson pénalisée ──────────────────────────────────────────

export interface LigneObs {
  x: number[];
  /** Avis positifs observés. */
  o: number;
  /** Avis positifs attendus (modèle dermatologue / saison / secteur). */
  e: number;
}

/** θ = [b0, β…] : maximise Σ o·η − e·exp(η) − λ/2·‖β‖² (Newton). */
export function ajusterPoisson(lignes: LigneObs[], lambda: number): number[] {
  const p = (lignes[0]?.x.length ?? 0) + 1;
  const sO = lignes.reduce((s, l) => s + l.o, 0);
  const sE = lignes.reduce((s, l) => s + l.e, 0);
  const theta = new Array(p).fill(0);
  theta[0] = sO > 0 && sE > 0 ? Math.log(sO / sE) : 0;
  for (let it = 0; it < 30; it++) {
    const g = new Array(p).fill(0);
    const H = Array.from({ length: p }, () => new Array(p).fill(0));
    for (const l of lignes) {
      const z = [1, ...l.x];
      const eta = Math.max(-6, Math.min(6, z.reduce((s, v, k) => s + v * theta[k], 0)));
      const mu = l.e * Math.exp(eta);
      for (let a = 0; a < p; a++) {
        g[a] += (l.o - mu) * z[a];
        for (let b = a; b < p; b++) H[a][b] += mu * z[a] * z[b];
      }
    }
    for (let a = 1; a < p; a++) {
      g[a] -= lambda * theta[a];
      H[a][a] += lambda;
    }
    for (let a = 0; a < p; a++) for (let b = 0; b < a; b++) H[a][b] = H[b][a];
    H[0][0] += 1e-6;
    const pas = resoudre(H, g);
    let delta = 0;
    for (let a = 0; a < p; a++) {
      theta[a] += pas[a];
      delta = Math.max(delta, Math.abs(pas[a]));
    }
    if (delta < 1e-7) break;
  }
  return theta;
}

const predire = (theta: number[], x: number[]) => Math.exp(Math.max(-6, Math.min(6, theta[0] + x.reduce((s, v, k) => s + v * theta[k + 1], 0))));

/** Déviance de Poisson de prédictions μ = e·ratio. */
export function deviance(lignes: LigneObs[], ratios: number[]): number {
  return lignes.reduce((s, l, i) => {
    const mu = l.e * ratios[i];
    return s + 2 * ((l.o > 0 ? l.o * Math.log(l.o / mu) : 0) - (l.o - mu));
  }, 0);
}

export interface Validation {
  /** Pénalité retenue. */
  lambda: number;
  communes: number;
  departements: number;
  /** Part de déviance expliquée hors échantillon (validation croisée par département) ; null si trop peu de départements. */
  devianceExpliquee: number | null;
}

const LAMBDAS = [0.5, 2, 8, 32, 128];

/** Choisit λ par validation croisée par département (groupes). */
export function validationCroisee(lignes: LigneObs[], groupes: string[]): Validation {
  const deps = [...new Set(groupes)];
  const base = { communes: lignes.length, departements: deps.length };
  if (deps.length < 3 || lignes.length < 8) return { ...base, lambda: 32, devianceExpliquee: null };
  let mieux = { lambda: 32, d: Infinity, d0: 0 };
  for (const lambda of LAMBDAS) {
    let d = 0;
    let d0 = 0;
    for (const dep of deps) {
      const app = lignes.filter((_, i) => groupes[i] !== dep);
      const test = lignes.filter((_, i) => groupes[i] === dep);
      const theta = ajusterPoisson(app, lambda);
      const sO = app.reduce((s, l) => s + l.o, 0);
      const sE = app.reduce((s, l) => s + l.e, 0);
      const nul = sE > 0 && sO > 0 ? sO / sE : 1;
      d += deviance(test, test.map((l) => predire(theta, l.x)));
      d0 += deviance(test, test.map(() => nul));
    }
    if (d < mieux.d) mieux = { lambda, d, d0 };
  }
  return { ...base, lambda: mieux.lambda, devianceExpliquee: mieux.d0 > 0 ? 1 - mieux.d / mieux.d0 : null };
}

// ── Extrapolation ────────────────────────────────────────────────────────────

export interface Prediction {
  /** Risque relatif par personne dépistée (1 = attendu en moyenne). */
  risque: number;
  /** Charge : 15 ans ou plus × risque × éloignement du dermatologue (unités relatives). */
  charge: number;
  distanceKm: number | null;
  /** Commune où AvisDoc a dépisté : ses avis. */
  observe?: { avis: number; observes: number; attendus: number };
}

export interface Extrapolation {
  predictions: Map<string, Prediction>;
  validation: Validation;
  /** Effet de chaque variable : rapport de risque pour +1 écart-type. */
  effets: { cle: string; label: string; rapport: number }[];
}

/** Éloignement : ×1 au pied du dermatologue, ×2 à 20 km, plafonné à 60 km (×4). */
export const eloignement = (distanceKm: number | null) => 1 + Math.min(60, distanceKm ?? 0) / 20;

/**
 * Force de l'a priori qui ramène une commune observée vers sa prédiction (méthode des moments) : la
 * dispersion des ratios O / (E·prédiction) au-delà du bruit de Poisson. Sans dispersion : la prédiction seule.
 */
export function forceApriori(lignes: { o: number; e: number; prediction: number }[]): number {
  const poids = lignes.map((l) => l.e * l.prediction);
  const total = poids.reduce((s, w) => s + w, 0);
  if (!total) return 1e6;
  const v = lignes.reduce((s, l, i) => s + poids[i] * (l.o / poids[i] - 1) ** 2, 0) / total - lignes.length / total;
  return v > 1e-6 ? Math.max(2, 1 / v) : 1e6;
}

export function extrapoler(
  communes: Commune[],
  observations: Map<string, { avis: number; observes: number; attendus: number }>,
  distances: Map<string, number>,
): Extrapolation {
  const X = covariables(communes, distances);
  const parCode = new Map(communes.map((c) => [c.code, c]));
  const obs = [...observations.entries()].filter(([code, o]) => parCode.has(code) && o.attendus > 0);
  const lignes = obs.map(([code, o]) => ({ x: X.get(code)!, o: o.observes, e: o.attendus }));
  const groupes = obs.map(([code]) => parCode.get(code)!.dep);
  const validation = validationCroisee(lignes, groupes);
  const theta = lignes.length ? ajusterPoisson(lignes, validation.lambda) : new Array(VARIABLES.length + 1).fill(0);

  const force = forceApriori(lignes.map((l) => ({ o: l.o, e: l.e, prediction: predire(theta, l.x) })));
  const predictions = new Map<string, Prediction>();
  for (const c of communes) {
    const prior = predire(theta, X.get(c.code)!);
    const o = observations.get(c.code);
    // A priori gamma de moyenne `prior` et de forme `force` (sur le ratio relatif).
    const risque = o && o.attendus > 0 ? (prior * (force + o.observes)) / (force + o.attendus * prior) : prior;
    const distanceKm = distances.get(c.code) ?? null;
    const exposes = c.pop15 ?? (c.population !== null ? c.population * 0.83 : 0);
    predictions.set(c.code, { risque, charge: exposes * risque * eloignement(distanceKm), distanceKm, ...(o ? { observe: o } : {}) });
  }
  return {
    predictions,
    validation,
    effets: VARIABLES.map((v, k) => ({ ...v, rapport: Math.exp(theta[k + 1]) })),
  };
}
