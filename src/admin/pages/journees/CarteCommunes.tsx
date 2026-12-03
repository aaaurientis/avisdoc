// Carte choroplèthe des communes de métropole (Statistiques › Zones à risque) : un canvas, sans fond
// de carte. Les communes sont regroupées par couleur (une seule forme par classe : rapide même avec
// 35 000 communes) ; un second canvas, hors écran, colore chaque commune d'une teinte unique pour
// savoir laquelle est sous la souris. Molette ou boutons : zoom ; glisser : déplacer.

import { useEffect, useMemo, useRef, useState } from "react";
import { Minus, Plus, RotateCcw } from "lucide-react";
import { pointDansAnneau, type Commune } from "../../lib/extrapolation";

const K = Math.cos((46.5 * Math.PI) / 180); // projection équirectangulaire centrée sur la France
const BOITE = { x0: -5.3 * K, x1: 9.7 * K, y0: -51.2, y1: -41.3 };
const SANS_VALEUR = "#e2e2e2";

const estMetropole = (c: Commune) => c.dep.length === 2 && c.anneaux.length > 0;

interface Vue {
  s: number;
  tx: number;
  ty: number;
}

export interface CarteCommunesProps {
  communes: Commune[];
  /** Couleur de la commune (une palette de quelques classes) ; null : sans valeur. */
  couleur: (c: Commune) => string | null;
  /** Lignes de l'infobulle. */
  infobulle: (c: Commune) => string[];
  /** Lieux des journées (petits points). */
  points?: { lat: number; lng: number }[];
  /** Départements : fond gris (y compris là où les communes manquent) et limites tracées par-dessus. */
  departements?: { code: string; anneaux: Commune["anneaux"] }[];
  hauteur?: number;
}

