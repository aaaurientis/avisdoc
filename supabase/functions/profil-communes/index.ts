// Edge Function : profil des communes d'un département (docs/heatmap-risque.md, étapes 3 et 4).
//
// Actions (corps JSON { action, … }) :
//   departement { code } → relit les communes du département (geo.api.gouv.fr : nom, centre,
//                           population, surface, contour simplifié), leurs catégories sociales
//                           des 15 ans ou plus (INSEE Melodi, recensement DS_RP_POPULATION_COMP)
//                           et leur niveau de vie médian (Filosofi, DS_FILOSOFI_CC), puis remplace
//                           ses lignes dans admin_communes_profil (migration 0108).
//   departements          → contours simplifiés des départements (Etalab, à défaut france-geojson) :
//                           le fond de la carte, y compris là où les communes ne sont pas chargées.
//
// Réservé à l'équipe AvisDoc. Données publiques (INSEE, Licence Ouverte ; geo.api.gouv.fr).
// L'API Melodi est limitée à 30 appels par minute : appels espacés de 2,2 s, refus (429) réessayés.
// Déploiement : supabase functions deploy profil-communes

/* eslint-disable @typescript-eslint/no-explicit-any */
import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { cors, json, paquets } from "../_shared/acces-sante.ts";
import { estDepartement } from "../_shared/reseau-rpps.ts";
import { contourEncode, profilsRecensement, revenusMedians, urlMelodi } from "../_shared/communes.ts";

const SB_URL = Deno.env.get("SUPABASE_URL")!;
/** Millésimes essayés, du plus récent au plus ancien. */
const ANNEES_RP = ["2023", "2022"];
const ANNEES_REVENU = ["2023", "2022", "2021"];

const attendre = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Appels Melodi espacés d'au moins 2,2 s : moins de 30 par minute, la limite de l'API. */
const INTERVALLE_MELODI = 2200;
let dernierAppelMelodi = 0;
let appelsMelodi = 0;
async function cadencer(url: string) {
  if (!url.startsWith("https://api.insee.fr/")) return;
  const reste = dernierAppelMelodi + INTERVALLE_MELODI - Date.now();
  if (reste > 0) await attendre(reste);
  dernierAppelMelodi = Date.now();
  appelsMelodi++;
}

/** Message court d'une erreur réseau (sans l'URL, qui peut faire plusieurs kilo-octets). */
const messageCourt = (url: string, e: unknown) => {
  const m = String((e as Error)?.message ?? e);
  const fin = m.lastIndexOf("): ");
  return `${new URL(url).host} : ${(fin >= 0 ? m.slice(fin + 3) : m).slice(0, 160)}`;
};

/** GET JSON avec réessais (429 : quota dépassé, 5xx, réponse illisible). */
async function lireJson(url: string): Promise<any> {
  for (let essai = 0; ; essai++) {
    await cadencer(url);
    let r: Response;
    try {
      // Réponse non compressée : certaines réponses compressées de l'INSEE sont refusées par Deno
      // (« unexpected transfer-encoding parsed »).
      r = await fetch(url, { headers: { Accept: "application/json", "Accept-Encoding": "identity" } });
    } catch (e) {
      if (essai < 2) {
        await attendre(5_000 * (essai + 1));
        continue;
      }
      throw new Error(messageCourt(url, e));
    }
    if (r.ok) {
      try {
        return await r.json();
      } catch (e) {
        if (essai < 2) continue;
        throw new Error(messageCourt(url, e));
      }
    }
    if ((r.status === 429 || r.status >= 500) && essai < 4) {
      const apres = Number(r.headers.get("Retry-After"));
      await attendre(Number.isFinite(apres) && apres > 0 ? apres * 1000 : 10_000 * (essai + 1));
      continue;
    }
    const detail = (await r.text().catch(() => "")).slice(0, 160);
    throw new Error(`${new URL(url).host} : HTTP ${r.status}${detail ? ` (${detail})` : ""}`);
  }
}

