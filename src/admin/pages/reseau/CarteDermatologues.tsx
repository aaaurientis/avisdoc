// Professionnels de Santé › Carte des dermatologues : tous les dermatologues de France (fichier RPPS,
// spécialité SM15, géolocalisé ; migration 0106), un point par lieu d'exercice.
// Couleur : accord du réseau d'aval (vert), autre état du réseau d'aval (bleu), hors réseau (marine).
// Un clic ouvre la bulle : nom, adresse, téléphone, état dans le réseau d'aval (lien vers la fiche).

/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useMemo, useRef, useState } from "react";
import { Loader2, MapPinned, RefreshCw } from "lucide-react";
import { Card, PageHeader } from "../../components/ui";
import { cn } from "@/lib/utils";
import { fetchMapsKey, loadGoogleMaps } from "../../lib/googleMaps";
import { supabaseAdmin as sb } from "../../data/supabaseAdmin";
import { departementsCharges, mettreAJourFrance, NB_DEPARTEMENTS, tousLesLieux, type LieuDermato } from "../../data/rppsDermatosRepo";
import { ETAT_PRATICIEN_LABEL, type EtatPraticien } from "../../reseau/libelles";
import { DEPARTEMENTS } from "../../../../supabase/functions/_shared/reseau-rpps";

type Filtre = "tous" | "reseau" | "accord";
const COULEUR = { accord: "#059669", reseau: "#0CA6DF", hors: "#142A33" };

const echapper = (t: string) => t.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

async function reseauParRpps(): Promise<Map<string, { id: string; etat: EtatPraticien; departement: string }>> {
  const m = new Map<string, { id: string; etat: EtatPraticien; departement: string }>();
  for (let de = 0; de < 50_000; de += 1000) {
    const { data, error } = await sb.from("admin_reseau_praticiens").select("id, rpps, etat, admin_reseau_lieux(departement)").eq("population", "DERM").order("id").range(de, de + 999);
    if (error || !data) break;
    for (const p of data as any[]) m.set(p.rpps, { id: p.id, etat: p.etat, departement: p.admin_reseau_lieux?.[0]?.departement ?? "" });
    if (data.length < 1000) break;
  }
  return m;
}

