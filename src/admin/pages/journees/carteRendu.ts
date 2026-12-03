// Rendu de la carte des communes (CarteCommunes) : partagé entre le worker (tracé en arrière-plan,
// sans bloquer la page) et le fil principal (navigateurs sans OffscreenCanvas).

/** Contours à plat, en coordonnées projetées : communes → anneaux → points [x, y]. */
export interface Geometrie {
  /** x0, y0, x1, y1, … */
  points: Float64Array;
  /** Début de chaque anneau dans `points` (en points), plus un terme final. */
  anneaux: Uint32Array;
  /** Premier anneau de chaque forme, plus un terme final. */
  formes: Uint32Array;
}

export interface Vue {
  s: number;
  tx: number;
  ty: number;
}

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** Un Path2D par forme. */
export function chemins(g: Geometrie): Path2D[] {
  const out: Path2D[] = [];
  for (let f = 0; f + 1 < g.formes.length; f++) {
    const p = new Path2D();
    for (let a = g.formes[f]; a < g.formes[f + 1]; a++) {
      for (let k = g.anneaux[a]; k < g.anneaux[a + 1]; k++) {
        const x = g.points[2 * k];
        const y = g.points[2 * k + 1];
        if (k === g.anneaux[a]) p.moveTo(x, y);
        else p.lineTo(x, y);
      }
      p.closePath();
    }
    out.push(p);
  }
  return out;
}

/** Une forme par couleur (indices[i] : couleur de la commune i dans `palette`). */
export function parCouleur(communes: Path2D[], palette: string[], indices: Uint16Array): Map<string, Path2D> {
  const m = new Map<string, Path2D>();
  communes.forEach((p, i) => {
    const c = palette[indices[i]];
    let g = m.get(c);
    if (!g) m.set(c, (g = new Path2D()));
    g.addPath(p);
  });
  return m;
}

/** Fond gris, communes colorées, limites des départements par-dessus. */
export function peindre(ctx: Ctx, w: number, h: number, vue: Vue, dpr: number, couleurs: Map<string, Path2D>, fond: Path2D | null) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.setTransform(dpr * vue.s, 0, 0, dpr * vue.s, dpr * vue.tx, dpr * vue.ty);
  if (fond) {
    ctx.fillStyle = "#eeeeee";
    ctx.fill(fond);
  }
  // Trait de la même couleur : pas de liseré blanc entre communes voisines.
  ctx.lineWidth = 0.7 / vue.s;
  ctx.lineJoin = "round";
  for (const [c, p] of couleurs) {
    ctx.fillStyle = c;
    ctx.strokeStyle = c;
    ctx.fill(p);
    ctx.stroke(p);
  }
  if (fond) {
    ctx.lineWidth = 1 / vue.s;
    ctx.strokeStyle = "rgba(255,255,255,0.95)";
    ctx.stroke(fond);
    ctx.lineWidth = 0.5 / vue.s;
    ctx.strokeStyle = "rgba(29,36,51,0.35)";
    ctx.stroke(fond);
  }
}

export type Message =
  | { type: "communes"; geometrie: Geometrie }
  | { type: "fond"; geometrie: Geometrie }
  | { type: "couleurs"; palette: string[]; indices: Uint16Array }
  | { type: "rendre"; id: number; w: number; h: number; dpr: number; vue: Vue };

export type Reponse = { id: number; vue: Vue; image: ImageBitmap };
