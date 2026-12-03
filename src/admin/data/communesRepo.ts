// Profil des communes (migration 0108, Edge Function profil-communes) : chargement par département,
// lecture complète (pages de 1 000) gardée en mémoire pour la session.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { supabaseAdmin as sb } from "./supabaseAdmin";
import { messageErreurFonction } from "../lib/erreurFonction";
import { DEPARTEMENTS } from "../../../supabase/functions/_shared/reseau-rpps";
import { decoderContour } from "../../../supabase/functions/_shared/communes";
import type { Commune } from "../lib/extrapolation";

const MIGRATION = "Migration 0108 (profil des communes) à exécuter dans le SQL Editor.";
const manque = (m: string) => /relation|does not exist|schema cache/i.test(m);

/** Départements déjà chargés. */
export async function departementsCommunes(): Promise<Map<string, { communes: number; avec_rp: number; maj_le: string }>> {
  const { data, error } = await sb.from("admin_communes_deps").select("departement, communes, avec_rp, maj_le");
  if (error) {
    if (manque(error.message)) throw new Error(MIGRATION);
    return new Map();
  }
  return new Map((data ?? []).map((d: any) => [d.departement, d]));
}

/** Charge (ou recharge) un département. */
export async function chargerCommunes(code: string): Promise<number> {
  const { data, error } = await sb.functions.invoke("profil-communes", { body: { action: "departement", code } });
  if (error) throw new Error(await messageErreurFonction(error));
  const d = (data ?? {}) as { communes?: number; avec_rp?: number };
  if (!d.communes) throw new Error("aucune commune renvoyée par geo.api.gouv.fr");
  if (!d.avec_rp) throw new Error("recensement INSEE vide pour ce département");
  return d.communes;
}

/**
 * Le calcul global : charge les départements (tous, ou seulement ceux qui manquent), un par un, puis
 * réessaie une fois ceux en erreur après une pause (quota de l'API INSEE). Renvoie ceux qui restent en erreur.
 */
export async function chargerFrance(
  suivre: (fait: number, total: number, nom: string, erreurs: { code: string; message: string }[]) => void,
  seulementManquants: boolean,
): Promise<{ code: string; message: string }[]> {
  // « Chargé » : des communes ET le recensement (un passage interrompu ne compte pas).
  const charges = seulementManquants ? await departementsCommunes() : new Map();
  const codes = Object.keys(DEPARTEMENTS).filter((d) => !(charges.get(d)?.communes > 0 && charges.get(d)?.avec_rp > 0));
  let erreurs: { code: string; message: string }[] = [];
  const passe = async (liste: string[], total: number, decalage: number) => {
    const out: { code: string; message: string }[] = [];
    for (const [i, d] of liste.entries()) {
      suivre(decalage + i, total, DEPARTEMENTS[d], out);
      try {
        await chargerCommunes(d);
      } catch (e) {
        out.push({ code: d, message: (e as Error).message });
      }
    }
    return out;
  };
  erreurs = await passe(codes, codes.length, 0);
  if (erreurs.length) {
    suivre(codes.length, codes.length + erreurs.length, "pause d'une minute avant de réessayer", erreurs);
    await new Promise((r) => setTimeout(r, 60_000));
    erreurs = await passe(erreurs.map((e) => e.code), codes.length + erreurs.length, codes.length);
  }
  suivre(1, 1, "", erreurs);
  if (codes.length) memoire = null;
  return erreurs;
}

let memoire: Promise<Commune[]> | null = null;

/** Toutes les communes chargées (en mémoire pour la session ; `forcer` relit la base). */
export function toutesLesCommunes(forcer = false): Promise<Commune[]> {
  if (!memoire || forcer) {
    memoire = lire().catch((e) => {
      memoire = null;
      throw e;
    });
  }
  return memoire;
}

async function lire(): Promise<Commune[]> {
  const colonnes =
    "code, nom, departement, lat, lng, population, surface_ha, pop15, agriculteurs, artisans, cadres, intermediaires, employes, ouvriers, retraites, autres_inactifs, revenu_median, contour";
  const pages = async (de: number) => {
    const { data, error } = await sb.from("admin_communes_profil").select(colonnes).order("code").range(de, de + 999);
    if (error) throw new Error(manque(error.message) ? MIGRATION : error.message);
    return data ?? [];
  };
  const out: Commune[] = [];
  // Pages lues 6 à la fois (environ 35 000 communes).
  for (let de = 0; de < 60_000; de += 6000) {
    const lots = await Promise.all([0, 1, 2, 3, 4, 5].map((k) => pages(de + k * 1000)));
    for (const lot of lots) for (const r of lot as any[]) out.push(versCommune(r));
    if (lots.some((l) => l.length < 1000)) break;
  }
  return out;
}

const n = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : null);

function versCommune(r: any): Commune {
  return {
    code: r.code,
    nom: r.nom,
    dep: r.departement,
    lat: n(r.lat),
    lng: n(r.lng),
    population: n(r.population),
    surfaceHa: n(r.surface_ha),
    pop15: n(r.pop15),
    pcs: {
      agriculteurs: n(r.agriculteurs),
      artisans: n(r.artisans),
      cadres: n(r.cadres),
      intermediaires: n(r.intermediaires),
      employes: n(r.employes),
      ouvriers: n(r.ouvriers),
      retraites: n(r.retraites),
      autres: n(r.autres_inactifs),
    },
    revenu: n(r.revenu_median),
    anneaux: decoderContour(r.contour),
  };
}

export interface Departement {
  code: string;
  nom: string;
  anneaux: Commune["anneaux"];
}

const CLE_DEPARTEMENTS = "avisdoc.contours-departements.v1";

/** Contours des départements (fond de carte) : gardés dans le navigateur. */
export async function contoursDepartements(): Promise<Departement[]> {
  let brut: { code: string; nom: string; contour: string | null }[] | null = null;
  try {
    brut = JSON.parse(localStorage.getItem(CLE_DEPARTEMENTS) ?? "null");
  } catch {
    brut = null;
  }
  if (!brut?.length) {
    const { data, error } = await sb.functions.invoke("profil-communes", { body: { action: "departements" } });
    if (error) throw new Error(await messageErreurFonction(error));
    brut = (data as { departements?: typeof brut })?.departements ?? [];
    try {
      if (brut.length) localStorage.setItem(CLE_DEPARTEMENTS, JSON.stringify(brut));
    } catch {
      /* stockage plein : relu la prochaine fois */
    }
  }
  return brut.map((d) => ({ code: d.code, nom: d.nom, anneaux: decoderContour(d.contour) }));
}
