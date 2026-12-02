// Profil des communes (migration 0108) : fonctions pures partagées entre l'Edge Function
// profil-communes et le Hub (décodage des contours). Sans import Deno : testées par vitest
// (src/admin/lib/communes.test.ts).

export type Point = [number, number]; // [lng, lat]

// ── Simplification (Douglas–Peucker) ─────────────────────────────────────────

function distanceSegment(p: Point, a: Point, b: Point): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
  const x = a[0] + t * dx - p[0];
  const y = a[1] + t * dy - p[1];
  return Math.sqrt(x * x + y * y);
}

/** Simplifie une ligne (tolérance en degrés), itératif pour les longs contours. */
export function simplifier(points: Point[], tolerance: number): Point[] {
  if (points.length <= 3) return points;
  const garder = new Uint8Array(points.length);
  garder[0] = garder[points.length - 1] = 1;
  const pile: [number, number][] = [[0, points.length - 1]];
  while (pile.length) {
    const [i, j] = pile.pop()!;
    let max = 0;
    let k = -1;
    for (let m = i + 1; m < j; m++) {
      const d = distanceSegment(points[m], points[i], points[j]);
      if (d > max) {
        max = d;
        k = m;
      }
    }
    if (k >= 0 && max > tolerance) {
      garder[k] = 1;
      pile.push([i, k], [k, j]);
    }
  }
  return points.filter((_, i) => garder[i]);
}

/** Un anneau fermé simplifié : au moins 4 points (sinon on garde quelques points répartis). */
export function simplifierAnneau(anneau: Point[], tolerance: number): Point[] {
  const s = simplifier(anneau, tolerance);
  if (s.length >= 4) return s;
  if (anneau.length < 4) return anneau;
  const n = anneau.length - 1;
  return [anneau[0], anneau[Math.floor(n / 3)], anneau[Math.floor((2 * n) / 3)], anneau[0]];
}

// ── Polylignes encodées (algorithme Google) ──────────────────────────────────

const PRECISION = 1e4;

function encoderNombre(v: number): string {
  let n = v < 0 ? ~(v << 1) : v << 1;
  let s = "";
  while (n >= 0x20) {
    s += String.fromCharCode((0x20 | (n & 0x1f)) + 63);
    n >>= 5;
  }
  return s + String.fromCharCode(n + 63);
}

/** Encode un anneau [lng, lat] (précision 1e-4 degré, environ 10 m). */
export function encoderAnneau(points: Point[]): string {
  let lat0 = 0;
  let lng0 = 0;
  let s = "";
  for (const [lng, lat] of points) {
    const la = Math.round(lat * PRECISION);
    const lo = Math.round(lng * PRECISION);
    s += encoderNombre(la - lat0) + encoderNombre(lo - lng0);
    lat0 = la;
    lng0 = lo;
  }
  return s;
}

/** Décode un anneau encodé par encoderAnneau. */
export function decoderAnneau(s: string): Point[] {
  const out: Point[] = [];
  let i = 0;
  let lat = 0;
  let lng = 0;
  const lire = () => {
    let r = 0;
    let dec = 0;
    let b: number;
    do {
      b = s.charCodeAt(i++) - 63;
      r |= (b & 0x1f) << dec;
      dec += 5;
    } while (b >= 0x20);
    return r & 1 ? ~(r >> 1) : r >> 1;
  };
  while (i < s.length) {
    lat += lire();
    lng += lire();
    out.push([lng / PRECISION, lat / PRECISION]);
  }
  return out;
}

/** Le contour stocké d'une géométrie GeoJSON : anneaux extérieurs simplifiés et encodés. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function contourEncode(geometrie: { type: string; coordinates: any } | null | undefined, tolerance = 0.0008): string | null {
  if (!geometrie) return null;
  const polygones: Point[][][] = geometrie.type === "Polygon" ? [geometrie.coordinates] : geometrie.type === "MultiPolygon" ? geometrie.coordinates : [];
  const anneaux = polygones.map((p) => p[0]).filter((a) => a && a.length >= 4);
  if (!anneaux.length) return null;
  return anneaux.map((a) => encoderAnneau(simplifierAnneau(a, tolerance))).join(" ");
}

export const decoderContour = (contour: string | null | undefined): Point[][] => (contour ? contour.split(" ").filter(Boolean).map(decoderAnneau) : []);

// ── Recensement (Melodi, DS_RP_POPULATION_COMP) ──────────────────────────────

/** Catégories sociales des 15 ans ou plus : code PCS → colonne. */
export const COLONNES_PCS: Record<string, string> = {
  "1": "agriculteurs",
  "2": "artisans",
  "3": "cadres",
  "4": "intermediaires",
  "5": "employes",
  "6": "ouvriers",
  "7": "retraites",
  "8": "autres_inactifs",
  "9": "autres_inactifs",
  _T: "pop15",
};

/** « 2026-COM-73054 » → « 73054 » (null si ce n'est pas une commune). */
export function codeCommuneMelodi(geo: string): string | null {
  const m = /(?:^|-)COM-([0-9AB]{5})$/.exec(geo);
  return m ? m[1] : null;
}

interface ObservationMelodi {
  dimensions: Record<string, string>;
  measures?: Record<string, { value?: unknown } | null>;
}

const valeur = (o: ObservationMelodi) => {
  const v = Object.values(o.measures ?? {})[0]?.value;
  return typeof v === "number" ? v : null;
};

/** Effectifs par commune et par catégorie, pour une année (les autres années sont ignorées). */
export function profilsRecensement(observations: ObservationMelodi[], annee: string): Map<string, Record<string, number>> {
  const out = new Map<string, Record<string, number>>();
  for (const o of observations) {
    const d = o.dimensions;
    if (d.TIME_PERIOD !== annee || (d.SEX && d.SEX !== "_T") || (d.AGE && d.AGE !== "Y_GE15")) continue;
    const code = codeCommuneMelodi(d.GEO ?? "");
    const col = COLONNES_PCS[d.PCS ?? ""];
    const v = valeur(o);
    if (!code || !col || v === null) continue;
    const p = out.get(code) ?? {};
    p[col] = (p[col] ?? 0) + v;
    out.set(code, p);
  }
  return out;
}

/** Niveau de vie médian par commune (Filosofi, mesure MED_SL). */
export function revenusMedians(observations: ObservationMelodi[], annee: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const o of observations) {
    const d = o.dimensions;
    if (d.TIME_PERIOD !== annee || d.FILOSOFI_MEASURE !== "MED_SL") continue;
    const code = codeCommuneMelodi(d.GEO ?? "");
    const v = valeur(o);
    if (code && v !== null) out.set(code, v);
  }
  return out;
}

/** URL d'une requête Melodi : plusieurs communes en répétant GEO (filtre « COM-73054 », sans millésime). */
export function urlMelodi(jeu: string, communes: string[], filtres: Record<string, string>, maxResult: number): string {
  const p = [
    ...communes.map((c) => `GEO=${encodeURIComponent(`COM-${c}`)}`),
    ...Object.entries(filtres).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`),
    `maxResult=${maxResult}`,
  ];
  return `https://api.insee.fr/melodi/data/${jeu}?${p.join("&")}`;
}