/** Observations d'un lot de communes ; en cas d'échec, le lot est coupé en deux (jusqu'à 20 communes). */
async function observationsLot(lot: string[], url: (lot: string[]) => string): Promise<any[]> {
  try {
    return await observations(url(lot));
  } catch (e) {
    if (lot.length <= 20 || /HTTP 4\d\d/.test((e as Error).message)) throw e;
    const m = Math.ceil(lot.length / 2);
    return [...(await observationsLot(lot.slice(0, m), url)), ...(await observationsLot(lot.slice(m), url))];
  }
}

/** Toutes les observations Melodi d'une requête (suit la pagination si l'API en renvoie une). */
async function observations(url: string): Promise<any[]> {
  const out: any[] = [];
  let suivant: string | null = url;
  for (let page = 0; suivant && page < 20; page++) {
    const d: any = await lireJson(suivant);
    out.push(...(d.observations ?? []));
    const next = d.paging?.next;
    suivant = typeof next === "string" && next && next !== suivant ? next : null;
  }
  return out;
}

/** Recensement : effectifs par catégorie sociale des 15 ans ou plus, au millésime le plus récent disponible. */
async function recensement(codes: string[]) {
  for (const annee of ANNEES_RP) {
    const obs: any[] = [];
    for (const lot of paquets(codes, 100)) {
      obs.push(...(await observationsLot(lot, (l) => urlMelodi("DS_RP_POPULATION_COMP", l, { SEX: "_T", AGE: "Y_GE15", RP_MEASURE: "POP", TIME_PERIOD: annee }, l.length * 12 + 50))));
    }
    const profils = profilsRecensement(obs, annee);
    if (profils.size) return { annee: Number(annee), profils };
  }
  return { annee: null, profils: new Map<string, Record<string, number>>() };
}

/** Filosofi : niveau de vie médian (secret statistique : absent pour les petites communes). Facultatif : un échec n'arrête pas le département. */
async function revenus(codes: string[]) {
  try {
    for (const annee of ANNEES_REVENU) {
      const obs: any[] = [];
      for (const lot of paquets(codes, 200)) {
        obs.push(...(await observationsLot(lot, (l) => urlMelodi("DS_FILOSOFI_CC", l, { FILOSOFI_MEASURE: "MED_SL", TIME_PERIOD: annee }, l.length * 2 + 50))));
      }
      const r = revenusMedians(obs, annee);
      if (r.size) return { annee: Number(annee), revenus: r };
    }
  } catch (e) {
    console.error("revenus", e);
  }
  return { annee: null, revenus: new Map<string, number>() };
}

/** GeoJSON d'une URL, décompressé s'il est servi en .gz. */
async function lireGeojson(url: string): Promise<any> {
  if (!url.endsWith(".gz")) return await lireJson(url);
  const r = await fetch(url);
  if (!r.ok || !r.body) throw new Error(`${new URL(url).host} : HTTP ${r.status}`);
  return JSON.parse(await new Response(r.body.pipeThrough(new DecompressionStream("gzip"))).text());
}

/** Sources des contours des départements, essayées dans l'ordre. */
const SOURCES_DEPARTEMENTS = [
  ...["2025", "2024"].flatMap((a) => [
    `https://etalab-datasets.geo.data.gouv.fr/contours-administratifs/${a}/geojson/departements-1000m.geojson`,
    `https://etalab-datasets.geo.data.gouv.fr/contours-administratifs/${a}/geojson/departements-1000m.geojson.gz`,
  ]),
  "https://raw.githubusercontent.com/gregoiredavid/france-geojson/master/departements-version-simplifiee.geojson",
];

