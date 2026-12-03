// Worker de la carte des communes : trace les 35 000 communes hors du fil principal et renvoie l'image.
import { chemins, parCouleur, peindre, type Message, type Reponse } from "./carteRendu";

let communes: Path2D[] = [];
let fond: Path2D | null = null;
let couleurs = new Map<string, Path2D>();
let toile: OffscreenCanvas | null = null;

self.onmessage = (e: MessageEvent<Message>) => {
  const m = e.data;
  if (m.type === "communes") {
    communes = chemins(m.geometrie);
    couleurs = new Map();
  } else if (m.type === "fond") {
    const f = chemins(m.geometrie);
    fond = new Path2D();
    for (const p of f) fond.addPath(p);
  } else if (m.type === "couleurs") {
    couleurs = parCouleur(communes, m.palette, m.indices);
  } else if (m.type === "rendre") {
    if (!toile || toile.width !== m.w || toile.height !== m.h) toile = new OffscreenCanvas(m.w, m.h);
    peindre(toile.getContext("2d")!, m.w, m.h, m.vue, m.dpr, couleurs, fond);
    const image = toile.transferToImageBitmap();
    (self as unknown as Worker).postMessage({ id: m.id, vue: m.vue, image } satisfies Reponse, [image]);
  }
};
