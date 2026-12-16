// Ce que partagent les rapports aux couleurs AvisDoc (rapport client, comptes rendus par requérant
// et par expert) : charte, impression, téléchargement du PDF, choix de la période, écrans d'attente.

import { useEffect, useState } from "react";
import { CalendarRange, Download, Loader2, Printer } from "lucide-react";
import { fabriquerPdfRapport, type ContenuRapport } from "./rapportPdf";

// Charte AvisDoc.
export const C = {
  creme: "#F7F4EF",
  marine: "#142A33",
  cyan: "#0CA6DF",
  orange: "#EC7735",
  ardoise: "#5C6A6E",
  filet: "#E3DCD2",
  cyanClair: "#EAF6FB",
  taupe: "#9A8E7F",
};
export const SERIF = "'Newsreader', Georgia, serif";
export const SANS = "'Hanken Grotesk', Arial, sans-serif";

export const jourLong = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
export const jourCourt = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" });
export const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);

export const nb = (n: number) => n.toLocaleString("fr-FR");

const POLICES =
  "https://fonts.googleapis.com/css2?family=Hanken+Grotesk:wght@400;500;600;700&family=Newsreader:ital,opsz,wght@0,6..72,400;0,6..72,600;1,6..72,500&display=swap";

/** Charge les polices de la charte le temps de la page. */
export function usePolicesCharte() {
  useEffect(() => {
    const l = document.createElement("link");
    l.rel = "stylesheet";
    l.href = POLICES;
    document.head.appendChild(l);
    return () => l.remove();
  }, []);
}

const echapper = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);

/**
 * Téléchargement par un lien nommé, dans le geste même du clic : un téléchargement lancé plusieurs
 * secondes après (le temps de fabriquer le PDF) perd son nom, ou est bloqué par Safari.
 */
function enregistrer(blob: Blob, nom: string) {
  const url = URL.createObjectURL(blob);
  const lien = document.createElement("a");
  lien.href = url;
  // Nom de fichier sans accents : certains navigateurs refusent un nom accentué et retombent sur « download ».
  const fichier = nom
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7e]/g, "");
  lien.download = `${fichier}.pdf`;
  document.body.appendChild(lien);
  lien.click();
  lien.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/** Le document imprimé : le rapport seul, sans rien du Hub autour. */