/** Contours simplifiés des départements (fond de carte). */
async function contoursDepartements(): Promise<{ code: string; nom: string; contour: string | null }[]> {
  let derniere: unknown = null;
  for (const url of SOURCES_DEPARTEMENTS) {
    try {
      const geo = await lireGeojson(url);
      const out = (geo.features ?? []).map((f: any) => ({
        code: String(f.properties?.code ?? ""),
        nom: String(f.properties?.nom ?? ""),
        contour: contourEncode(f.geometry, 0.003),
      }));
      if (out.length >= 90) return out;
    } catch (e) {
      derniere = e;
    }
  }
  throw derniere ?? new Error("Contours des départements introuvables.");
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return json({ error: "Méthode non autorisée." }, 405);
  try {
    const asUser = createClient(SB_URL, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    });
    const { data: u } = await asUser.auth.getUser();
    if (!u.user?.email) return json({ error: "Votre session a expiré : reconnectez-vous." }, 401);
    const { data: equipe } = await asUser.rpc("is_avisdoc_user");
    if (equipe !== true) return json({ error: "Réservé à l'équipe AvisDoc." }, 403);

    const body = await req.json().catch(() => ({}));
    if (body.action === "departements") return json({ ok: true, departements: await contoursDepartements() });
    if (body.action !== "departement") return json({ error: "action inconnue" }, 400);
    const code = String(body.code ?? "").toUpperCase();
    if (!estDepartement(code)) return json({ error: `Département inconnu : ${code}` }, 400);

    const communes: any[] = await lireJson(
      `https://geo.api.gouv.fr/departements/${code}/communes?fields=code,nom,centre,population,surface,contour&format=json&geometry=contour`,
    );
    if (!Array.isArray(communes) || !communes.length) throw new Error("geo.api.gouv.fr n'a renvoyé aucune commune");
    const codes = communes.map((c) => String(c.code));
    // L'un après l'autre : les appels Melodi restent sous la limite de 30 par minute.
    appelsMelodi = 0;
    const rp = await recensement(codes);
    const rev = await revenus(codes);

    const maintenant = new Date().toISOString();
    const rangees = communes.map((c) => {
      const p = rp.profils.get(c.code);
      const centre = c.centre?.coordinates;
      return {
        code: c.code,
        nom: c.nom,
        departement: code,
        lat: centre?.[1] ?? null,
        lng: centre?.[0] ?? null,
        population: c.population ?? null,
        surface_ha: c.surface ?? null,
        pop15: p?.pop15 ?? null,
        agriculteurs: p?.agriculteurs ?? null,
        artisans: p?.artisans ?? null,
        cadres: p?.cadres ?? null,
        intermediaires: p?.intermediaires ?? null,
        employes: p?.employes ?? null,
        ouvriers: p?.ouvriers ?? null,
        retraites: p?.retraites ?? null,
        autres_inactifs: p?.autres_inactifs ?? null,
        annee_rp: p ? rp.annee : null,
        revenu_median: rev.revenus.get(c.code) ?? null,
        annee_revenu: rev.revenus.has(c.code) ? rev.annee : null,
        contour: contourEncode(c.contour),
        maj_le: maintenant,
      };
    });

    // Remplace les lignes du département (une commune fusionnée disparaît).
    const { error: errSuppr } = await db().from("admin_communes_profil").delete().eq("departement", code);
    if (errSuppr) throw errSuppr;
    for (const lot of paquets(rangees, 300)) {
      const { error } = await db().from("admin_communes_profil").upsert(lot, { onConflict: "code" });
      if (error) throw error;
    }
    const avecRp = rangees.filter((r) => r.pop15 != null).length;
    await db().from("admin_communes_deps").upsert({ departement: code, communes: rangees.length, avec_rp: avecRp, maj_le: maintenant });
    return json({ ok: true, departement: code, communes: rangees.length, avec_rp: avecRp, avec_revenu: rev.revenus.size, annee_rp: rp.annee, annee_revenu: rev.annee, appels_insee: appelsMelodi });
  } catch (e) {
    console.error(e);
    return json({ error: (e as Error).message ?? "Erreur serveur." }, 500);
  }
});

let client: ReturnType<typeof createClient> | null = null;
function db() {
  client ??= createClient(SB_URL, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  return client;
}
