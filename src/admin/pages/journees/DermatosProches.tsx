// Journée › Dermatologues à proximité : les 5 dermatologues les plus proches du lieu de la journée
// (tous les dermatologues du fichier RPPS, pas seulement le réseau d'aval), le temps de trajet en
// voiture, et une carte (la journée + les dermatologues).
//
//   - Lieu de la journée : adresse de la fiche logistique si elle existe, sinon le lieu de l'extraction,
//     localisé par l'API Adresse (BAN).
//   - Dermatologues : admin_rpps_dermatologues (extraction RPPS, spécialité SM15, géolocalisée ; migration
//     0106). Les départements autour du lieu sont chargés à la demande (Edge Function rpps-dermatologues).
//     Un praticien = son lieu d'exercice le plus proche. Son état dans le réseau d'aval est indiqué.
//   - Trajet : API Routes de Google (computeRouteMatrix, voiture). Si elle n'est pas activée sur la clé,
//     estimation à partir de la distance à vol d'oiseau (signalée comme telle).
// Résultat gardé dans le navigateur (par journée et par lieu) pour ne pas tout recalculer.

/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Car, Loader2, MapPin } from "lucide-react";
import { cn } from "@/lib/utils";
import { supabaseAdmin as sb } from "../../data/supabaseAdmin";
import { chargerDepartement, departementsCharges, mettreAJourFrance } from "../../data/rppsDermatosRepo";
import { DEPARTEMENTS } from "../../../../supabase/functions/_shared/reseau-rpps";
import { fetchMapsKey, loadGoogleMaps } from "../../lib/googleMaps";
import { localiserLieu } from "../../lib/geo";
import type { JourneeDepistage } from "../../lib/journees";
import { ETAT_PRATICIEN_BADGE, ETAT_PRATICIEN_LABEL, type EtatPraticien } from "../../reseau/libelles";

const NOMBRE = 5;
const COULEUR_JOURNEE = "#EC7735";
const COULEUR_DERMATO = "#142A33";

type Point = { lat: number; lng: number };

export interface DermatoProche {
  /** RPPS. */
  id: string;
  nom: string;
  /** Dans le réseau d'aval : sa fiche et son état ; sinon null. */
  reseau: { id: string; etat: EtatPraticien } | null;
  departement: string;
  adresse: string;
  lat: number;
  lng: number;
  /** Vol d'oiseau, km. */
  km: number;
  /** Trajet en voiture (Google), ou estimation. */
  trajetKm: number | null;
  trajetMin: number | null;
  estime: boolean;
}

