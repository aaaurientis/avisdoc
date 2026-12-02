// Requérants › vue Carte : un point par requérant localisé (adresse d'exercice), coloré
// selon son état. Les requérants avec une adresse mais sans coordonnées sont géocodés à la
// volée (API Adresse, BAN) et mis en cache sur l'inscription (reqRepo.enregistrerGeo).

/* eslint-disable @typescript-eslint/no-explicit-any */

import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Loader2, MapPin } from "lucide-react";
import type { ReqEtat, ReqInscription } from "../../req/types";
import { ETAT_LABEL } from "../../req/types";
import { reqRepo } from "../../req/reqRepo";
import { fetchMapsKey, loadGoogleMaps } from "../../lib/googleMaps";

const GROUPES: { label: string; couleur: string; etats: ReqEtat[] }[] = [
  { label: "Actif", couleur: "#059669", etats: ["active"] },
  { label: "Inscription en cours", couleur: "#0CA6DF", etats: ["invitee", "identite_a_controler", "identite_verifiee", "pieces_a_valider", "a_completer", "pret_a_signer", "contrat_envoye"] },
  { label: "Suspendu", couleur: "#EC7735", etats: ["suspendue"] },
  { label: "Clôturé", couleur: "#94a3b8", etats: ["refusee", "resiliee", "abandonnee"] },
];
const couleurDe = (e: ReqEtat) => GROUPES.find((g) => g.etats.includes(e))?.couleur ?? "#94a3b8";

const echapper = (t: string) => t.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

async function geocoder(q: string): Promise<{ lat: number; lng: number } | null> {
  try {
    const res = await fetch(`https://api-adresse.data.gouv.fr/search/?limit=1&q=${encodeURIComponent(q)}`);
    if (!res.ok) return null;
    const c = (await res.json())?.features?.[0]?.geometry?.coordinates;
    return Array.isArray(c) && c.length === 2 ? { lat: c[1], lng: c[0] } : null;
  } catch {
    return null;
  }
}

