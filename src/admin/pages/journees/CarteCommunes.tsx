// Carte choroplèthe des communes de métropole (Statistiques › Zones à risque) : un canvas, sans fond
// de carte. Les 35 000 communes sont tracées dans un worker (carteRendu.worker.ts), regroupées par
// couleur, sans bloquer la page ; pendant un zoom ou un déplacement, la dernière image est seulement
// agrandie ou décalée, puis remplacée dès que le worker a fini. La commune survolée est trouvée par
// un index géographique (cases de 0,25°). Molette ou boutons : zoom ; glisser : déplacer.

import { useEffect, useMemo, useRef, useState } from "react";
import { Minus, Plus, RotateCcw } from "lucide-react";
import { pointDansAnneau, type Commune } from "../../lib/extrapolation";
import { chemins as cheminsDe, parCouleur, peindre, type Geometrie, type Message, type Reponse, type Vue } from "./carteRendu";

const K = Math.cos((46.5 * Math.PI) / 180); // projection équirectangulaire centrée sur la France
const BOITE = { x0: -5.3 * K, x1: 9.7 * K, y0: -51.2, y1: -41.3 };
const SANS_VALEUR = "#e2e2e2";
const CASE = 0.25; // degrés, index de survol

const estMetropole = (c: Commune) => c.dep.length === 2 && c.anneaux.length > 0;

/** Contours à plat, projetés (x = lng × K, y = −lat). */
function geometrie(formes: Commune["anneaux"][]): Geometrie {
  let nA = 0;
  let nP = 0;
  for (const f of formes) {
    nA += f.length;
    for (const a of f) nP += a.length;
  }
  const points = new Float64Array(2 * nP);
  const anneaux = new Uint32Array(nA + 1);
  const debuts = new Uint32Array(formes.length + 1);
  let iA = 0;
  let iP = 0;
  formes.forEach((f, i) => {
    debuts[i] = iA;
    for (const a of f) {
      anneaux[iA++] = iP;
      for (const [lng, lat] of a) {
        points[2 * iP] = lng * K;
        points[2 * iP + 1] = -lat;
        iP++;
      }
    }
  });
  anneaux[iA] = iP;
  debuts[formes.length] = iA;
  return { points, anneaux, formes: debuts };
}