/** Distance à vol d'oiseau (km). */
export function haversine(a: Point, b: Point): number {
  const r = (d: number) => (d * Math.PI) / 180;
  const dLat = r(b.lat - a.lat);
  const dLng = r(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/** Estimation sans Google : route ≈ 1,3 × vol d'oiseau, à 60 km/h de moyenne. */
export const estimerTrajet = (km: number) => ({ trajetKm: km * 1.3, trajetMin: ((km * 1.3) / 60) * 60 });

/** Les N praticiens les plus proches (un praticien = son lieu le plus proche). */
export function plusProches(origine: Point, lieux: { praticienId: string; lat: number; lng: number }[], n = NOMBRE) {
  const meilleur = new Map<string, { lat: number; lng: number; km: number; i: number }>();
  lieux.forEach((l, i) => {
    const km = haversine(origine, l);
    const m = meilleur.get(l.praticienId);
    if (!m || km < m.km) meilleur.set(l.praticienId, { lat: l.lat, lng: l.lng, km, i });
  });
  return [...meilleur.entries()].sort((a, b) => a[1].km - b[1].km).slice(0, n).map(([id, v]) => ({ id, ...v }));
}

async function lieuxAutour(p: Point, rayonDeg: number) {
  const { data, error } = await sb
    .from("admin_rpps_dermatologues")
    .select("rpps, departement, civilite, nom, prenom, raison_sociale, adresse, code_postal, commune, lat, lng")
    .gte("lat", p.lat - rayonDeg)
    .lte("lat", p.lat + rayonDeg)
    .gte("lng", p.lng - rayonDeg * 1.5)
    .lte("lng", p.lng + rayonDeg * 1.5)
    .limit(5000);
  if (error) throw new Error(/relation|does not exist|schema cache/i.test(error.message) ? "Migration 0106 (fichier RPPS des dermatologues) à exécuter." : error.message);
  return (data ?? []) as any[];
}

/** Départements autour d'un point (le sien et ceux à ~40 km), par géocodage inverse (BAN). */
async function departementsAutour(p: Point): Promise<string[]> {
  const points = [p, ...Array.from({ length: 8 }, (_, i) => {
    const a = (i * Math.PI) / 4;
    return { lat: p.lat + 0.36 * Math.cos(a), lng: p.lng + (0.36 * Math.sin(a)) / Math.cos((p.lat * Math.PI) / 180) };
  })];
  const deps = await Promise.all(points.map(async (q) => {
    try {
      const r = await fetch(`https://api-adresse.data.gouv.fr/reverse/?lon=${q.lng}&lat=${q.lat}&limit=1`);
      const ctx = String((await r.json())?.features?.[0]?.properties?.context ?? "");
      return ctx.split(",")[0].trim();
    } catch {
      return "";
    }
  }));
  return [...new Set(deps.filter((d) => d in DEPARTEMENTS))];
}

type Trajet = { km: number; min: number } | null;

/**
 * Trajets en voiture par l'API Routes de Google (computeRouteMatrix) : d'abord par la bibliothèque
 * « routes » de Maps JavaScript (RouteMatrix), sinon par l'API REST, avec la même clé.
 */
async function trajetsGoogle(origine: Point, dests: Point[]): Promise<Trajet[]> {
  if (!dests.length) return [];
  const cle = await fetchMapsKey();
  const google = await loadGoogleMaps(cle);
  const lib = await google.maps.importLibrary?.("routes").catch(() => null);
  if (lib?.RouteMatrix?.computeRouteMatrix) {
    try {
      const { matrix } = await lib.RouteMatrix.computeRouteMatrix({
        origins: [origine],
        destinations: dests,
        travelMode: "DRIVING",
        fields: ["distanceMeters", "durationMillis", "condition"],
      });
      const items: any[] = matrix?.rows?.[0]?.items ?? [];
      if (items.length) {
        return dests.map((_, i) => {
          const e = items[i];
          return e && e.condition !== "ROUTE_NOT_FOUND" && e.distanceMeters != null && e.durationMillis != null
            ? { km: e.distanceMeters / 1000, min: e.durationMillis / 60000 }
            : null;
        });
      }
    } catch (e) {
      console.warn("RouteMatrix (Maps JS) en erreur, essai par l'API REST Routes :", e);
    }
  }
  const pt = (p: Point) => ({ waypoint: { location: { latLng: { latitude: p.lat, longitude: p.lng } } } });
  const r = await fetch("https://routes.googleapis.com/distanceMatrix/v2:computeRouteMatrix", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": cle,
      "X-Goog-FieldMask": "originIndex,destinationIndex,distanceMeters,duration,condition",
    },
    body: JSON.stringify({ origins: [pt(origine)], destinations: dests.map(pt), travelMode: "DRIVE", routingPreference: "TRAFFIC_UNAWARE", languageCode: "fr-FR", units: "METRIC" }),
  });
  if (!r.ok) throw new Error(`API Routes : ${r.status} ${(await r.text()).slice(0, 200)}`);
  const elements: any[] = await r.json();
  const out: Trajet[] = dests.map(() => null);
  for (const e of Array.isArray(elements) ? elements : []) {
    if (e?.condition !== "ROUTE_EXISTS" || e.distanceMeters == null || !e.duration) continue;
    out[e.destinationIndex ?? 0] = { km: e.distanceMeters / 1000, min: parseFloat(String(e.duration)) / 60 };
  }
  return out;
}

// ── Résultats gardés par lieu (admin_lieux_dermatos, migration 0107) ────────────

export type ResultatLieu = { origine: Point; liste: DermatoProche[] };