export function documentImprimable(pageHtml: string, titre: string): string {
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${echapper(titre)}</title>
<link rel="stylesheet" href="${POLICES}">
<style>
  @page { size: A4; margin: 0; }
  html, body { margin: 0; padding: 0; background: #fff; }
  * { -webkit-print-color-adjust: exact; print-color-adjust: exact; box-sizing: border-box; }
  .rapport-page { box-shadow: none !important; margin: 0 !important; min-height: 0 !important; width: 210mm !important; padding: 12mm 15mm 10mm !important; }
  tr, .rapport-bloc { break-inside: avoid; }
</style></head><body>${pageHtml}</body></html>`;
}

/**
 * Imprime le rapport depuis un cadre invisible qui ne contient que lui. Imprimer la page du Hub
 * mêlait les styles et la mise en page de l'application au rapport ; ici, le navigateur ne voit
 * que le rapport, ses styles, son logo et ses polices. Le titre du cadre devient le nom du PDF.
 */
export function imprimer(titre: string) {
  const page = document.querySelector<HTMLElement>(".rapport-page");
  if (!page) return window.print();
  const copie = page.cloneNode(true) as HTMLElement;
  copie.querySelectorAll("img").forEach((img) => img.setAttribute("src", (img as HTMLImageElement).src)); // adresses absolues
  const cadre = document.createElement("iframe");
  cadre.setAttribute("aria-hidden", "true");
  Object.assign(cadre.style, { position: "fixed", right: "0", bottom: "0", width: "0", height: "0", border: "0" });
  document.body.appendChild(cadre);
  const doc = cadre.contentDocument;
  const fen = cadre.contentWindow;
  if (!doc || !fen) {
    cadre.remove();
    return window.print();
  }
  doc.open();
  doc.write(documentImprimable(copie.outerHTML, titre));
  doc.close();
  const images = [...doc.images].map((img) => (img.complete ? Promise.resolve() : new Promise((ok) => ((img.onload = ok), (img.onerror = ok)))));
  const polices = (doc as Document & { fonts?: { ready: Promise<unknown> } }).fonts?.ready ?? Promise.resolve();
  // Au plus 3 s d'attente : une police lente ne doit pas bloquer l'impression.
  Promise.race([Promise.all([...images, polices]), new Promise((ok) => setTimeout(ok, 3000))]).then(() => {
    fen.focus();
    fen.print();
    setTimeout(() => cadre.remove(), 60_000);
  });
}

/** Choix de la période du rapport (entre deux dates). */
export function Periode({ du, au, changer }: { du: string; au: string; changer: (cle: "du" | "au", v: string) => void }) {
  const champ = { border: `1px solid ${C.filet}`, borderRadius: 999, padding: "8px 12px", fontFamily: SANS, fontSize: 13, color: C.marine, background: "#fff" } as const;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", fontFamily: SANS, fontSize: 13, color: C.ardoise }}>
      <CalendarRange size={16} />
      <label>
        Du{" "}
        <input type="date" value={du} max={au || undefined} onChange={(e) => changer("du", e.target.value)} style={champ} />
      </label>
      <label>
        au{" "}
        <input type="date" value={au} min={du || undefined} onChange={(e) => changer("au", e.target.value)} style={champ} />
      </label>
      {(du || au) && (
        <button type="button" onClick={() => { changer("du", ""); changer("au", ""); }} style={{ ...champ, cursor: "pointer" }}>
          Toute la période
        </button>
      )}
    </div>
  );
}

export function Actions({ contenu, periode }: { contenu: ContenuRapport; periode?: React.ReactNode }) {
  const [pdf, setPdf] = useState<{ blob: Blob; nom: string } | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  useEffect(() => {
    let vivant = true;
    const t = window.setTimeout(async () => {
      try {
        const blob = await fabriquerPdfRapport(contenu);
        if (vivant) setPdf({ blob, nom: contenu.nomFichier });
      } catch (e) {
        if (vivant) setErreur(e instanceof Error ? e.message : String(e));
      }
    }, 300);
    return () => {
      vivant = false;
      window.clearTimeout(t);
    };
  }, [contenu]);
  const enCours = !pdf && !erreur;
  const telecharger = () => pdf && enregistrer(pdf.blob, pdf.nom);
  const bouton = { display: "inline-flex", alignItems: "center", gap: 8, borderRadius: 999, padding: "10px 18px", fontWeight: 600, cursor: "pointer" } as const;
  return (
    <div className="rapport-actions" style={{ maxWidth: "210mm", margin: "0 auto 16px", display: "flex", justifyContent: "flex-end", alignItems: "center", gap: 8, fontFamily: SANS }}>
      <div style={{ marginRight: "auto" }}>{periode}</div>
      {erreur && <span style={{ color: C.orange, fontSize: 13 }}>Le PDF n'a pas pu être fabriqué : {erreur}</span>}
      <button type="button" onClick={() => imprimer(document.title)} style={{ ...bouton, background: "#fff", color: C.marine, border: `1px solid ${C.filet}` }}>
        <Printer size={16} /> Imprimer
      </button>
      <button type="button" onClick={telecharger} disabled={!pdf} style={{ ...bouton, background: C.marine, color: "#fff", border: 0, opacity: pdf ? 1 : 0.7, cursor: pdf ? "pointer" : "wait" }}>
        {enCours ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />} {enCours ? "Préparation du PDF…" : "Télécharger le PDF"}
      </button>
    </div>
  );
}

export function Ecran({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", gap: 10, padding: 24, background: C.creme, color: C.marine, fontFamily: SANS, textAlign: "center" }}>
      {children}
    </div>
  );
}

export function Section({ numero, titre }: { numero: string; titre: string }) {
  return (
    <div style={{ marginTop: "9mm", marginBottom: 10 }}>
      <div style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: "0.18em", color: C.orange }}>{numero}</div>
      <h2 style={{ fontFamily: SERIF, fontWeight: 600, fontSize: 19, margin: "2px 0 0" }}>{titre}</h2>
    </div>
  );
}

export const capitaliser = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);


/** Le fond gris autour de la feuille A4, et les règles d'impression des rapports. */
export function FondRapport({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ background: "#e9e6e1", minHeight: "100vh", padding: "24px 0" }} className="rapport-fond">
      <style>{`
        @page { size: A4; margin: 0; }
        @media print {
          html, body { background: #fff !important; margin: 0 !important; }
          .rapport-fond { background: none !important; padding: 0 !important; min-height: 0 !important; }
          .rapport-actions { display: none !important; }
          /* Pas de hauteur imposée à l'impression : forcer exactement une A4 faisait déborder
             le pied de page sur une 2e feuille presque blanche. Un rapport long continue
             simplement sur la page suivante. */
          .rapport-page { box-shadow: none !important; margin: 0 !important; min-height: 0 !important; width: auto !important; padding: 12mm 15mm 10mm !important; }
          .rapport-page tr, .rapport-page .rapport-bloc { break-inside: avoid; }
        }
        .rapport-page, .rapport-page * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      `}</style>
      {children}
    </div>
  );
}
