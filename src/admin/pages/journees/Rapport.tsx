// Rapport client — bilan des journées de dépistage d'un contrat (client + devis) ou d'une journée,
// aux couleurs AvisDoc (charte : crème, bleu marine, cyan, accents orange ; Newsreader + Hanken Grotesk).
//
// Page à part, sans le menu du Hub : on l'imprime ou on l'enregistre en PDF depuis le navigateur.
// Seulement au-delà de 10 expertises, et sans aucun chiffre par personne : le client reçoit des
// totaux et des proportions, jamais de quoi reconnaître quelqu'un.

import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { CalendarRange } from "lucide-react";
import { Download, Loader2, Printer } from "lucide-react";
import logo from "@/assets/avisdoc-logo.png";
import { centPourCent, ecartMoyenne, fabriquerPdfRapport, phrasesDelais, type Besoins, type ContenuRapport } from "./rapportPdf";
import { useExpertises, useJournees } from "../../data/journeesStore";
import { cleJournee, issueDe, moyenneAvisdoc, rapportPossible, repartition, resumer, SEUIL_RAPPORT, type Expertise, type Repartition } from "../../lib/expertises";
import { blocsJournees, datesRegroupement, memeRegroupement, type JourneeDepistage } from "../../lib/journees";

// Charte AvisDoc.
const C = {
  creme: "#F7F4EF",
  marine: "#142A33",
  cyan: "#0CA6DF",
  orange: "#EC7735",
  ardoise: "#5C6A6E",
  filet: "#E3DCD2",
  cyanClair: "#EAF6FB",
  taupe: "#9A8E7F",
};
const SERIF = "'Newsreader', Georgia, serif";
const SANS = "'Hanken Grotesk', Arial, sans-serif";

const jourLong = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
const jourCourt = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" });
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);

const nb = (n: number) => n.toLocaleString("fr-FR");

const POLICES =
  "https://fonts.googleapis.com/css2?family=Hanken+Grotesk:wght@400;500;600;700&family=Newsreader:ital,opsz,wght@0,6..72,400;0,6..72,600;1,6..72,500&display=swap";