/** Les dermatologues du plus rapide au plus lent à rejoindre en voiture (à défaut, à la distance). */
export const parTrajet = (liste: DermatoProche[]) =>
  [...liste].sort((a, b) => (a.trajetMin ?? Infinity) - (b.trajetMin ?? Infinity) || (a.trajetKm ?? a.km) - (b.trajetKm ?? b.km));

/** Le plus rapide à rejoindre : temps et distance par la route. */
const premierDe = (liste: DermatoProche[]) => {
  const p = parTrajet(liste)[0];
  return { premier_min: p?.trajetMin ?? null, premier_km: p ? p.trajetKm ?? p.km : null };
};

/** Clé d'un lieu : l'adresse sans accents, ponctuation ni casse. */
export const cleLieu = (adresse: string) =>
  adresse.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export interface LigneLieu {
  cle: string;
  adresse: string;
  premier_min: number | null;
  premier_km: number | null;
  moyenne_km: number | null;
  estime: boolean;
  calcule_le: string;
}

/** Tous les lieux déjà calculés (sans le détail). */
export async function lieuxCalcules(): Promise<Map<string, LigneLieu>> {
  const out = new Map<string, LigneLieu>();
  for (let de = 0; de < 20_000; de += 1000) {
    const { data, error } = await sb.from("admin_lieux_dermatos").select("cle, adresse, premier_min, premier_km, moyenne_km, estime, calcule_le, dermatos").order("cle").range(de, de + 999);
    if (error) {
      if (/relation|does not exist|schema cache/i.test(error.message)) throw new Error("Migration 0107 (accès aux dermatologues) à exécuter.");
      throw new Error(error.message);
    }
    // Le « plus proche » se relit dans le détail : avant le 02/12/2026, c'était le plus proche à vol
    // d'oiseau, pas le plus rapide par la route.
    for (const { dermatos, ...l } of (data ?? []) as (LigneLieu & { dermatos?: DermatoProche[] | null })[]) {
      out.set(l.cle, dermatos?.length ? { ...l, ...premierDe(dermatos) } : l);
    }
    if (!data || data.length < 1000) break;
  }
  return out;
}

// Résultats partagés entre la liste des journées, les statistiques et le bloc d'une journée.
let lieuxCache: Map<string, LigneLieu> | null = null;
let lieuxEnCours: Promise<void> | null = null;
let lieuxErreur: string | null = null;
const abonnesLieux = new Set<() => void>();
export function rechargerLieux(): Promise<void> {
  lieuxEnCours = lieuxCalcules()
    .then((m) => { lieuxCache = m; lieuxErreur = null; })
    .catch((e: Error) => { lieuxErreur = e.message; lieuxCache ??= new Map(); })
    .finally(() => abonnesLieux.forEach((f) => f()));
  return lieuxEnCours;
}
/** Lieux déjà calculés (chargés une fois, rafraîchis après chaque calcul). */
export function useLieuxDermatos(): { lieux: Map<string, LigneLieu> | null; erreur: string | null } {
  const [, maj] = useState(0);
  useEffect(() => {
    const f = () => maj((n) => n + 1);
    abonnesLieux.add(f);
    if (!lieuxCache && !lieuxEnCours) void rechargerLieux();
    return () => { abonnesLieux.delete(f); };
  }, []);
  return { lieux: lieuxCache, erreur: lieuxErreur };
}

async function lireLieu(adresse: string): Promise<ResultatLieu | null> {
  const { data } = await sb.from("admin_lieux_dermatos").select("lat, lng, dermatos").eq("cle", cleLieu(adresse)).maybeSingle();
  if (!data || data.lat == null) return null;
  return { origine: { lat: data.lat, lng: data.lng }, liste: parTrajet((data.dermatos ?? []) as DermatoProche[]) };
}

