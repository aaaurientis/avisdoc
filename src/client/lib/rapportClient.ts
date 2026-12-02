// Espace client — rapport PDF d'une période : même mise en page que le rapport du Hub
// (src/admin/pages/journees/rapportPdf.ts), à partir du bilan agrégé calculé côté serveur.
import { centPourCent, COULEURS as C, type ContenuRapport } from "../../admin/pages/journees/rapportPdf";
import type { BilanPeriode, Moyenne } from "./journees";
import { SEUIL_AIPD } from "../../../supabase/functions/_shared/fiche-logistique";

const nb = (n: number) => n.toLocaleString("fr-FR");
const jourLong = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
const jourCourt = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" });
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
const capitaliser = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** null si le bilan ne peut pas être établi (≤ SEUIL_AIPD avis). */
export function contenuRapportClient(client: string, b: BilanPeriode, moyenne: Moyenne | null): ContenuRapport | null {
  const r = b.resultats;
  if (!r || !r.renseignes) return null;
  const [pNon, pConsult, pExerese] = centPourCent([r.nonIndispensable, r.consultation, r.exerese]);
  const orientes = r.consultation + r.exerese;
  const p = (n: number) => (n / r.renseignes) * 100;
  const dates = b.journees.map((j) => j.date).sort();
  const debut = b.du || dates[0] || "";
  const fin = b.au || dates[dates.length - 1] || "";
  const auj = new Date().toISOString().slice(0, 10);
  return {
    nomFichier: ["AvisDoc", "Bilan des journées", client, debut && `du ${debut}`, fin && `au ${fin}`, auj].filter(Boolean).join(" - "),
    kicker: "BILAN DES JOURNÉES DE DÉPISTAGE",
    titre: client,
    sousTitre: debut ? (debut === fin ? jourLong(debut) : `du ${jourLong(debut)} au ${jourLong(fin)}`) : "",
    edite: `Édité le ${new Date().toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" })}`,
    donneesArretees: null,
    chiffres: [
      [nb(b.avis), "avis dermatologiques rendus"],
      [nb(b.journees.length), "journées réalisées"],
      [`${pNon} %`, "des avis sans consultation nécessaire"],
      [`${pConsult + pExerese} %`, "des avis orientant vers un dermatologue"],
    ],
    recos: [
      { label: "Consultation dermatologique non indispensable", n: r.nonIndispensable, p: pNon, couleur: C.cyan, reference: moyenne ? 100 - moyenne.pOrientation : undefined },
      { label: "Consultation dermatologique conseillée", n: r.consultation, p: pConsult, couleur: C.marine, reference: moyenne?.pConsultation },
      { label: "Exérèse indispensable", n: r.exerese, p: pExerese, couleur: C.orange, reference: moyenne?.pExerese },
    ],
    besoins: moyenne
      ? {
          total: { n: orientes, p: p(orientes), reference: moyenne.pOrientation },
          consultation: { n: r.consultation, p: p(r.consultation), reference: moyenne.pConsultation },
          exerese: { n: r.exerese, p: p(r.exerese), reference: moyenne.pExerese },
          baseReference: moyenne.renseignes,
        }
      : null,
    texteRecos:
      `Dans ${pNon} % des avis, le dermatologue a jugé qu'une consultation n'était pas nécessaire. Pour les ${nb(orientes)} autres, une consultation dermatologique a été conseillée` +
      (r.exerese ? `, dont ${nb(r.exerese)} avec une exérèse jugée indispensable` : "") +
      ".",
    delais: b.delais
      ? [
          [`${Math.round(b.delais.medianeH)} h`, "délai médian entre la demande et l'avis"],
          [`${pct(b.delais.sous24h, b.delais.mesures)} %`, "des avis rendus en moins de 24 h"],
          [`${pct(b.delais.sous48h, b.delais.mesures)} %`, "des avis rendus en moins de 48 h"],
        ]
      : null,
    journees: b.journees.map((j) => ({ date: jourCourt(j.date), lieu: j.lieu, avis: nb(j.avis) })),
    note:
      "Chiffres établis à partir des avis rendus par les dermatologues du réseau AvisDoc lors des journées citées." +
      (moyenne ? ` Moyenne AvisDoc : l'ensemble des avis rendus lors des journées de dépistage (${nb(moyenne.renseignes)} avis).` : "") +
      ` Ce bilan ne contient aucune donnée individuelle ; il n'est établi qu'au-delà de ${SEUIL_AIPD} avis, pour qu'aucun chiffre ne permette d'identifier une personne.`,
    moisEdition: capitaliser(new Date().toLocaleDateString("fr-FR", { month: "long", year: "numeric" })),
  };
}