export default function RequerantsCarte({ items }: { items: ReqInscription[] }) {
  const navigate = useNavigate();
  const divRef = useRef<HTMLDivElement>(null);
  const carteRef = useRef<any>(null);
  const infoRef = useRef<any>(null);
  const marqueursRef = useRef<any[]>([]);
  const [etat, setEtat] = useState<"chargement" | "prete" | "sans-cle" | "erreur">("chargement");
  const [coords, setCoords] = useState<Record<string, { lat: number; lng: number }>>({});

  // Coordonnées connues + géocodage des adresses non localisées (une fois).
  useEffect(() => {
    const connues: Record<string, { lat: number; lng: number }> = {};
    for (const i of items) if (i.lat != null && i.lng != null) connues[i.id] = { lat: i.lat, lng: i.lng };
    setCoords(connues);
    let vivant = true;
    (async () => {
      for (const i of items.filter((x) => x.lat == null && (x.adresse || x.ville || x.codePostal))) {
        const q = [i.adresse, i.codePostal, i.ville].filter(Boolean).join(" ");
        const c = await geocoder(q);
        if (!vivant) return;
        if (!c) continue;
        setCoords((x) => ({ ...x, [i.id]: c }));
        void reqRepo.enregistrerGeo(i.id, { ...c, adresse: i.adresse ?? undefined, codePostal: i.codePostal ?? undefined, ville: i.ville ?? undefined }).catch(() => undefined);
      }
    })();
    return () => {
      vivant = false;
    };
  }, [items]);

  useEffect(() => {
    let annule = false;
    fetchMapsKey()
      .then((cle) => loadGoogleMaps(cle))
      .then((google) => {
        if (annule || !divRef.current) return;
        carteRef.current = new google.maps.Map(divRef.current, {
          center: { lat: 46.6, lng: 2.45 },
          zoom: 6,
          mapTypeControl: false,
          streetViewControl: false,
        });
        infoRef.current = new google.maps.InfoWindow();
        setEtat("prete");
      })
      .catch((e) => !annule && setEtat(e?.message === "missing-key" ? "sans-cle" : "erreur"));
    return () => {
      annule = true;
    };
  }, []);

  useEffect(() => {
    if (etat !== "prete") return;
    const google = (window as any).google;
    const carte = carteRef.current;
    marqueursRef.current.forEach((m) => m.setMap(null));
    marqueursRef.current = [];
    const cadre = new google.maps.LatLngBounds();
    for (const i of items) {
      const c = coords[i.id];
      if (!c) continue;
      const m = new google.maps.Marker({
        map: carte,
        position: c,
        title: `${i.prenom} ${i.nom} · ${ETAT_LABEL[i.etat]}`,
        icon: { path: google.maps.SymbolPath.CIRCLE, scale: 9, fillColor: couleurDe(i.etat), fillOpacity: 0.9, strokeColor: "#ffffff", strokeWeight: 2 },
      });
      m.addListener("click", () => {
        const el = document.createElement("div");
        el.style.cssText = "font-family:Inter,system-ui,sans-serif;font-size:12.5px;color:#142A33";
        el.innerHTML = `<div style="font-weight:700;font-size:13.5px">${echapper(`${i.prenom} ${i.nom}`)}</div>
          <div style="color:#5C6A6E">${echapper(ETAT_LABEL[i.etat])}${i.ville ? ` · ${echapper(i.ville)}` : ""}</div>`;
        const lien = document.createElement("button");
        lien.textContent = "Ouvrir la fiche →";
        lien.style.cssText = "margin-top:6px;font-weight:700;color:#0CA6DF;background:none;border:0;padding:0;cursor:pointer";
        lien.onclick = () => navigate(`/infirmieres/${i.id}`);
        el.appendChild(lien);
        infoRef.current.setContent(el);
        infoRef.current.open({ map: carte, anchor: m });
      });
      marqueursRef.current.push(m);
      cadre.extend(c);
    }
    if (!cadre.isEmpty()) {
      carte.fitBounds(cadre, 48);
      google.maps.event.addListenerOnce(carte, "idle", () => (carte.getZoom() ?? 6) > 11 && carte.setZoom(11));
    }
  }, [etat, items, coords, navigate]);

  const sansPosition = items.filter((i) => !coords[i.id]);

  return (
    <div>
      <div className="flex flex-wrap items-center gap-4 border-b border-border px-5 py-3 text-[12.5px] text-muted-foreground">
        {GROUPES.map((g) => (
          <span key={g.label} className="inline-flex items-center gap-1.5">
            <span className="size-3 rounded-full" style={{ background: g.couleur }} /> {g.label}
          </span>
        ))}
        <span className="ml-auto">{items.length - sansPosition.length} sur {items.length} localisé{items.length > 1 ? "s" : ""}</span>
      </div>
      <div className="relative h-[560px]">
        <div ref={divRef} className="absolute inset-0" />
        {etat !== "prete" && (
          <div className="absolute inset-0 flex items-center justify-center bg-card text-sm text-muted-foreground">
            {etat === "chargement" ? (
              <span className="flex items-center gap-2"><Loader2 className="size-4 animate-spin" /> Chargement de la carte…</span>
            ) : etat === "sans-cle" ? (
              "Carte indisponible : la clé Google Maps n'est pas configurée."
            ) : (
              "La carte n'a pas pu être chargée."
            )}
          </div>
        )}
      </div>
      {sansPosition.length > 0 && (
        <div className="border-t border-border px-5 py-3 text-[12.5px] text-muted-foreground">
          <MapPin className="mr-1 inline size-3.5" />
          Sans adresse d'exercice connue : {sansPosition.map((i) => `${i.prenom} ${i.nom}`).join(", ")}.
        </div>
      )}
    </div>
  );
}