async function enregistrerLieu(adresse: string, r: ResultatLieu): Promise<void> {
  const premier = premierDe(r.liste);
  const routes = r.liste.map((d) => d.trajetKm ?? d.km);
  const { error } = await sb.from("admin_lieux_dermatos").upsert({
    cle: cleLieu(adresse), adresse, lat: r.origine.lat, lng: r.origine.lng, dermatos: r.liste,
    ...premier,
    moyenne_km: routes.length ? routes.reduce((s, x) => s + x, 0) / routes.length : null,
    estime: r.liste.some((d) => d.estime), calcule_le: new Date().toISOString(),
  });
  if (error) console.warn("Enregistrement de l'accès aux dermatologues impossible :", error.message);
  else if (lieuxCache) {
    lieuxCache = new Map(lieuxCache).set(cleLieu(adresse), {
      cle: cleLieu(adresse), adresse, ...premier,
      moyenne_km: routes.length ? routes.reduce((s, x) => s + x, 0) / routes.length : null,
      estime: r.liste.some((d) => d.estime), calcule_le: new Date().toISOString(),
    });
    abonnesLieux.forEach((f) => f());
  }
}

/** Calcule (5 plus proches + trajets) et enregistre le résultat d'un lieu. */
export async function calculerLieu(adresse: string, suivre: (m: string) => void = () => {}): Promise<ResultatLieu> {
  const r = await calculer(adresse, suivre);
  await enregistrerLieu(adresse, r);
  return r;
}

async function calculer(adresse: string, suivre: (m: string) => void): Promise<{ origine: Point; liste: DermatoProche[] }> {
  const loc = await localiserLieu(adresse);
  if (!loc) throw new Error(`Lieu introuvable : « ${adresse} ».`);
  const origine = { lat: loc.lat, lng: loc.lng };
  // Le fichier RPPS des départements autour du lieu, chargé s'il ne l'est pas encore.
  const charges = await departementsCharges();
  const manquants = [...new Set([loc.dep, ...(await departementsAutour(origine))])].filter((d) => d in DEPARTEMENTS && !charges.has(d));
  for (const [i, d] of manquants.entries()) {
    suivre(`Chargement du fichier RPPS : ${DEPARTEMENTS[d]} (${i + 1}/${manquants.length})…`);
    await chargerDepartement(d);
  }
  suivre("Recherche des dermatologues et des temps de trajet…");
  // Rayon élargi tant qu'il n'y a pas 5 dermatologues (≈ 55, 110, 220 km).
  let lignes: any[] = [];
  for (const rayon of [0.5, 1, 2]) {
    lignes = await lieuxAutour(origine, rayon);
    if (new Set(lignes.filter((l) => l.lat != null).map((l) => l.rpps)).size >= NOMBRE) break;
  }
  const lieux = lignes.filter((l) => typeof l.lat === "number" && typeof l.lng === "number").map((l) => ({ praticienId: l.rpps, lat: l.lat, lng: l.lng }));
  const proches = plusProches(origine, lieux);
  let trajets: Trajet[] = [];
  try {
    trajets = await trajetsGoogle(origine, proches);
  } catch (e) {
    console.warn("API Routes indisponible, temps de trajet estimés :", e);
  }
  // État dans le réseau d'aval (lecture réservée au droit « sante » : sinon, non affiché).
  const reseau = new Map<string, { id: string; etat: EtatPraticien }>();
  if (proches.length) {
    const { data } = await sb.from("admin_reseau_praticiens").select("id, rpps, etat").in("rpps", proches.map((p) => p.id));
    for (const x of (data ?? []) as any[]) reseau.set(x.rpps, { id: x.id, etat: x.etat });
  }
  const liste = proches.map((p, k) => {
    const l = lignes.find((x) => x.rpps === p.id && x.lat === p.lat && x.lng === p.lng) ?? lignes.find((x) => x.rpps === p.id);
    const t = trajets[k];
    const est = estimerTrajet(p.km);
    return {
      id: p.id,
      nom: [l.civilite, l.prenom, l.nom].filter(Boolean).join(" "),
      reseau: reseau.get(p.id) ?? null,
      departement: l.departement,
      adresse: [l.raison_sociale, l.adresse, [l.code_postal, l.commune].filter(Boolean).join(" ")].filter(Boolean).join(", "),
      lat: p.lat,
      lng: p.lng,
      km: p.km,
      trajetKm: t ? t.km : est.trajetKm,
      trajetMin: t ? t.min : est.trajetMin,
      estime: !t,
    } satisfies DermatoProche;
  });
  return { origine, liste: parTrajet(liste) };
}