const workerPossible = () => typeof OffscreenCanvas !== "undefined" && typeof Worker !== "undefined" && "transferToImageBitmap" in OffscreenCanvas.prototype;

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
  const [largeur, setLargeur] = useState(0);
  const [vue, setVue] = useState<Vue | null>(null);
  const [survol, setSurvol] = useState<{ i: number; x: number; y: number } | null>(null);
  const glisse = useRef<{ x: number; y: number; vue: Vue; bouge: boolean } | null>(null);
  const cadre = useRef(0);

  const metro = useMemo(() => communes.filter(estMetropole), [communes]);
  const geoCommunes = useMemo(() => geometrie(metro.map((c) => c.anneaux)), [metro]);
  const geoFond = useMemo(() => geometrie(departements.filter((d) => d.code.length === 2).map((d) => d.anneaux)), [departements]);
  const { palette, indices } = useMemo(() => {
    const palette: string[] = [];
    const rang = new Map<string, number>();
    const indices = new Uint16Array(metro.length);
    metro.forEach((c, i) => {
      const x = couleur(c) ?? SANS_VALEUR;
      let k = rang.get(x);
      if (k === undefined) rang.set(x, (k = palette.push(x) - 1));
      indices[i] = k;
    });
    return { palette, indices };
  }, [metro, couleur]);

  // Index de survol : communes par case de 0,25°, d'après la boîte de leurs contours.
  const index = useMemo(() => {
    const m = new Map<string, number[]>();
    metro.forEach((c, i) => {
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const a of c.anneaux) for (const [lng, lat] of a) {
        if (lng < x0) x0 = lng;
        if (lng > x1) x1 = lng;
        if (lat < y0) y0 = lat;
        if (lat > y1) y1 = lat;
      }
      for (let gx = Math.floor(x0 / CASE); gx <= Math.floor(x1 / CASE); gx++)
        for (let gy = Math.floor(y0 / CASE); gy <= Math.floor(y1 / CASE); gy++) {
          const k = `${gx}:${gy}`;
          const l = m.get(k);
          if (l) l.push(i);
          else m.set(k, [i]);
        }
    });
    return m;
  }, [metro]);

  // Moteur de rendu : le worker, ou à défaut le fil principal.
  const moteur = useRef<{
    worker: Worker | null;
    local: { communes: Path2D[]; fond: Path2D | null; couleurs: Map<string, Path2D> } | null;
    image: { image: CanvasImageSource; vue: Vue; version: number } | null;
    enVol: boolean;
    attente: boolean;
    id: number;
    version: number;
  }>({ worker: null, local: null, image: null, enVol: false, attente: false, id: 0, version: 0 });
  const vueRef = useRef<Vue | null>(null);
  vueRef.current = vue;
  const tailleRef = useRef({ largeur, hauteur });
  tailleRef.current = { largeur, hauteur };

  /** Affiche la dernière image, agrandie ou décalée vers la vue courante. */
  const afficher = () => {
    const cv = canvasRef.current;
    const img = moteur.current.image;
    const v = vueRef.current;
    if (!cv || !v) return;
    const ctx = cv.getContext("2d")!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cv.width, cv.height);
    if (!img) return;
    const dpr = window.devicePixelRatio || 1;
    const k = v.s / img.vue.s;
    ctx.setTransform(k, 0, 0, k, dpr * (v.tx - img.vue.tx * k), dpr * (v.ty - img.vue.ty * k));
    ctx.drawImage(img.image, 0, 0);
  };

  /** Demande une image nette de la vue courante (une seule à la fois ; la plus récente gagne). */
  const demander = () => {
    const m = moteur.current;
    const v = vueRef.current;
    const { largeur: w0, hauteur: h0 } = tailleRef.current;
    if (!v || !w0) return;
    const dpr = window.devicePixelRatio || 1;
    const w = Math.round(w0 * dpr);
    const h = Math.round(h0 * dpr);
    if (m.worker) {
      if (m.enVol) {
        m.attente = true;
        return;
      }
      m.enVol = true;
      m.attente = false;
      m.worker.postMessage({ type: "rendre", id: ++m.id, w, h, dpr, vue: v } satisfies Message);
      return;
    }
    if (!m.local) return;
    const off = document.createElement("canvas");
    off.width = w;
    off.height = h;
    peindre(off.getContext("2d")!, w, h, v, dpr, m.local.couleurs, m.local.fond);
    m.image = { image: off, vue: v, version: m.version };
    afficher();
  };

  // Création du worker (ou repli sur le fil principal).
  useEffect(() => {
    const m = moteur.current;
    if (workerPossible()) {
      try {
        const w = new Worker(new URL("./carteRendu.worker.ts", import.meta.url), { type: "module" });
        w.onmessage = (e: MessageEvent<Reponse>) => {
          m.enVol = false;
          const ancienne = m.image?.image;
          m.image = { image: e.data.image, vue: e.data.vue, version: m.version };
          if (ancienne && "close" in ancienne) (ancienne as ImageBitmap).close();
          afficher();
          if (m.attente) demander();
        };
        m.worker = w;
      } catch {
        m.worker = null;
      }
    }
    if (!m.worker) m.local = { communes: [], fond: null, couleurs: new Map() };
    return () => {
      m.worker?.terminate();
      m.worker = null;
      m.local = null;
      m.image = null;
      m.enVol = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Données envoyées au moteur, puis image redemandée.
  useEffect(() => {
    const m = moteur.current;
    if (m.worker) m.worker.postMessage({ type: "communes", geometrie: geoCommunes } satisfies Message);
    else if (m.local) m.local.communes = cheminsDe(geoCommunes);
  }, [geoCommunes]);
  useEffect(() => {
    const m = moteur.current;
    if (m.worker) m.worker.postMessage({ type: "fond", geometrie: geoFond } satisfies Message);
    else if (m.local) {
      const f = new Path2D();
      for (const p of cheminsDe(geoFond)) f.addPath(p);
      m.local.fond = f;
    }
    m.version++;
    demander();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geoFond]);
  useEffect(() => {
    const m = moteur.current;
    if (m.worker) m.worker.postMessage({ type: "couleurs", palette, indices } satisfies Message);
    else if (m.local) m.local.couleurs = parCouleur(m.local.communes, palette, indices);
    m.version++;
    demander();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [palette, indices, geoCommunes]);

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

  // Taille du canvas ; à chaque changement de vue : image agrandie tout de suite, image nette demandée.
  const minuterie = useRef<number | undefined>(undefined);
  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv || !vue || !largeur) return;
    const dpr = window.devicePixelRatio || 1;
    const w = Math.round(largeur * dpr);
    const h = Math.round(hauteur * dpr);
    const redimensionne = cv.width !== w || cv.height !== h;
    if (redimensionne) {
      cv.width = w;
      cv.height = h;
    }
    afficher();
    window.clearTimeout(minuterie.current);
    // Worker : redemandé aussitôt (il ne bloque pas la page) ; fil principal : quand la carte s'arrête.
    if (moteur.current.worker || redimensionne || !moteur.current.image) demander();
    else minuterie.current = window.setTimeout(demander, 200);
    return () => window.clearTimeout(minuterie.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vue, largeur, hauteur]);

  // Calque léger : commune survolée et lieux des journées (redessiné sans repeindre les communes).
  const survolChemin = useMemo(() => (survol ? cheminsDe(geometrie([metro[survol.i]?.anneaux ?? []]))[0] : null), [survol?.i, metro]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const cv = calqueRef.current;
    if (!cv || !vue || !largeur) return;
    const dpr = window.devicePixelRatio || 1;
    const w = Math.round(largeur * dpr);
    const h = Math.round(hauteur * dpr);
    if (cv.width !== w || cv.height !== h) {
      cv.width = w;
      cv.height = h;
    }
    const ctx = cv.getContext("2d")!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (survolChemin) {
      ctx.setTransform(dpr * vue.s, 0, 0, dpr * vue.s, dpr * vue.tx, dpr * vue.ty);
      ctx.lineWidth = 2 / vue.s;
      ctx.strokeStyle = "#1d2433";
      ctx.stroke(survolChemin);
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
  }, [vue, largeur, hauteur, survolChemin, points]);

  /** L'indice de la commune sous un point de l'écran (index géographique, puis point dans le contour). */
  const communeEn = (x: number, y: number): number | null => {
    if (!vue) return null;
    const lng = (x - vue.tx) / vue.s / K;
    const lat = -(y - vue.ty) / vue.s;
    for (const i of index.get(`${Math.floor(lng / CASE)}:${Math.floor(lat / CASE)}`) ?? []) {
      if (metro[i].anneaux.some((an) => pointDansAnneau(lng, lat, an))) return i;
    }
    return null;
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
          // Une recherche par image affichée au plus, et pas pendant que la carte se redessine.
          if (cadre.current) return;
          cadre.current = requestAnimationFrame(() => {
            cadre.current = 0;
            const i = communeEn(p.x, p.y);
            setSurvol((s) => (i === null ? null : s && s.i === i && Math.abs(s.x - p.x) + Math.abs(s.y - p.y) < 2 ? s : { i, ...p }));
          });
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
