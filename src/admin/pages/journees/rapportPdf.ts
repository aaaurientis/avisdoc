// Rapport client — le PDF, dessiné directement (jsPDF) avec les polices de la charte intégrées.
//
// Photographier la page (html2canvas) décalait le texte sous Safari : chiffres qui descendaient sur
// leur libellé, texte collé au bas des lignes du tableau. Ici chaque élément est placé au millimètre :
// alignements exacts dans tous les navigateurs, texte sélectionnable, fichier léger.
// Polices et bibliothèque ne sont chargées qu'à la fabrication du PDF.

import nr600 from "@/admin/assets/fonts/NR-600.ttf?url";
import hg400 from "@/admin/assets/fonts/HG-400.ttf?url";
import hg700 from "@/admin/assets/fonts/HG-700.ttf?url";
import hgi400 from "@/admin/assets/fonts/HGI-400.ttf?url";
import logoUrl from "@/assets/avisdoc-logo.png";
import type { jsPDF as JsPDF } from "jspdf";
import { TRANCHES_AGE_RAPPORT, type BilanPatients } from "../../../../supabase/functions/_shared/bilan-patients";

/** Charte AvisDoc. */
export const COULEURS = {
  creme: "#F7F4EF",
  marine: "#142A33",
  cyan: "#0CA6DF",
  orange: "#EC7735",
  ardoise: "#5C6A6E",
  filet: "#E3DCD2",
  cyanClair: "#EAF6FB",
  taupe: "#9A8E7F",
  carte: "#ECE6DC",
};

/** Besoins de nouvelles consultations, en patients (dédupliqués sur chaque journée). */
export interface Besoins {
  /** Patients dont l'avis porte une recommandation : base des pourcentages. */
  base: number;
  /** Orientés vers un professionnel de santé (consultation conseillée ou exérèse). */
  orientes: { n: number; p: number };
  /** Dont une exérèse jugée indispensable (part de tous les patients de la base). */
  exerese: { n: number; p: number };
}

/** Profil des patients : parts (%) par sexe et par tranche d'âge. */
export interface Profil {
  patients: number;
  sexe: { label: string; p: number }[];
  ages: { label: string; p: number }[];
}

export function besoinsPatients(b: BilanPatients | null | undefined): Besoins | null {
  if (!b?.renseignes) return null;
  const p = (n: number) => Math.round((n / b.renseignes) * 100);
  return { base: b.renseignes, orientes: { n: b.orientes, p: p(b.orientes) }, exerese: { n: b.exerese, p: p(b.exerese) } };
}

export function profilPatients(b: BilanPatients | null | undefined): Profil | null {
  if (!b?.patients) return null;
  const sexe = [
    ["Femmes", b.sexe.femmes],
    ["Hommes", b.sexe.hommes],
    ["Non renseigné", b.sexe.inconnu],
  ] as const;
  const ps = centPourCent(sexe.map(([, n]) => n));
  const pa = centPourCent(b.ages);
  return {
    patients: b.patients,
    sexe: sexe.map(([label], i) => ({ label, p: ps[i], n: sexe[i][1] })).filter((x) => x.n > 0).map(({ label, p }) => ({ label, p })),
    // Tranches toujours montrées, sauf « Âge inconnu » quand elle est vide.
    ages: TRANCHES_AGE_RAPPORT.map((label, i) => ({ label, p: pa[i], n: b.ages[i] })).filter((x, i) => i < 5 || x.n > 0).map(({ label, p }) => ({ label, p })),
  };
}

/** Colonnes « Patients vus », « Suivi nécessaire » et « % » d'une ligne du tableau des journées. */
export function colonnesSuivi(s: { patients: number; orientes: number; renseignes: number }, visible: boolean): { patients: string; suivi: string; suiviP: string } {
  const nb = (n: number) => n.toLocaleString("fr-FR");
  if (!visible || !s.renseignes) return { patients: nb(s.patients), suivi: "—", suiviP: "—" };
  return { patients: nb(s.patients), suivi: nb(s.orientes), suiviP: `${Math.round((s.orientes / s.renseignes) * 100)} %` };
}

