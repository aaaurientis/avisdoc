// Journée › Dermatologues à proximité : les 5 dermatologues du réseau d'aval les plus proches du lieu
// de la journée, le temps de trajet en voiture, et une carte (la journée + les dermatologues).
//
//   - Lieu de la journée : adresse de la fiche logistique si elle existe, sinon le lieu de l'extraction,
//     localisé par l'API Adresse (BAN).
//   - Dermatologues : lieux d'exercice géolocalisés du réseau d'aval (admin_reseau_lieux.lat/lng),
//     population DERM, hors praticiens exclus ou sortis. Un praticien = son lieu le plus proche.
//   - Trajet : Google Distance Matrix (voiture). Si l'API n'est pas activée sur la clé, estimation à
//     partir de la distance à vol d'oiseau (signalée comme telle).
// Résultat gardé dans le navigateur (par journée et par lieu) pour ne pas tout recalculer.

/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Car, Loader2, MapPin } from "lucide-react";
import { cn } from "@/lib/utils";
import { supabaseAdmin as sb } from "../../data/supabaseAdmin";
import { fetchMapsKey, loadGoogleMaps } from "../../lib/googleMaps";
import { localiserLieu } from "../../lib/geo";
import type { JourneeDepistage } from "../../lib/journees";
import { ETAT_PRATICIEN_BADGE, ETAT_PRATICIEN_LABEL, type EtatPraticien } from "../../reseau/libelles";

const NOMBRE = 5;
const COULEUR_JOURNEE = "#EC7735";
const COULEUR_DERMATO = "#142A33";

type Point = { lat: number; lng: number };

export interface DermatoProche {
  id: string;
  nom: string;
  etat: EtatPraticien;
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
    .from("admin_reseau_lieux")
    .select("praticien_id, departement, adresse, code_postal, commune, raison_sociale, lat, lng, admin_reseau_praticiens!inner(id, civilite, nom, prenom, population, etat)")
    .eq("admin_reseau_praticiens.population", "DERM")
    .not("admin_reseau_praticiens.etat", "in", "(exclu,sorti)")
    .gte("lat", p.lat - rayonDeg)
    .lte("lat", p.lat + rayonDeg)
    .gte("lng", p.lng - rayonDeg * 1.5)
    .lte("lng", p.lng + rayonDeg * 1.5)
    .limit(2000);
  if (error) throw new Error(error.message);
  return (data ?? []) as any[];
}

async function trajetsGoogle(origine: Point, dests: Point[]): Promise<({ km: number; min: number } | null)[]> {
  const google = await loadGoogleMaps(await fetchMapsKey());
  const lib = await google.maps.importLibrary?.("routes");
  const Service = lib?.DistanceMatrixService ?? google.maps.DistanceMatrixService;
  const r = await new Service().getDistanceMatrix({
    origins: [origine],
    destinations: dests,
    travelMode: "DRIVING",
    unitSystem: google.maps.UnitSystem?.METRIC ?? 0,
  });
  return (r?.rows?.[0]?.elements ?? []).map((e: any) =>
    e?.status === "OK" ? { km: e.distance.value / 1000, min: e.duration.value / 60 } : null,
  );
}

const CLE_CACHE = "avisdoc.journees.dermatos.v1";
function lireCache(): Record<string, { origine: Point; liste: DermatoProche[] }> {
  try {
    return JSON.parse(localStorage.getItem(CLE_CACHE) ?? "{}");
  } catch {
    return {};
  }
}
function ecrireCache(cle: string, v: { origine: Point; liste: DermatoProche[] }) {
  try {
    const c = lireCache();
    c[cle] = v;
    const cles = Object.keys(c);
    for (const k of cles.slice(0, Math.max(0, cles.length - 200))) delete c[k];
    localStorage.setItem(CLE_CACHE, JSON.stringify(c));
  } catch {
    /* stockage indisponible */
  }
}

async function calculer(adresse: string): Promise<{ origine: Point; liste: DermatoProche[] }> {
  const loc = await localiserLieu(adresse);
  if (!loc) throw new Error(`Lieu introuvable : « ${adresse} ».`);
  const origine = { lat: loc.lat, lng: loc.lng };
  // Rayon élargi tant qu'il n'y a pas 5 dermatologues (≈ 55, 110, 220 km).
  let lignes: any[] = [];
  for (const rayon of [0.5, 1, 2]) {
    lignes = await lieuxAutour(origine, rayon);
    if (new Set(lignes.map((l) => l.praticien_id)).size >= NOMBRE) break;
  }
  const lieux = lignes.filter((l) => typeof l.lat === "number" && typeof l.lng === "number").map((l) => ({ praticienId: l.praticien_id, lat: l.lat, lng: l.lng }));
  const proches = plusProches(origine, lieux);
  let trajets: ({ km: number; min: number } | null)[] = [];
  try {
    trajets = await trajetsGoogle(origine, proches);
  } catch (e) {
    console.warn("Distance Matrix indisponible, temps de trajet estimés :", e);
  }
  const liste = proches.map((p, k) => {
    const l = lignes.filter((x) => x.praticien_id === p.id && x.lat === p.lat && x.lng === p.lng)[0] ?? lignes.find((x) => x.praticien_id === p.id);
    const pr = l.admin_reseau_praticiens;
    const t = trajets[k];
    const est = estimerTrajet(p.km);
    return {
      id: p.id,
      nom: [pr.civilite, pr.prenom, pr.nom].filter(Boolean).join(" "),
      etat: pr.etat,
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
  return { origine, liste };
}

const duree = (min: number | null) => {
  if (min === null) return "—";
  const m = Math.round(min);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}`;
};

export function DermatosProches({ j, adresse }: { j: JourneeDepistage; adresse: string }) {
  const cle = `${j.date}|${adresse.trim().toLowerCase()}`;
  const [etat, setEtat] = useState<{ origine: Point; liste: DermatoProche[] } | null>(() => lireCache()[cle] ?? null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [charge, setCharge] = useState(false);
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
      const r = await calculer(adresse);
      setEtat(r);
      ecrireCache(cle, r);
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
          Dermatologues à proximité <span className="normal-case tracking-normal">· les {NOMBRE} plus proches du réseau d'aval</span>
        </div>
        {etat && (
          <button type="button" onClick={() => void lancer(true)} disabled={charge} className="text-[12px] font-semibold text-avisdoc-teal hover:underline disabled:opacity-50">
            Recalculer
          </button>
        )}
      </div>
      {charge && (
        <p className="flex items-center gap-2 text-[12.5px] text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Recherche des dermatologues et des temps de trajet…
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
              <p className="text-[12.5px] text-muted-foreground">Aucun dermatologue géolocalisé à moins de 220 km dans le réseau d'aval.</p>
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
                        <Link to={`/reseau-aval/${d.departement}?praticien=${d.id}`} className="font-semibold text-avisdoc-ink hover:underline">{d.nom}</Link>
                        <span className={cn("ml-1.5 rounded-full px-1.5 py-0.5 text-[10.5px] font-semibold", ETAT_PRATICIEN_BADGE[d.etat] ?? "bg-muted text-muted-foreground")}>
                          {ETAT_PRATICIEN_LABEL[d.etat] ?? d.etat}
                        </span>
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
              <p className="mt-1.5 text-[11px] text-muted-foreground">≈ : estimation (Google Distance Matrix indisponible sur la clé).</p>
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
