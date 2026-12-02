// Localisation des lieux des journées par l'API Adresse (BAN), gardée dans le navigateur.
// Partagée par la carte des journées et les zones à risque.

import { useEffect, useState } from "react";
import { localiserLieu } from "../../lib/geo";
import type { JourneeDepistage } from "../../lib/journees";

// ── Localisation des lieux, gardée dans le navigateur ─────────────────────────
// v5 (v3 : positions rangées par client et par lieu ; v4 : recherche dans le département du client ;
// v5 : département gardé avec la position, pour les statistiques par zone) ;
// celles des versions précédentes sont oubliées.
const CLE_CACHE = "avisdoc.journees.lieux.v5";
try {
  localStorage.removeItem("avisdoc.journees.lieux");
  localStorage.removeItem("avisdoc.journees.lieux.v2");
  localStorage.removeItem("avisdoc.journees.lieux.v3");
  localStorage.removeItem("avisdoc.journees.lieux.v4");
} catch {
  /* stockage indisponible */
}
/** Position d'un lieu et son département (code INSEE : « 18 », « 2A », « 974 ») ; null : introuvable. */
export type Coord = { lat: number; lng: number; dep?: string } | null;
export const normaliser = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

function lireCache(): Record<string, Coord> {
  try {
    return JSON.parse(localStorage.getItem(CLE_CACHE) ?? "{}");
  } catch {
    return {};
  }
}
function ecrireCache(c: Record<string, Coord>) {
  try {
    localStorage.setItem(CLE_CACHE, JSON.stringify(c));
  } catch {
    /* stockage plein ou bloqué : on relocalisera la prochaine fois */
  }
}

/** Clé d'un point : un client à un lieu. */
export const clePoint = (lieu: string, client: string) => `${normaliser(lieu)}|${normaliser(client)}`;

/** Départements tirés des codes postaux écrits dans les lieux (« Le Bourg 18220 … » → 18). */
function departementsDuTexte(textes: string[]): string[] {
  const n = new Map<string, number>();
  for (const t of textes) {
    const cp = t.match(/\b(\d{5})\b/)?.[1];
    if (!cp) continue;
    const deps = cp.startsWith("97") ? [cp.slice(0, 3)] : cp.startsWith("20") ? ["2A", "2B"] : [cp.slice(0, 2)];
    for (const d of deps) n.set(d, (n.get(d) ?? 0) + 1);
  }
  return [...n.entries()].sort((a, b) => b[1] - a[1]).map(([d]) => d);
}

/**
 * Localise les points absents du cache, 4 à la fois. Pour départager une commune homonyme, chaque
 * client apporte ses départements : ceux des codes postaux de toutes ses journées, puis ceux de ses
 * points déjà localisés. Les lieux avec un code postal passent en premier pour enrichir ces indices.
 */
export function useLieux(points: { lieu: string; client: string }[], toutes: JourneeDepistage[]) {
  const [coords, setCoords] = useState<Record<string, Coord>>(lireCache);
  const [enCours, setEnCours] = useState(0);
  const cle = points.map((p) => clePoint(p.lieu, p.client)).join("§");
  useEffect(() => {
    let vivant = true;
    const cache = lireCache();
    const aFaire = points
      .filter((p) => !(clePoint(p.lieu, p.client) in cache))
      .sort((a, b) => Number(/\b\d{5}\b/.test(b.lieu)) - Number(/\b\d{5}\b/.test(a.lieu)));
    if (!aFaire.length) {
      setCoords(cache);
      return;
    }
    // Indices par client : codes postaux de toutes ses journées.
    const indices = new Map<string, string[]>();
    for (const c of new Set(toutes.map((j) => normaliser(j.client)))) {
      indices.set(c, departementsDuTexte(toutes.filter((j) => normaliser(j.client) === c).map((j) => j.lieu)));
    }
    setEnCours(aFaire.length);
    (async () => {
      for (let i = 0; i < aFaire.length && vivant; i += 4) {
        const lot = aFaire.slice(i, i + 4);
        const res = await Promise.all(lot.map((p) => localiserLieu(p.lieu, indices.get(normaliser(p.client)) ?? [])));
        lot.forEach((p, k) => {
          const r = res[k];
          cache[clePoint(p.lieu, p.client)] = r ? { lat: r.lat, lng: r.lng, dep: r.dep || undefined } : null;
          // Le département trouvé devient un indice pour les autres lieux du client.
          const deps = indices.get(normaliser(p.client)) ?? [];
          if (r?.dep && !deps.includes(r.dep)) indices.set(normaliser(p.client), [...deps, r.dep]);
        });
        ecrireCache(cache);
        if (vivant) {
          setCoords({ ...cache });
          setEnCours(Math.max(0, aFaire.length - i - lot.length));
        }
      }
    })();
    return () => {
      vivant = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cle]);
  return { coords, enCours };
}