/** Charge les polices de la charte le temps de la page. */
function usePolicesCharte() {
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
function imprimer(titre: string) {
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

export default function Rapport() {
  usePolicesCharte();
  const [params, setParams] = useSearchParams();
  const { extraction, statut } = useJournees();
  const { index, statut: statutExp, source: sourceExp } = useExpertises();

  const portee = useMemo(() => {
    const toutes = extraction?.journees ?? [];
    const cle = params.get("journee");
    if (cle) {
      const j = toutes.find((x) => cleJournee(x) === cle);
      if (!j) return null;
      // Une journée regroupée (même client, même ville) : le rapport couvre tout le regroupement.
      const membres = memeRegroupement(toutes, j).sort((a, b) => a.date.localeCompare(b.date));
      const debut = membres[0].date;
      const fin = membres[membres.length - 1].date;
      const quand = debut === fin ? `Journée du ${jourLong(debut)}` : `Journée du ${jourLong(debut)} au ${jourLong(fin)}`;
      return { titre: j.client, sousTitre: `${quand} · ${j.lieu}`, journees: membres, uneJournee: true };
    }
    const client = params.get("client") ?? "";
    const devis = params.get("devis") ?? "";
    const tousDevis = params.get("tous_devis") === "1";
    // Période choisie dans la Vue globale : seules les journées entre ces dates (bornes incluses).
    const du = params.get("du");
    const au = params.get("au");
    const journees = toutes
      .filter((j) => j.client === client && (tousDevis || j.devis === devis))
      .filter((j) => (!du || j.date >= du) && (!au || j.date <= au))
      .sort((a, b) => a.date.localeCompare(b.date));
    const nbDevis = new Set(journees.map((j) => j.devis)).size;
    const sousTitre = tousDevis ? `Tous les contrats${nbDevis > 1 ? ` (${nbDevis} devis)` : ""}` : devis ? `Devis ${devis}` : "";
    const periode = du || au ? { du, au } : undefined;
    return journees.length ? { titre: client, sousTitre, journees, uneJournee: false, periode } : null;
  }, [extraction, params]);

  const lignes = useMemo(
    () => (portee?.journees ?? []).map((j) => ({ j, avis: index.get(cleJournee(j)) ?? [] })).filter((l) => l.avis.length > 0),
    [portee, index],
  );
  // Deux créneaux d'un même lieu le même jour partagent leurs avis : chacun n'est compté qu'une fois.
  const avis = useMemo(() => [...new Map(lignes.flatMap((l) => l.avis).map((e) => [e.id, e])).values()], [lignes]);

  // Le navigateur propose le titre de la page comme nom du PDF (impression) : on le rend précis.
  useEffect(() => {
    if (!portee) return;
    const avant = document.title;
    document.title = nomDuRapport(portee);
    return () => {
      document.title = avant;
    };
  }, [portee]);

  // Référence : la moyenne de tous les avis rendus en journée sur la plateforme.
  const reference = useMemo(() => moyenneAvisdoc(index), [index]);
  const contenu = useMemo(
    () => (portee && rapportPossible(avis.length) ? contenuRapport(portee, lignes, avis, sourceExp?.date ?? "", nomDuRapport(portee), reference) : null),
    [portee, lignes, avis, sourceExp, reference],
  );
  // Rapport d'un contrat : période réglable (du / au), bornes incluses.
  const changerPeriode = (cle: "du" | "au", v: string) => {
    const n = new URLSearchParams(params);
    if (v) n.set(cle, v);
    else n.delete(cle);
    setParams(n, { replace: true });
  };
  const periode = portee && !portee.uneJournee ? (
    <Periode du={params.get("du") ?? ""} au={params.get("au") ?? ""} changer={changerPeriode} />
  ) : null;

  if (statut !== "pret" || statutExp !== "pret") {
    return (
      <Ecran>
        <Loader2 className="size-5 animate-spin" /> Préparation du rapport…
      </Ecran>
    );
  }
  if (!portee) return <Ecran>{periode}Aucune journée pour ce contrat sur cette période.</Ecran>;
  if (!rapportPossible(avis.length)) {
    return (
      <Ecran>
        {periode}
        Rapport indisponible : {avis.length} expertise{avis.length > 1 ? "s" : ""} pour cette sélection. Il en faut plus de {SEUIL_RAPPORT}, pour que les chiffres ne puissent désigner personne.
      </Ecran>
    );
  }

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
      {contenu && <Actions contenu={contenu} periode={periode} />}
      <Page portee={portee} lignes={lignes} avis={avis} dateExport={sourceExp?.date ?? ""} reference={reference} />
    </div>
  );
}

/** Le PDF est préparé dès que le rapport est affiché (polices chargées) ; le clic l'enregistre aussitôt. */
/** Barre du suivi nécessaire (%), avec un repère à la moyenne AvisDoc. */
function BarreMoyenne({ p, reference, fin }: { p: number; reference: number; fin: boolean }) {
  const h = fin ? 5 : 7;
  return (
    <div style={{ position: "relative", height: h + 6, display: "flex", alignItems: "center" }} title={`${Math.round(p)} % · moyenne AvisDoc ${Math.round(reference)} %`}>
      <div style={{ position: "relative", width: "100%", height: h, borderRadius: 99, background: C.filet }}>
        <div style={{ width: `${Math.min(100, p)}%`, height: "100%", borderRadius: 99, background: p > reference + 1 ? C.orange : C.cyan }} />
      </div>
      <div style={{ position: "absolute", left: `${Math.min(100, reference)}%`, top: 0, bottom: 0, width: 2, marginLeft: -1, background: C.marine }} />
    </div>
  );
}

/** Choix de la période du rapport (entre deux dates). */
function Periode({ du, au, changer }: { du: string; au: string; changer: (cle: "du" | "au", v: string) => void }) {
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

function Actions({ contenu, periode }: { contenu: ContenuRapport; periode?: React.ReactNode }) {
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

function Ecran({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", gap: 10, padding: 24, background: C.creme, color: C.marine, fontFamily: SANS, textAlign: "center" }}>
      {children}
    </div>
  );
}

/** Ce que dit le rapport, pour le PDF dessiné (mêmes calculs que la page affichée ci-dessous). */
/** Besoins de nouvelles consultations de la sélection, et la moyenne AvisDoc en référence. */
function besoinsDe(avis: Expertise[], reference: Repartition): Besoins | null {
  const r = repartition(avis);
  if (!r.renseignes || !reference.renseignes) return null;
  return {
    total: { n: r.consultation + r.exerese, p: r.pOrientation, reference: reference.pOrientation },
    consultation: { n: r.consultation, p: r.pConsultation, reference: reference.pConsultation },
    exerese: { n: r.exerese, p: r.pExerese, reference: reference.pExerese },
    baseReference: reference.renseignes,
  };
}

function contenuRapport(portee: Portee, lignes: Ligne[], avis: Expertise[], dateExport: string, nomFichier: string, reference: Repartition): ContenuRapport {
  const r = resumer(avis);
  const n = { non: 0, consult: 0, exerese: 0 };
  for (const e of avis) {
    const i = issueDe(e);
    if (i === "non-indispensable") n.non++;
    else if (i === "consultation") n.consult++;
    else if (i === "exerese") n.exerese++;
  }
  const [pNon, pConsult, pExerese] = centPourCent([n.non, n.consult, n.exerese]);
  const debut = lignes[0]?.j.date ?? "";
  const fin = lignes[lignes.length - 1]?.j.date ?? "";
  const delaiFiable = r.delais.mesures > SEUIL_RAPPORT && r.delais.mediane !== null;
  return {
    nomFichier,
    kicker: `BILAN ${portee.uneJournee ? "DE LA JOURNÉE" : "DES JOURNÉES"} DE DÉPISTAGE`,
    titre: portee.titre,
    sousTitre: [portee.sousTitre, !portee.uneJournee && debut ? (debut === fin ? jourLong(debut) : `du ${jourLong(debut)} au ${jourLong(fin)}`) : ""].filter(Boolean).join(" · "),
    edite: `Édité le ${new Date().toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" })}`,
    donneesArretees: dateExport ? `Données arrêtées au ${jourLong(dateExport)}` : null,
    chiffres: [
      [nb(r.total), "avis dermatologiques rendus"],
      portee.uneJournee ? [nb(r.requis.length), "dermatologue(s) mobilisé(s)"] : [nb(nbRealisees(lignes)), "journées réalisées"],
      [`${pNon} %`, "des avis sans consultation nécessaire"],
      [`${pConsult + pExerese} %`, "des avis orientant vers un dermatologue"],
    ],
    recos: [
      { label: "Consultation dermatologique non indispensable", n: n.non, p: pNon, couleur: C.cyan, reference: 100 - reference.pOrientation },
      { label: "Consultation dermatologique conseillée", n: n.consult, p: pConsult, couleur: C.marine, reference: reference.pConsultation },
      { label: "Exérèse indispensable", n: n.exerese, p: pExerese, couleur: C.orange, reference: reference.pExerese },
    ],
    besoins: besoinsDe(avis, reference),
    texteRecos:
      `Dans ${pNon} % des avis, le dermatologue a jugé qu'une consultation n'était pas nécessaire. Pour les ${nb(n.consult + n.exerese)} autres, une consultation dermatologique a été conseillée` +
      (n.exerese ? `, dont ${nb(n.exerese)} avec une exérèse jugée indispensable` : "") +
      (r.delaiRecoMedian ? `, dans un délai médian de ${r.delaiRecoMedian} jours` : "") +
      ".",
    delais: delaiFiable
      ? { p96: pct(r.delais.sous96h, r.delais.mesures), medianeH: Math.round(r.delais.mediane as number) }
      : null,
    journees: portee.uneJournee ? null : tableauJournees(lignes).map((l) => ({ date: l.date, lieu: l.lieu, avis: nb(l.avis), suivi: l.suivi, suiviP: l.suiviP, niveau: l.niveau })),
    moyenneSuivi: reference.renseignes ? reference.pOrientation : null,
    note: `Chiffres établis à partir des avis rendus par les dermatologues du réseau AvisDoc lors des journées citées. Moyenne AvisDoc : l'ensemble des avis rendus lors des journées de dépistage (${nb(reference.renseignes)} avis). Ce bilan ne contient aucune donnée individuelle ; il n'est établi qu'au-delà de ${SEUIL_RAPPORT} avis, pour qu'aucun chiffre ne permette d'identifier une personne.`,
    moisEdition: capitaliser(new Date().toLocaleDateString("fr-FR", { month: "long", year: "numeric" })),
  };
}

const capitaliser = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** Nom du fichier et titre de l'onglet : « AvisDoc - Bilan des journées - client - devis - date ». */
function nomDuRapport(portee: Portee): string {
  const auj = new Date().toISOString().slice(0, 10);
  const j = portee.journees[0];
  const morceaux = portee.uneJournee
    ? ["AvisDoc", "Bilan de la journée", portee.titre, j?.date, j?.lieu]
    : [
        "AvisDoc",
        "Bilan des journées",
        portee.titre,
        portee.sousTitre.replace(/^Devis /, ""),
        portee.periode ? `${portee.periode.du ?? "debut"} au ${portee.periode.au ?? auj}` : auj,
      ];
  return morceaux
    .filter(Boolean)
    .join(" - ")
    .replace(/[\\/:*?"<>|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

type Ligne = { j: JourneeDepistage; avis: Expertise[] };

/** Une ligne du tableau « Les journées » : une journée, ou la journée principale d'un regroupement et ses créneaux. */
interface LigneTableau {
  cle: string;
  date: string;
  lieu: string;
  avis: number;
  /** Patients nécessitant un suivi, « n · x % » ; « — » sur 20 dossiers ou moins (AIPD). */
  suivi: string;
  /** Part des avis orientant vers un dermatologue (%), null si masquée. */
  suiviP: number | null;
  /** 1 : créneau d'une journée regroupée, affiché sous sa journée principale. */
  niveau: 0 | 1;
}

/**
 * Patients nécessitant un suivi : avis qui conseillent une consultation ou une exérèse, sur les avis
 * dont la recommandation est renseignée. Rien sur 20 dossiers ou moins : règle de l'AIPD.
 */
function suiviDe(avis: Expertise[]): { suivi: string; suiviP: number | null } {
  const uniques = [...new Map(avis.map((e) => [e.id, e])).values()];
  if (!rapportPossible(uniques.length)) return { suivi: "—", suiviP: null };
  let n = 0;
  let renseignes = 0;
  for (const e of uniques) {
    const i = issueDe(e);
    if (!i) continue;
    renseignes++;
    if (i !== "non-indispensable") n++;
  }
  return renseignes ? { suivi: `${nb(n)} · ${pct(n, renseignes)} %`, suiviP: (n / renseignes) * 100 } : { suivi: "—", suiviP: null };
}

const compterAvis = (ls: Ligne[]) => new Set(ls.flatMap((l) => l.avis.map((e) => e.id))).size;

function tableauJournees(lignes: Ligne[]): LigneTableau[] {
  const parJ = new Map(lignes.map((l) => [l.j, l]));
  return blocsJournees(lignes.map((l) => l.j)).flatMap((b) => {
    const ls = b.journees.map((j) => parJ.get(j) as Ligne);
    if (ls.length === 1) return [{ cle: cleJournee(ls[0].j), date: jourCourt(ls[0].j.date), lieu: ls[0].j.lieu, avis: ls[0].avis.length, ...suiviDe(ls[0].avis), niveau: 0 as const }];
    const debut = ls[0].j.date;
    const fin = ls[ls.length - 1].j.date;
    const lieux = [...new Set(ls.map((l) => l.j.lieu))];
    const principale: LigneTableau = {
      cle: b.groupe,
      date: datesRegroupement([debut, fin]),
      lieu: `${lieux[0]}${lieux.length > 1 ? ` (+${lieux.length - 1})` : ""} · ${ls.length} créneaux`,
      avis: compterAvis(ls),
      ...suiviDe(ls.flatMap((l) => l.avis)),
      niveau: 0,
    };
    return [principale, ...ls.map((l, i) => ({ cle: `${b.groupe}#${i}`, date: jourCourt(l.j.date), lieu: l.j.lieu, avis: l.avis.length, ...suiviDe(l.avis), niveau: 1 as const }))];
  });
}

/** Journées réalisées, au sens du regroupement (même client, même ville = une journée). */
const nbRealisees = (lignes: Ligne[]) => blocsJournees(lignes.map((l) => l.j)).length;

interface Portee {
  titre: string;
  sousTitre: string;
  journees: JourneeDepistage[];
  uneJournee: boolean;
  /** Période choisie dans la Vue globale, si elle a été restreinte. */
  periode?: { du: string | null; au: string | null };
}

function Page({ portee, lignes, avis, dateExport, reference }: { portee: Portee; lignes: Ligne[]; avis: Expertise[]; dateExport: string; reference: Repartition }) {
  const besoins = besoinsDe(avis, reference);
  const r = resumer(avis);
  const n = { non: 0, consult: 0, exerese: 0 };
  for (const e of avis) {
    const i = issueDe(e);
    if (i === "non-indispensable") n.non++;
    else if (i === "consultation") n.consult++;
    else if (i === "exerese") n.exerese++;
  }
  const [pNon, pConsult, pExerese] = centPourCent([n.non, n.consult, n.exerese]);
  const debut = lignes[0]?.j.date ?? "";
  const fin = lignes[lignes.length - 1]?.j.date ?? "";
  const edite = new Date().toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
  const moisEdition = new Date().toLocaleDateString("fr-FR", { month: "long", year: "numeric" });
  // Un délai n'est montré que s'il repose sur assez d'avis mesurés.
  const delaiFiable = r.delais.mesures > SEUIL_RAPPORT && r.delais.mediane !== null;

  const recos = [
    { label: "Consultation dermatologique non indispensable", n: n.non, p: pNon, couleur: C.cyan, reference: 100 - reference.pOrientation },
    { label: "Consultation dermatologique conseillée", n: n.consult, p: pConsult, couleur: C.marine, reference: reference.pConsultation },
    { label: "Exérèse indispensable", n: n.exerese, p: pExerese, couleur: C.orange, reference: reference.pExerese },
  ];

  return (
    <div
      className="rapport-page"
      style={{
        width: "210mm",
        minHeight: "297mm",
        margin: "0 auto",
        background: "#fff",
        color: C.marine,
        fontFamily: SANS,
        boxShadow: "0 10px 40px rgba(20,42,51,.15)",
        padding: "16mm 16mm 12mm",
        boxSizing: "border-box",
        display: "flex",
        flexDirection: "column",
      }}
    >
      {/* En-tête */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <img src={logo} alt="AvisDoc" style={{ height: 44 }} />
        <div style={{ fontSize: 10, color: C.taupe, textAlign: "right" }}>
          Édité le {edite}
          {dateExport && (
            <>
              <br />
              Données arrêtées au {jourLong(dateExport)}
            </>
          )}
        </div>
      </div>

      <div style={{ marginTop: "12mm", fontSize: 10.5, fontWeight: 700, letterSpacing: "0.18em", color: C.orange }}>
        BILAN {portee.uneJournee ? "DE LA JOURNÉE" : "DES JOURNÉES"} DE DÉPISTAGE
      </div>
      <h1 style={{ fontFamily: SERIF, fontWeight: 600, fontSize: 30, lineHeight: 1.15, margin: "6px 0 4px" }}>{portee.titre}</h1>
      <div style={{ fontSize: 12.5, color: C.ardoise }}>
        {[portee.sousTitre, !portee.uneJournee && debut ? (debut === fin ? jourLong(debut) : `du ${jourLong(debut)} au ${jourLong(fin)}`) : ""].filter(Boolean).join(" · ")}
      </div>

      {/* Chiffres clés */}
      <div className="rapport-bloc" style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 10, marginTop: "9mm" }}>
        {(
          [
            [nb(r.total), "avis dermatologiques rendus"],
            [portee.uneJournee ? `${nb(r.requis.length)}` : nb(nbRealisees(lignes)), portee.uneJournee ? "dermatologue(s) mobilisé(s)" : "journées réalisées"],
            [`${pNon} %`, "des avis sans consultation nécessaire"],
            [`${pConsult + pExerese} %`, "des avis orientant vers un dermatologue"],
          ] as const
        ).map(([v, l]) => (
          <div key={l} style={{ background: C.creme, border: "1px solid #ECE6DC", borderRadius: 12, padding: "12px 12px 10px" }}>
            <div style={{ fontFamily: SERIF, fontSize: 30, fontWeight: 600, color: C.cyan, lineHeight: 1 }}>{v}</div>
            <div style={{ marginTop: 6, fontSize: 10.5, color: C.ardoise, lineHeight: 1.3 }}>{l}</div>
          </div>
        ))}
      </div>

      {/* Besoins de nouvelles consultations : mis en avant, avec la moyenne AvisDoc en référence */}
      {besoins && (
        <div className="rapport-bloc" style={{ marginTop: "6mm", background: "#FDF1EA", border: "1px solid #F6D3BE", borderRadius: 14, padding: "14px 16px", display: "grid", gridTemplateColumns: "1.25fr 1fr 1fr", gap: 16 }}>
          <div>
            <div style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: "0.14em", color: C.orange }}>BESOINS DE NOUVELLES CONSULTATIONS</div>
            <div style={{ display: "flex", alignItems: "baseline", gap: 8, marginTop: 6 }}>
              <span style={{ fontFamily: SERIF, fontSize: 38, fontWeight: 600, color: C.orange, lineHeight: 1 }}>{nb(besoins.total.n)}</span>
              <span style={{ fontSize: 11.5, lineHeight: 1.3 }}>personnes orientées vers un dermatologue</span>
            </div>
            <div style={{ marginTop: 6, fontSize: 11.5, fontWeight: 700 }}>{Math.round(besoins.total.p)} % des avis</div>
            <div style={{ fontSize: 10.5, color: C.ardoise }}>
              Moyenne AvisDoc : {Math.round(besoins.total.reference)} % · {ecartMoyenne(besoins.total.p, besoins.total.reference)}
            </div>
          </div>
          {(
            [
              ["Consultation dermatologique conseillée", besoins.consultation],
              ["Exérèse indispensable", besoins.exerese],
            ] as const
          ).map(([libelle, v]) => (
            <div key={libelle} style={{ borderLeft: "1px solid #F6D3BE", paddingLeft: 14 }}>
              <div style={{ fontFamily: SERIF, fontSize: 26, fontWeight: 600, lineHeight: 1, marginTop: 14 }}>{Math.round(v.p)} %</div>
              <div style={{ marginTop: 4, fontSize: 11 }}>{libelle} ({nb(v.n)} avis)</div>
              <div style={{ marginTop: 2, fontSize: 10.5, color: C.ardoise }}>Moyenne AvisDoc : {Math.round(v.reference)} %</div>
            </div>
          ))}
        </div>
      )}

      {/* Recommandations */}
      <Section numero="01" titre="Ce que les dermatologues ont recommandé" />
      <div style={{ display: "flex", height: 16, borderRadius: 8, overflow: "hidden", gap: 2 }}>
        {recos.filter((x) => x.n > 0).map((x) => (
          <div key={x.label} style={{ flex: x.n, background: x.couleur }} />
        ))}
      </div>
      <div style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 6 }}>
        {recos.map((x) => (
          <div key={x.label} style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 12 }}>
            <span style={{ width: 10, height: 10, borderRadius: 2, background: x.couleur, flex: "none" }} />
            <span style={{ flex: 1 }}>{x.label}</span>
            <span style={{ fontSize: 10.5, color: C.taupe }}>moy. AvisDoc {Math.round(x.reference)} %</span>
            <span style={{ width: 44, textAlign: "right", fontWeight: 700 }}>{x.p} %</span>
            <span style={{ width: 70, textAlign: "right", color: C.ardoise }}>{nb(x.n)} avis</span>
          </div>
        ))}
      </div>
      <p className="rapport-bloc" style={{ marginTop: 10, fontSize: 11.5, color: C.ardoise, lineHeight: 1.45 }}>
        Dans {pNon} % des avis, le dermatologue a jugé qu'une consultation n'était pas nécessaire. Pour les {nb(n.consult + n.exerese)} autres, une consultation
        dermatologique a été conseillée{n.exerese ? `, dont ${nb(n.exerese)} avec une exérèse jugée indispensable` : ""}
        {r.delaiRecoMedian ? `, dans un délai médian de ${r.delaiRecoMedian} jours` : ""}.
      </p>

      {/* Délais */}
      {delaiFiable && (() => {
        const [fort, detail] = phrasesDelais({ p96: pct(r.delais.sous96h, r.delais.mesures), medianeH: Math.round(r.delais.mediane as number) });
        return (
          <div className="rapport-bloc" style={{ marginTop: 10, background: C.cyanClair, borderRadius: 10, padding: "6px 12px", fontSize: 11.5 }}>
            <strong style={{ color: C.marine }}>{fort}</strong>
            <span style={{ color: C.ardoise }}> · {detail}</span>
          </div>
        );
      })()}

      {/* Détail par journée */}
      {!portee.uneJournee && (
        <>
          <Section numero="02" titre="Les journées" />
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11.5 }}>
            <thead>
              <tr style={{ background: C.marine, color: "#fff" }}>
                <th style={{ textAlign: "left", padding: "6px 10px", fontWeight: 700 }}>Date</th>
                <th style={{ textAlign: "left", padding: "6px 10px", fontWeight: 700 }}>Lieu</th>
                <th style={{ textAlign: "left", padding: "6px 10px", fontWeight: 700 }}>vs moyenne AvisDoc</th>
                <th style={{ textAlign: "right", padding: "6px 10px", fontWeight: 700 }}>Suivi nécessaire</th>
                <th style={{ textAlign: "right", padding: "6px 10px", fontWeight: 700 }}>Avis rendus</th>
              </tr>
            </thead>
            <tbody>
              {tableauJournees(lignes).map((l, i) => (
                <tr
                  key={l.cle}
                  style={{
                    background: l.niveau ? "#fff" : i % 2 ? C.cyanClair : "#fff",
                    borderBottom: `1px solid ${C.filet}`,
                    color: l.niveau ? C.ardoise : C.marine,
                    fontSize: l.niveau ? 10.5 : undefined,
                  }}
                >
                  <td style={{ padding: l.niveau ? "3px 10px 3px 24px" : "5px 10px" }}>{l.niveau ? `└ ${l.date}` : l.date}</td>
                  <td style={{ padding: l.niveau ? "3px 10px" : "5px 10px" }}>{l.lieu}</td>
                  <td style={{ padding: l.niveau ? "3px 10px" : "5px 10px", width: 120 }}>
                    {l.suiviP !== null && reference.renseignes > 0 && <BarreMoyenne p={l.suiviP} reference={reference.pOrientation} fin={!!l.niveau} />}
                  </td>
                  <td style={{ padding: l.niveau ? "3px 10px" : "5px 10px", textAlign: "right", whiteSpace: "nowrap" }}>{l.suivi}</td>
                  <td style={{ padding: l.niveau ? "3px 10px" : "5px 10px", textAlign: "right", fontWeight: l.niveau ? 400 : 600 }}>{nb(l.avis)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {reference.renseignes > 0 && (
            <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 6, fontSize: 9.5, color: C.ardoise }}>
              <span style={{ display: "inline-block", width: 2, height: 10, background: C.marine }} />
              Moyenne AvisDoc : {Math.round(reference.pOrientation)} % des avis orientent vers un dermatologue
            </div>
          )}
        </>
      )}

      {/* Méthode + pied de page */}
      <div style={{ marginTop: "auto", paddingTop: "8mm" }}>
        <p style={{ fontSize: 9.5, fontStyle: "italic", color: C.taupe, lineHeight: 1.4, margin: "0 0 8px" }}>
          Chiffres établis à partir des avis rendus par les dermatologues du réseau AvisDoc lors des journées citées. Ce bilan ne contient aucune donnée
          individuelle ; il n'est établi qu'au-delà de {SEUIL_RAPPORT} avis, pour qu'aucun chiffre ne permette d'identifier une personne.
        </p>
        <div style={{ borderTop: `1px solid ${C.filet}`, paddingTop: 6, display: "flex", justifyContent: "space-between", fontSize: 10, color: C.taupe }}>
          <span>
            <b style={{ color: C.cyan }}>Avis</b>
            <b style={{ color: C.orange }}>Doc</b> · avisdoc.fr · La dermatologie n'attend pas.
          </span>
          <span style={{ textTransform: "capitalize" }}>{moisEdition}</span>
        </div>
      </div>
    </div>
  );
}

function Section({ numero, titre }: { numero: string; titre: string }) {
  return (
    <div style={{ marginTop: "9mm", marginBottom: 10 }}>
      <div style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: "0.18em", color: C.orange }}>{numero}</div>
      <h2 style={{ fontFamily: SERIF, fontWeight: 600, fontSize: 19, margin: "2px 0 0" }}>{titre}</h2>
    </div>
  );
}