export default function CarteCommunes({ communes, couleur, infobulle, points = [], departements = [], hauteur = 560 }: CarteCommunesProps) {
  const boiteRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const calqueRef = useRef<HTMLCanvasElement>(null);
  const pickRef = useRef<{ canvas: HTMLCanvasElement; aJour: boolean } | null>(null);
  const [largeur, setLargeur] = useState(0);
  const [vue, setVue] = useState<Vue | null>(null);
  const [survol, setSurvol] = useState<{ i: number; x: number; y: number } | null>(null);
  const glisse = useRef<{ x: number; y: number; vue: Vue; bouge: boolean } | null>(null);

  const metro = useMemo(() => communes.filter(estMetropole), [communes]);
  // Chemins en coordonnées projetées (calculés une fois).
  const chemins = useMemo(
    () =>
      metro.map((c) => {
        const p = new Path2D();
        for (const a of c.anneaux) {
          a.forEach(([lng, lat], k) => (k ? p.lineTo(lng * K, -lat) : p.moveTo(lng * K, -lat)));
          p.closePath();
        }
        return p;
      }),
    [metro],
  );
  // Fond et limites des départements de métropole (une seule forme).
  const fond = useMemo(() => {
    const p = new Path2D();
    for (const d of departements) {
      if (d.code.length !== 2) continue;
      for (const a of d.anneaux) {
        a.forEach(([lng, lat], k) => (k ? p.lineTo(lng * K, -lat) : p.moveTo(lng * K, -lat)));
        p.closePath();
      }
    }
    return p;
  }, [departements]);
  const couleurs = useMemo(() => metro.map((c) => couleur(c) ?? SANS_VALEUR), [metro, couleur]);
  // Une forme par couleur.
  const parCouleur = useMemo(() => {
    const m = new Map<string, Path2D>();
    chemins.forEach((p, i) => {
      let g = m.get(couleurs[i]);
      if (!g) m.set(couleurs[i], (g = new Path2D()));
      g.addPath(p);
    });
    return m;
  }, [chemins, couleurs]);

  // Largeur suivie ; vue ajustée à la France au premier affichage.
  useEffect(() => {
    const el = boiteRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setLargeur(el.clientWidth));
    ro.observe(el);
    setLargeur(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  const ajuster = (w: number): Vue => {
    const s = 0.95 * Math.min(w / (BOITE.x1 - BOITE.x0), hauteur / (BOITE.y1 - BOITE.y0));
    return { s, tx: (w - s * (BOITE.x1 + BOITE.x0)) / 2, ty: (hauteur - s * (BOITE.y1 + BOITE.y0)) / 2 };
  };
  useEffect(() => {
    if (largeur && !vue) setVue(ajuster(largeur));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [largeur]);

  // Dessin.
  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv || !vue || !largeur) return;
    const dpr = window.devicePixelRatio || 1;
    cv.width = Math.round(largeur * dpr);
    cv.height = Math.round(hauteur * dpr);
    const ctx = cv.getContext("2d")!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.setTransform(dpr * vue.s, 0, 0, dpr * vue.s, dpr * vue.tx, dpr * vue.ty);
    ctx.fillStyle = "#eeeeee";
    ctx.fill(fond);
    // Trait de la même couleur : pas de liseré blanc entre communes voisines.
    ctx.lineWidth = 0.7 / vue.s;
    ctx.lineJoin = "round";
    for (const [c, p] of parCouleur) {
      ctx.fillStyle = c;
      ctx.strokeStyle = c;
      ctx.fill(p);
      ctx.stroke(p);
    }
    // Limites des départements par-dessus les communes.
    ctx.lineWidth = 1 / vue.s;
    ctx.strokeStyle = "rgba(255,255,255,0.95)";
    ctx.stroke(fond);
    ctx.lineWidth = 0.5 / vue.s;
    ctx.strokeStyle = "rgba(29,36,51,0.35)";
    ctx.stroke(fond);
    if (pickRef.current) pickRef.current.aJour = false;
  }, [vue, largeur, hauteur, parCouleur, fond]);

  // Calque léger : commune survolée et lieux des journées (redessiné sans repeindre les communes).
  useEffect(() => {
    const cv = calqueRef.current;
    if (!cv || !vue || !largeur) return;
    const dpr = window.devicePixelRatio || 1;
    cv.width = Math.round(largeur * dpr);
    cv.height = Math.round(hauteur * dpr);
    const ctx = cv.getContext("2d")!;
    if (survol && chemins[survol.i]) {
      ctx.setTransform(dpr * vue.s, 0, 0, dpr * vue.s, dpr * vue.tx, dpr * vue.ty);
      ctx.lineWidth = 2 / vue.s;
      ctx.strokeStyle = "#1d2433";
      ctx.stroke(chemins[survol.i]);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    for (const p of points) {
      const x = vue.tx + vue.s * p.lng * K;
      const y = vue.ty - vue.s * p.lat;
      ctx.beginPath();
      ctx.arc(x, y, 2.6, 0, 2 * Math.PI);
      ctx.fillStyle = "#1d2433";
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1.2;
      ctx.fill();
      ctx.stroke();
    }
  }, [vue, largeur, hauteur, chemins, points, survol]);

  /** L'indice de la commune sous un point de l'écran (canvas de repérage redessiné à la demande). */
  const communeEn = (x: number, y: number): number | null => {
    if (!vue || !largeur) return null;
    if (!pickRef.current) pickRef.current = { canvas: document.createElement("canvas"), aJour: false };
    const pk = pickRef.current;
    const ctx = pk.canvas.getContext("2d", { willReadFrequently: true })!;
    if (!pk.aJour || pk.canvas.width !== largeur) {
      pk.canvas.width = largeur;
      pk.canvas.height = hauteur;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, largeur, hauteur);
      ctx.setTransform(vue.s, 0, 0, vue.s, vue.tx, vue.ty);
      chemins.forEach((p, i) => {
        const id = i + 1;
        ctx.fillStyle = `rgb(${id & 255},${(id >> 8) & 255},${(id >> 16) & 255})`;
        ctx.fill(p);
      });
      pk.aJour = true;
    }
    const [r, g, b, a] = ctx.getImageData(Math.round(x), Math.round(y), 1, 1).data;
    const id = r + (g << 8) + (b << 16);
    if (a !== 255 || id <= 0 || id > chemins.length) return null;
    // En bordure, l'anticrénelage mélange deux teintes : on vérifie que le point est bien dans la commune.
    const lng = (x - vue.tx) / vue.s / K;
    const lat = -(y - vue.ty) / vue.s;
    return metro[id - 1].anneaux.some((an) => pointDansAnneau(lng, lat, an)) ? id - 1 : null;
  };

  // Molette : zoom autour du curseur (écouteur non passif pour empêcher le défilement de la page).
  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv) return;
    const surMolette = (e: WheelEvent) => {
      e.preventDefault();
      const r = cv.getBoundingClientRect();
      zoomer(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top);
    };
    cv.addEventListener("wheel", surMolette, { passive: false });
    return () => cv.removeEventListener("wheel", surMolette);
  });
  const zoomer = (f: number, x = largeur / 2, y = hauteur / 2) =>
    setVue((v) => {
      if (!v) return v;
      const base = ajuster(largeur).s;
      const s = Math.max(base * 0.8, Math.min(base * 60, v.s * f));
      const k = s / v.s;
      return { s, tx: x - (x - v.tx) * k, ty: y - (y - v.ty) * k };
    });

  const position = (e: React.PointerEvent) => {
    const r = canvasRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const c = survol ? metro[survol.i] : null;
  return (
    <div ref={boiteRef} className="relative w-full select-none" style={{ height: hauteur }}>
      <canvas
        ref={canvasRef}
        style={{ width: "100%", height: hauteur, cursor: glisse.current?.bouge ? "grabbing" : "default", touchAction: "none" }}
        onPointerDown={(e) => {
          if (!vue) return;
          (e.target as HTMLElement).setPointerCapture(e.pointerId);
          glisse.current = { ...position(e), vue, bouge: false };
        }}
        onPointerMove={(e) => {
          const p = position(e);
          const g = glisse.current;
          if (g) {
            const dx = p.x - g.x;
            const dy = p.y - g.y;
            if (g.bouge || Math.abs(dx) + Math.abs(dy) > 3) {
              g.bouge = true;
              setSurvol(null);
              setVue({ ...g.vue, tx: g.vue.tx + dx, ty: g.vue.ty + dy });
              return;
            }
          }
          const i = communeEn(p.x, p.y);
          setSurvol(i === null ? null : { i, ...p });
        }}
        onPointerUp={() => (glisse.current = null)}
        onPointerLeave={() => {
          glisse.current = null;
          setSurvol(null);
        }}
        onDoubleClick={(e) => {
          const p = position(e as unknown as React.PointerEvent);
          zoomer(2, p.x, p.y);
        }}
      />
      <canvas ref={calqueRef} className="pointer-events-none absolute left-0 top-0" style={{ width: "100%", height: hauteur }} />
      <div className="absolute right-3 top-3 flex flex-col overflow-hidden rounded-lg border border-border bg-card shadow-sm">
        <button type="button" className="p-1.5 hover:bg-muted" title="Zoomer" onClick={() => zoomer(1.6)}>
          <Plus className="size-4" />
        </button>
        <button type="button" className="border-t border-border p-1.5 hover:bg-muted" title="Dézoomer" onClick={() => zoomer(1 / 1.6)}>
          <Minus className="size-4" />
        </button>
        <button type="button" className="border-t border-border p-1.5 hover:bg-muted" title="France entière" onClick={() => setVue(ajuster(largeur))}>
          <RotateCcw className="size-4" />
        </button>
      </div>
      {c && survol && (
        <div
          className="pointer-events-none absolute z-10 max-w-[280px] rounded-lg border border-border bg-card px-3 py-2 text-[12.5px] shadow-md"
          style={{ left: Math.min(survol.x + 14, largeur - 290), top: Math.min(survol.y + 14, hauteur - 120) }}
        >
          <div className="font-semibold text-avisdoc-ink">
            {c.nom} <span className="font-normal text-muted-foreground">({c.dep})</span>
          </div>
          {infobulle(c).map((l, k) => (
            <div key={k} className="text-muted-foreground">
              {l}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