export default function CarteDermatologues() {
  const [lieux, setLieux] = useState<LieuDermato[] | null>(null);
  const [reseau, setReseau] = useState<Map<string, { id: string; etat: EtatPraticien; departement: string }>>(new Map());
  const [deps, setDeps] = useState<Map<string, { dermatologues: number; maj_le: string; extrait_le: string | null }>>(new Map());
  const [erreur, setErreur] = useState<string | null>(null);
  const [filtre, setFiltre] = useState<Filtre>("tous");
  const [departement, setDepartement] = useState("");
  const [maj, setMaj] = useState<string | null>(null);
  const carte = useRef<HTMLDivElement>(null);
  const mapRef = useRef<any>(null);
  const [carteErreur, setCarteErreur] = useState(false);

  const charger = async () => {
    setErreur(null);
    try {
      const [l, r, d] = await Promise.all([tousLesLieux(), reseauParRpps(), departementsCharges()]);
      setLieux(l);
      setReseau(r);
      setDeps(d);
    } catch (e) {
      setErreur((e as Error).message);
      setLieux([]);
    }
  };
  useEffect(() => {
    void charger();
  }, []);

  const mettreAJour = async (seulementManquants: boolean) => {
    const erreurs = await mettreAJourFrance(setMaj, seulementManquants);
    setMaj(erreurs ? `Terminé, ${erreurs} département(s) en erreur : relancez pour les reprendre.` : "Fichier RPPS à jour.");
    await charger();
  };

  const statut = (rpps: string): keyof typeof COULEUR => {
    const r = reseau.get(rpps);
    return r ? (r.etat === "accord" ? "accord" : "reseau") : "hors";
  };

  const visibles = useMemo(
    () => (lieux ?? []).filter((l) => l.lat != null && l.lng != null && (!departement || l.departement === departement)
      && (filtre === "tous" || (filtre === "reseau" ? statut(l.rpps) !== "hors" : statut(l.rpps) === "accord"))),
    [lieux, reseau, filtre, departement], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const nbDermatos = useMemo(() => new Set((lieux ?? []).map((l) => l.rpps)).size, [lieux]);
  const nbVisibles = useMemo(() => new Set(visibles.map((l) => l.rpps)).size, [visibles]);
  const nbReseau = useMemo(() => new Set((lieux ?? []).map((l) => l.rpps).filter((r) => reseau.has(r))).size, [lieux, reseau]);
  const sansPosition = (lieux ?? []).filter((l) => l.lat == null).length;

  // Carte : couche de données (rapide pour plusieurs milliers de points).
  useEffect(() => {
    if (!lieux || !carte.current) return;
    let annule = false;
    void (async () => {
      try {
        const google = await loadGoogleMaps(await fetchMapsKey());
        if (annule || !carte.current) return;
        const map = mapRef.current ?? new google.maps.Map(carte.current, {
          center: { lat: 46.6, lng: 2.4 }, zoom: 6, mapTypeControl: false, streetViewControl: false,
        });
        mapRef.current = map;
        map.data.forEach((f: any) => map.data.remove(f));
        const bornes = new google.maps.LatLngBounds();
        for (const [i, l] of visibles.entries()) {
          map.data.add({ geometry: new google.maps.Data.Point({ lat: l.lat, lng: l.lng }), properties: { i, s: statut(l.rpps) } });
          bornes.extend({ lat: l.lat!, lng: l.lng! });
        }
        map.data.setStyle((f: any) => {
          const s = f.getProperty("s") as keyof typeof COULEUR;
          return {
            icon: {
              path: google.maps.SymbolPath.CIRCLE, scale: s === "hors" ? 3.5 : 5,
              fillColor: COULEUR[s], fillOpacity: s === "hors" ? 0.55 : 0.95, strokeColor: "#fff", strokeWeight: s === "hors" ? 0.5 : 1,
            },
            zIndex: s === "accord" ? 3 : s === "reseau" ? 2 : 1,
          };
        });
        if (departement && visibles.length) map.fitBounds(bornes, 40);
        else if (!departement) {
          map.setCenter({ lat: 46.6, lng: 2.4 });
          map.setZoom(6);
        }
        const bulle = new google.maps.InfoWindow();
        google.maps.event.clearListeners(map.data, "click");
        map.data.addListener("click", (e: any) => {
          const l = visibles[e.feature.getProperty("i")];
          if (!l) return;
          const r = reseau.get(l.rpps);
          const autres = (lieux ?? []).filter((x) => x.rpps === l.rpps && x !== l).length;
          bulle.setContent(
            `<div style="font:12px/1.45 sans-serif;max-width:260px"><b>${echapper([l.civilite, l.prenom, l.nom].filter(Boolean).join(" "))}</b><br>` +
            `${echapper([l.raison_sociale, l.adresse, [l.code_postal, l.commune].filter(Boolean).join(" ")].filter(Boolean).join(", "))}` +
            (l.telephone ? `<br>${echapper(l.telephone)}` : "") +
            (l.mode_exercice ? `<br><span style="color:#5C6A6E">${echapper(l.mode_exercice)}</span>` : "") +
            (autres ? `<br><span style="color:#5C6A6E">+ ${autres} autre(s) lieu(x) d'exercice</span>` : "") +
            `<br><span style="color:#5C6A6E">RPPS ${l.rpps}</span>` +
            (r ? `<br><a href="#/reseau-aval/${encodeURIComponent(r.departement || l.departement)}?praticien=${r.id}">Réseau d'aval · ${echapper(ETAT_PRATICIEN_LABEL[r.etat] ?? r.etat)}</a>` : "") +
            `</div>`,
          );
          bulle.setPosition(e.latLng);
          bulle.open({ map });
        });
      } catch {
        if (!annule) setCarteErreur(true);
      }
    })();
    return () => {
      annule = true;
    };
  }, [visibles]); // eslint-disable-line react-hooks/exhaustive-deps

  const enCours = !!maj?.endsWith("…");
  const extrait = [...deps.values()].map((d) => d.extrait_le).filter(Boolean).sort().pop();

  return (
    <div>
      <PageHeader
        title="Carte des dermatologues"
        subtitle={
          lieux
            ? `${nbDermatos.toLocaleString("fr-FR")} dermatologues · ${deps.size}/${NB_DEPARTEMENTS} départements chargés · ${nbReseau.toLocaleString("fr-FR")} dans le réseau d'aval${extrait ? ` · extraction RPPS du ${new Date(extrait).toLocaleDateString("fr-FR")}` : ""}`
            : "Chargement du fichier RPPS…"
        }
      />
      {erreur && <p className="mb-4 rounded-xl bg-amber-50 px-4 py-3 text-[13px] text-amber-800">{erreur}</p>}

      <div className="mb-4 flex flex-wrap items-center gap-2">
        {([["tous", "Tous"], ["reseau", "Dans le réseau d'aval"], ["accord", "Accord"]] as const).map(([v, l]) => (
          <button key={v} type="button" onClick={() => setFiltre(v)}
            className={cn("rounded-full border px-3.5 py-1.5 text-[12.5px] font-semibold", filtre === v ? "border-avisdoc-ink bg-avisdoc-ink text-white" : "border-border bg-card text-muted-foreground hover:text-avisdoc-ink")}>
            {l}
          </button>
        ))}
        <select value={departement} onChange={(e) => setDepartement(e.target.value)}
          className="rounded-full border border-border bg-card px-3 py-1.5 text-[12.5px] text-avisdoc-ink outline-none focus:border-avisdoc-teal">
          <option value="">Toute la France</option>
          {Object.entries(DEPARTEMENTS).map(([c, n]) => (
            <option key={c} value={c}>{c} · {n}{deps.has(c) ? "" : " (non chargé)"}</option>
          ))}
        </select>
        <span className="text-[12.5px] text-muted-foreground">{nbVisibles.toLocaleString("fr-FR")} affiché{nbVisibles > 1 ? "s" : ""}</span>
        <div className="ml-auto flex flex-wrap gap-2">
          {deps.size < NB_DEPARTEMENTS && (
            <button type="button" disabled={enCours} onClick={() => void mettreAJour(true)}
              className="inline-flex items-center gap-1.5 rounded-full bg-avisdoc-teal px-4 py-1.5 text-[12.5px] font-bold text-white hover:brightness-95 disabled:opacity-60">
              <MapPinned className="size-4" /> Charger les départements manquants ({NB_DEPARTEMENTS - deps.size})
            </button>
          )}
          <button type="button" disabled={enCours} onClick={() => void mettreAJour(false)}
            title="Relit l'extraction RPPS de tous les départements (une quinzaine de minutes)"
            className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-4 py-1.5 text-[12.5px] font-semibold text-avisdoc-ink hover:border-avisdoc-ink disabled:opacity-60">
            <RefreshCw className={cn("size-4", enCours && "animate-spin")} /> Tout mettre à jour
          </button>
        </div>
      </div>
      {maj && <p className="mb-3 text-[12.5px] text-muted-foreground">{maj}</p>}

      <Card className="overflow-hidden p-0">
        {carteErreur ? (
          <p className="p-6 text-[13px] text-muted-foreground">Carte indisponible (clé Google Maps).</p>
        ) : (
          <div className="relative">
            <div ref={carte} className="h-[70vh] min-h-[480px] w-full bg-muted" />
            {!lieux && (
              <div className="absolute inset-0 flex items-center justify-center gap-2 bg-card/70 text-[13px] text-muted-foreground">
                <Loader2 className="size-4 animate-spin" /> Chargement des dermatologues…
              </div>
            )}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-4 border-t border-border px-4 py-2.5 text-[12px] text-muted-foreground">
          {([["accord", "Accord (réseau d'aval)"], ["reseau", "Dans le réseau d'aval"], ["hors", "Hors réseau"]] as const).map(([s, l]) => (
            <span key={s} className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-full" style={{ background: COULEUR[s] }} /> {l}</span>
          ))}
          {sansPosition > 0 && <span className="ml-auto">{sansPosition.toLocaleString("fr-FR")} lieu(x) sans position (adresse non trouvée)</span>}
        </div>
      </Card>
    </div>
  );
}