export const duree = (min: number | null | undefined) => {
  if (min == null) return "—";
  const m = Math.round(min);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}`;
};

export function DermatosProches({ j, adresse }: { j: JourneeDepistage; adresse: string }) {
  const cle = cleLieu(adresse);
  const [etat, setEtat] = useState<ResultatLieu | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [charge, setCharge] = useState(false);
  const [etape, setEtape] = useState("");
  const [france, setFrance] = useState<string | null>(null);

  const chargerFrance = async () => {
    const erreurs = await mettreAJourFrance((m) => setFrance(m));
    setFrance(erreurs ? `Fichier RPPS mis à jour, ${erreurs} département(s) en erreur : relancez pour les reprendre.` : "Fichier RPPS mis à jour pour toute la France.");
  };

  const carte = useRef<HTMLDivElement>(null);
  const [carteErreur, setCarteErreur] = useState(false);

  const lancer = async (forcer = false) => {
    if (!adresse.trim()) {
      setErreur("Lieu de la journée non renseigné.");
      return;
    }
    if (!forcer && etat) return;
    setCharge(true);
    setErreur(null);
    try {
      // Déjà calculé pour ce lieu (même adresse) : relu, sauf « Recalculer ».
      const r = (!forcer && (await lireLieu(adresse))) || (await calculerLieu(adresse, setEtape));
      setEtat(r);
    } catch (e) {
      setErreur((e as Error).message || "Recherche impossible.");
    } finally {
      setCharge(false);
    }
  };

  useEffect(() => {
    void lancer();
  }, [cle]); // eslint-disable-line react-hooks/exhaustive-deps

  // Carte : la journée (orange) et les dermatologues numérotés.
  useEffect(() => {
    if (!etat || !carte.current) return;
    let annule = false;
    void (async () => {
      try {
        const google = await loadGoogleMaps(await fetchMapsKey());
        if (annule || !carte.current) return;
        const map = new google.maps.Map(carte.current, {
          center: etat.origine, zoom: 10, mapTypeControl: false, streetViewControl: false, fullscreenControl: true,
        });
        const bornes = new google.maps.LatLngBounds();
        bornes.extend(etat.origine);
        new google.maps.Marker({
          map, position: etat.origine, title: `Journée · ${adresse}`, zIndex: 10,
          icon: { path: google.maps.SymbolPath.CIRCLE, scale: 10, fillColor: COULEUR_JOURNEE, fillOpacity: 1, strokeColor: "#fff", strokeWeight: 2 },
        });
        const bulle = new google.maps.InfoWindow();
        etat.liste.forEach((d, i) => {
          bornes.extend(d);
          const m = new google.maps.Marker({
            map, position: d, title: d.nom,
            label: { text: String(i + 1), color: "#fff", fontSize: "11px", fontWeight: "700" },
            icon: { path: google.maps.SymbolPath.CIRCLE, scale: 11, fillColor: COULEUR_DERMATO, fillOpacity: 1, strokeColor: "#fff", strokeWeight: 2 },
          });
          m.addListener("click", () => {
            const div = document.createElement("div");
            div.style.cssText = "font:12px/1.4 sans-serif;max-width:240px";
            const b = document.createElement("b");
            b.textContent = `${i + 1}. ${d.nom}`;
            div.append(b, document.createElement("br"), d.adresse, document.createElement("br"), `${duree(d.trajetMin)} · ${Math.round(d.trajetKm ?? d.km)} km${d.estime ? " (estimé)" : ""}`);
            bulle.setContent(div);
            bulle.open({ map, anchor: m });
          });
        });
        if (etat.liste.length) map.fitBounds(bornes, 40);
      } catch {
        if (!annule) setCarteErreur(true);
      }
    })();
    return () => {
      annule = true;
    };
  }, [etat, adresse]);

  return (
    <div className="col-span-full mt-2 border-t border-border pt-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="text-[11px] font-semibold uppercase tracking-[0.05em] text-muted-foreground">
          Dermatologues à proximité <span className="normal-case tracking-normal">· les {NOMBRE} plus proches (fichier RPPS)</span>
        </div>
        <div className="flex items-center gap-3">
          <button type="button" onClick={() => void chargerFrance()} disabled={!!france?.endsWith("…")}
            title="Relit l'extraction RPPS (Annuaire Santé) de tous les départements : une quinzaine de minutes"
            className="text-[12px] font-semibold text-muted-foreground hover:text-avisdoc-ink hover:underline disabled:opacity-50">
            Mettre à jour le fichier RPPS (France)
          </button>
          {etat && (
            <button type="button" onClick={() => void lancer(true)} disabled={charge} className="text-[12px] font-semibold text-avisdoc-teal hover:underline disabled:opacity-50">
              Recalculer
            </button>
          )}
        </div>
      </div>
      {france && <p className="mb-2 text-[12px] text-muted-foreground">{france}</p>}
      {charge && (
        <p className="flex items-center gap-2 text-[12.5px] text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> {etape || "Localisation du lieu…"}
        </p>
      )}
      {erreur && <p className="text-[12.5px] text-amber-800">{erreur}</p>}
      {etat && !charge && (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className="min-w-0">
            <p className="mb-2 flex items-center gap-1.5 text-[12px] text-muted-foreground">
              <MapPin className="size-3.5" style={{ color: COULEUR_JOURNEE }} /> {adresse}
            </p>
            {!etat.liste.length ? (
              <p className="text-[12.5px] text-muted-foreground">Aucun dermatologue géolocalisé à moins de 220 km dans le fichier RPPS.</p>
            ) : (
              <table className="w-full border-collapse text-[12.5px]">
                <thead>
                  <tr className="border-b border-border text-left text-[11px] uppercase tracking-[0.05em] text-muted-foreground">
                    <th className="py-1.5 pr-2 font-semibold">#</th>
                    <th className="py-1.5 pr-2 font-semibold">Dermatologue</th>
                    <th className="py-1.5 pr-2 text-right font-semibold">Trajet</th>
                    <th className="py-1.5 text-right font-semibold">Distance</th>
                  </tr>
                </thead>
                <tbody>
                  {etat.liste.map((d, i) => (
                    <tr key={d.id} className="border-b border-border align-top last:border-b-0">
                      <td className="py-2 pr-2">
                        <span className="inline-flex size-5 items-center justify-center rounded-full text-[10.5px] font-bold text-white" style={{ background: COULEUR_DERMATO }}>{i + 1}</span>
                      </td>
                      <td className="min-w-0 py-2 pr-2">
                        {d.reseau ? (
                          <Link to={`/reseau-aval/${d.departement}?praticien=${d.reseau.id}`} className="font-semibold text-avisdoc-ink hover:underline">{d.nom}</Link>
                        ) : (
                          <span className="font-semibold text-avisdoc-ink">{d.nom}</span>
                        )}
                        {d.reseau && (
                          <span className={cn("ml-1.5 rounded-full px-1.5 py-0.5 text-[10.5px] font-semibold", ETAT_PRATICIEN_BADGE[d.reseau.etat] ?? "bg-muted text-muted-foreground")}>
                            Réseau · {ETAT_PRATICIEN_LABEL[d.reseau.etat] ?? d.reseau.etat}
                          </span>
                        )}
                        <span className="block text-[11.5px] text-muted-foreground">{d.adresse}</span>
                      </td>
                      <td className="whitespace-nowrap py-2 pr-2 text-right font-semibold text-avisdoc-ink">
                        <Car className="mr-1 inline size-3.5 text-muted-foreground" />
                        {d.estime ? "≈ " : ""}{duree(d.trajetMin)}
                      </td>
                      <td className="whitespace-nowrap py-2 text-right text-muted-foreground">{Math.round(d.trajetKm ?? d.km)} km</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {etat.liste.some((d) => d.estime) && (
              <p className="mt-1.5 text-[11px] text-muted-foreground">≈ : estimation (API Routes de Google indisponible sur la clé).</p>
            )}
          </div>
          {carteErreur ? (
            <p className="text-[12.5px] text-muted-foreground">Carte indisponible (clé Google Maps).</p>
          ) : (
            <div ref={carte} className="h-72 min-w-0 overflow-hidden rounded-xl border border-border bg-muted" />
          )}
        </div>
      )}
    </div>
  );
}