/** Pourcentages arrondis dont la somme fait exactement 100 (méthode du plus fort reste). */
export function centPourCent(valeurs: number[]): number[] {
  const total = valeurs.reduce((s, v) => s + v, 0);
  if (!total) return valeurs.map(() => 0);
  const bruts = valeurs.map((v) => (v / total) * 100);
  const arrondis = bruts.map(Math.floor);
  let reste = 100 - arrondis.reduce((s, v) => s + v, 0);
  for (const i of bruts.map((b, i) => [b - Math.floor(b), i]).sort((a, b) => b[0] - a[0]).map(([, i]) => i)) {
    if (reste-- <= 0) break;
    arrondis[i]++;
  }
  return arrondis;
}
/** En-têtes du tableau du rapport client. */
export const ENTETES_JOURNEES: [string, string, string, string, string] = ["Requérant / journée", "Lieu", "Patients vus", "Suivi nécessaire", "%"];

/** Tout ce que le rapport affiche, calculé une fois (page et PDF disent la même chose). */
export interface ContenuRapport {
  nomFichier: string;
  kicker: string;
  titre: string;
  sousTitre: string;
  edite: string;
  donneesArretees: string | null;
  chiffres: [string, string][];
  /** Besoins de nouvelles consultations, en patients. */
  besoins: Besoins | null;
  /** Profil des patients de toute la sélection. */
  profil: Profil | null;
  /** Absent pour le rapport d'une seule journée. `niveau` 1 : créneau d'une journée regroupée. */
  journees: { date: string; lieu: string; patients: string; suivi: string; suiviP: string; niveau?: 0 | 1 }[] | null;
  /** Titre du tableau (« Les journées » par défaut). */
  titreTableau?: string;
  /** En-têtes des cinq colonnes du tableau (par défaut : requérant / journée, lieu, patients vus, suivi, %). */
  entetes?: [string, string, string, string, string];
  note: string;
  moisEdition: string;
}

// ── Mise en page (mm, A4 portrait) ───────────────────────────────────────────
const L = 16; // marge gauche
const R = 194; // bord droit (210 − 16)
const LARGEUR = R - L;
const BAS = 278; // dernière ligne utile au-dessus du pied de page
const pt = (mm: number) => mm; // lisibilité : les tailles de police sont en points

/** Les espaces insécables de toLocaleString (fr) n'existent pas dans toutes les polices. */
const net = (s: string) => s.replace(/[\u00a0\u202f]/g, " ");

async function enBase64(url: string): Promise<string> {
  const octets = new Uint8Array(await (await fetch(url)).arrayBuffer());
  let binaire = "";
  for (let i = 0; i < octets.length; i += 0x8000) binaire += String.fromCharCode(...octets.subarray(i, i + 0x8000));
  return btoa(binaire);
}

async function dimensionsImage(url: string): Promise<{ l: number; h: number }> {
  return new Promise((ok) => {
    const img = new Image();
    img.onload = () => ok({ l: img.naturalWidth, h: img.naturalHeight });
    img.onerror = () => ok({ l: 1, h: 1 });
    img.src = url;
  });
}

export async function fabriquerPdfRapport(c: ContenuRapport): Promise<Blob> {
  const [{ jsPDF }, polices, logo, dims] = await Promise.all([
    import("jspdf"),
    Promise.all([nr600, hg400, hg700, hgi400].map(enBase64)),
    enBase64(logoUrl),
    dimensionsImage(logoUrl),
  ]);
  const doc: JsPDF = new jsPDF({ unit: "mm", format: "a4", compress: true });
  const noms = ["NR600", "HG400", "HG700", "HGI400"];
  noms.forEach((n, i) => {
    doc.addFileToVFS(`${n}.ttf`, polices[i]);
    doc.addFont(`${n}.ttf`, n, "normal");
  });

  const police = (nom: string, taille: number, couleur: string) => {
    doc.setFont(nom, "normal");
    doc.setFontSize(pt(taille));
    doc.setTextColor(couleur);
  };
  const texte = (t: string, x: number, y: number, opts: { align?: "left" | "right" | "center"; espacement?: number } = {}) => {
    doc.setCharSpace(opts.espacement ?? 0);
    doc.text(net(t), x, y, { align: opts.align ?? "left", baseline: "alphabetic" });
    doc.setCharSpace(0);
  };
  /** Paragraphe : renvoie la hauteur occupée. */
  const paragraphe = (t: string, x: number, y: number, largeur: number, interligne: number) => {
    const lignes = doc.splitTextToSize(net(t), largeur) as string[];
    lignes.forEach((l, i) => doc.text(l, x, y + i * interligne, { baseline: "alphabetic" }));
    return lignes.length * interligne;
  };
  const carte = (x: number, y: number, l: number, h: number, fond: string, bord?: string) => {
    doc.setFillColor(fond);
    if (bord) {
      doc.setDrawColor(bord);
      doc.setLineWidth(0.25);
    }
    doc.roundedRect(x, y, l, h, 2.6, 2.6, bord ? "FD" : "F");
  };
  const piedDePage = () => {
    doc.setDrawColor(COULEURS.filet);
    doc.setLineWidth(0.25);
    doc.line(L, 284, R, 284);
    police("HG700", 7.5, COULEURS.cyan);
    texte("Avis", L, 288.5);
    const lAvis = doc.getTextWidth("Avis");
    police("HG700", 7.5, COULEURS.orange);
    texte("Doc", L + lAvis, 288.5);
    const lDoc = doc.getTextWidth("Doc");
    police("HG400", 7.5, COULEURS.taupe);
    texte(" · avisdoc.fr · La dermatologie n'attend pas.", L + lAvis + lDoc, 288.5);
    texte(c.moisEdition, R, 288.5, { align: "right" });
  };
  const titreSection = (numero: string, titre: string, y: number) => {
    police("HG700", 7, COULEURS.orange);
    texte(numero, L, y, { espacement: 0.5 });
    police("NR600", 15, COULEURS.marine);
    texte(titre, L, y + 6.2);
    return y + 10;
  };

  // ── En-tête ──
  const hLogo = 12;
  doc.addImage(`data:image/png;base64,${logo}`, "PNG", L, 13, (hLogo * dims.l) / dims.h, hLogo);
  police("HG400", 7.5, COULEURS.taupe);
  texte(c.edite, R, 17, { align: "right" });
  if (c.donneesArretees) texte(c.donneesArretees, R, 20.8, { align: "right" });

  let y = 40;
  police("HG700", 8, COULEURS.orange);
  texte(c.kicker, L, y, { espacement: 0.55 });
  y += 9;
  police("NR600", 23, COULEURS.marine);
  const lignesTitre = doc.splitTextToSize(net(c.titre), LARGEUR) as string[];
  lignesTitre.forEach((l, i) => doc.text(l, L, y + i * 9, { baseline: "alphabetic" }));
  y += (lignesTitre.length - 1) * 9 + 6;
  police("HG400", 9.5, COULEURS.ardoise);
  y += paragraphe(c.sousTitre, L, y, LARGEUR, 4.4);

  // ── Chiffres clés : une carte par chiffre (5) ──
  y += 5;
  const ecart = 3;
  const nCartes = Math.max(1, c.chiffres.length);
  const lCarte = (LARGEUR - (nCartes - 1) * ecart) / nCartes;
  const hCarte = 23;
  c.chiffres.forEach(([valeur, libelle], i) => {
    const x = L + i * (lCarte + ecart);
    carte(x, y, lCarte, hCarte, COULEURS.creme, COULEURS.carte);
    police("NR600", 21, COULEURS.cyan);
    texte(valeur, x + 3.6, y + 10.2);
    police("HG400", 7.6, COULEURS.ardoise);
    paragraphe(libelle, x + 3.6, y + 15.2, lCarte - 7, 3.4);
  });
  y += hCarte + 6;

  // ── Besoins de nouvelles consultations (mis en avant) ──
  if (c.besoins) {
    const b = c.besoins;
    const hB0 = 30;
    carte(L, y, LARGEUR, hB0, "#FDF1EA", "#F6D3BE");
    police("HG700", 7, COULEURS.orange);
    texte("BESOINS DE NOUVELLES CONSULTATIONS", L + 5, y + 6.5, { espacement: 0.4 });
    const lGauche = 104;
    police("NR600", 26, COULEURS.orange);
    texte(`${b.orientes.p} %`, L + 5, y + 18);
    const lNombre = doc.getTextWidth(net(`${b.orientes.p} %`));
    police("HG400", 8.6, COULEURS.marine);
    paragraphe("des patients orientés vers un professionnel de santé", L + 8 + lNombre, y + 13.8, lGauche - lNombre - 14, 3.7);
    police("HG400", 7.8, COULEURS.ardoise);
    texte(`${b.orientes.n.toLocaleString("fr-FR")} patients sur ${b.base.toLocaleString("fr-FR")}`, L + 5, y + 25.5);
    const xCol = L + lGauche + 4;
    doc.setDrawColor("#F6D3BE");
    doc.setLineWidth(0.3);
    doc.line(xCol - 3, y + 10, xCol - 3, y + hB0 - 4);
    police("HG400", 8, COULEURS.marine);
    texte("dont", xCol + 2, y + 12.5);
    police("NR600", 18, COULEURS.marine);
    texte(`${b.exerese.p} %`, xCol + 2, y + 19.5);
    police("HG400", 7.8, COULEURS.marine);
    paragraphe(`avec une exérèse indispensable (${b.exerese.n.toLocaleString("fr-FR")} patients)`, xCol + 2, y + 24.2, R - 5 - xCol - 2, 3.3);
    y += hB0 + 9;
  } else {
    y += 4;
  }

  // La note de méthode, mesurée d'avance : elle doit tenir sous le tableau.
  police("HGI400", 7.2, COULEURS.taupe);
  const lignesNote = doc.splitTextToSize(net(c.note), LARGEUR) as string[];
  const hNote = lignesNote.length * 3.3;
  let numero = 1;

  // ── Profil des patients : sexe et tranche d'âge, deux colonnes de barres ──
  if (c.profil) {
    const pr = c.profil;
    const hLigneP = 5.2;
    const hProfil = 10 + 6 + Math.max(pr.sexe.length, pr.ages.length) * hLigneP;
    if (y + hProfil > BAS) {
      piedDePage();
      doc.addPage();
      y = 18;
    }
    y = titreSection(`0${numero++}`, "Profil des patients", y);
    const lColP = (LARGEUR - 10) / 2;
    const colonne = (titre: string, parts: { label: string; p: number }[], x0: number) => {
      police("HG700", 7.6, COULEURS.ardoise);
      texte(titre.toUpperCase(), x0, y + 1, { espacement: 0.3 });
      parts.forEach((part, i) => {
        const yl = y + 7 + i * hLigneP;
        police("HG400", 8.4, COULEURS.marine);
        texte(part.label, x0, yl);
        const xb = x0 + 30;
        const lb = lColP - 30 - 13;
        doc.setFillColor(COULEURS.filet);
        doc.roundedRect(xb, yl - 2.3, lb, 2.4, 1.2, 1.2, "F");
        if (part.p > 0) {
          doc.setFillColor(COULEURS.cyan);
          doc.roundedRect(xb, yl - 2.3, Math.max(2.4, (part.p / 100) * lb), 2.4, 1.2, 1.2, "F");
        }
        police("HG700", 8.4, COULEURS.marine);
        texte(`${part.p} %`, x0 + lColP, yl, { align: "right" });
      });
    };
    colonne("Sexe", pr.sexe, L);
    colonne("Tranche d'âge", pr.ages, L + lColP + 10);
    y += 7 + Math.max(pr.sexe.length, pr.ages.length) * hLigneP;
    police("HG400", 7.4, COULEURS.ardoise);
    texte(`Sur ${pr.patients.toLocaleString("fr-FR")} patients vus.`, L, y + 1);
    y += 4;
  }

  // ── Journées : tableau par journée puis par requérant, sur plusieurs pages si besoin ──
  if (c.journees?.length) {
    y += 9;
    if (y + 26 > BAS) {
      piedDePage();
      doc.addPage();
      y = 18;
    }
    y = titreSection(`0${numero++}`, c.titreTableau ?? "Les journées", y);
    const [e1, e2, e3, e4, e5] = c.entetes ?? ENTETES_JOURNEES;
    const colLieu = L + 42;
    const xPatients = R - 62;
    const xSuivi = R - 24;
    const hEntete = 7;
    const hLigne = 6.2;
    const entete = () => {
      doc.setFillColor(COULEURS.marine);
      doc.rect(L, y, LARGEUR, hEntete, "F");
      police("HG700", 8.3, "#ffffff");
      const yt = y + hEntete / 2 + 1.1; // centré verticalement
      texte(e1, L + 3, yt);
      texte(e2, colLieu, yt);
      texte(e3, xPatients, yt, { align: "right" });
      texte(e4, xSuivi, yt, { align: "right" });
      texte(e5, R - 3, yt, { align: "right" });
      y += hEntete;
    };
    entete();
    // Tout tient sur la page sauf la note ? Les 3 dernières lignes passent avec elle à la page
    // suivante, plutôt qu'une page qui ne porterait que la note.
    const n = c.journees.length;
    const capacite = Math.floor((BAS - y) / hLigne);
    const toutTient = n <= capacite && y + n * hLigne + 8 + hNote <= BAS;
    const coupure = !toutTient && n <= capacite ? Math.max(1, n - 3) : -1;
    let rang = 0;
    c.journees.forEach((j, i) => {
      if (i === coupure || y + hLigne > BAS) {
        piedDePage();
        doc.addPage();
        y = 18;
        entete();
      }
      const sous = j.niveau === 1;
      if (!sous) rang++;
      doc.setFillColor(!sous && rang % 2 === 0 ? COULEURS.cyanClair : "#ffffff");
      doc.rect(L, y, LARGEUR, hLigne, "F");
      doc.setDrawColor(COULEURS.filet);
      doc.setLineWidth(0.2);
      doc.line(L, y + hLigne, R, y + hLigne);
      const yt = y + hLigne / 2 + 1.1;
      police("HG400", sous ? 7.6 : 8.5, sous ? COULEURS.ardoise : COULEURS.marine);
      texte(net(sous ? `- ${j.date}` : j.date), sous ? L + 7 : L + 3, yt);
      const lieu = doc.splitTextToSize(net(j.lieu), xPatients - 22 - colLieu)[0] as string;
      if (lieu) texte(lieu, colLieu, yt);
      texte(j.patients, xPatients, yt, { align: "right" });
      texte(j.suivi, xSuivi, yt, { align: "right" });
      police(sous ? "HG400" : "HG700", sous ? 7.6 : 8.5, sous ? COULEURS.ardoise : COULEURS.marine);
      texte(j.suiviP, R - 3, yt, { align: "right" });
      y += hLigne;
    });
  }

  // ── Méthode, en bas de la dernière page ──
  police("HGI400", 7.2, COULEURS.taupe);
  if (y + 8 + hNote > BAS) {
    piedDePage();
    doc.addPage();
    y = 18;
  }
  const yNote = Math.max(y + 8, BAS - hNote + 2);
  lignesNote.forEach((l, i) => doc.text(l, L, yNote + i * 3.3, { baseline: "alphabetic" }));
  piedDePage();

  doc.setProperties({ title: c.nomFichier, creator: "AvisDoc", author: "AvisDoc" });
  return doc.output("blob");
}
