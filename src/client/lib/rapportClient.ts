// Espace client — rapport PDF d'une période : même mise en page que le rapport du Hub
// (src/admin/pages/journees/rapportPdf.ts), à partir du bilan agrégé calculé côté serveur.
import { besoinsPatients, colonnesSuivi, profilPatients, type ContenuRapport } from "../../admin/pages/journees/rapportPdf";
import type { BilanPeriode } from "./journees";
import { SEUIL_AIPD } from "../../../supabase/functions/_shared/fiche-logistique";

const nb = (n: number) => n.toLocaleString("fr-FR");
const jourLong = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
const jourCourt = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" });
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
const capitaliser = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** null si le bilan ne peut pas être établi (≤ SEUIL_AIPD avis). */
export function contenuRapportClient(client: string, b: BilanPeriode): ContenuRapport | null {
  if (!b.resultats || !b.resultats.renseignes) return null;
  const dates = b.journees.map((j) => j.date).sort();
  const debut = b.du || dates[0] || "";
  const fin = b.au || dates[dates.length - 1] || "";
  const auj = new Date().toISOString().slice(0, 10);
  const ligne = (patients: number | undefined, avis: number, suivi: { orientes: number; renseignes: number } | null | undefined) =>
    colonnesSuivi({ patients: patients ?? avis, orientes: suivi?.orientes ?? 0, renseignes: suivi?.renseignes ?? 0 }, !!suivi);
  return {
    nomFichier: ["AvisDoc", "Bilan des journées", client, debut && `du ${debut}`, fin && `au ${fin}`, auj].filter(Boolean).join(" - "),
    kicker: "BILAN DES JOURNÉES DE DÉPISTAGE",
    titre: client,
    sousTitre: debut ? (debut === fin ? jourLong(debut) : `du ${jourLong(debut)} au ${jourLong(fin)}`) : "",
    edite: `Édité le ${new Date().toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" })}`,
    donneesArretees: null,
    chiffres: [
      [nb(b.patients ?? b.avis), "patients vus"],
      [nb(b.avis), "avis dermatologiques rendus"],
      [nb(b.journees.length), b.journees.length > 1 ? "journées réalisées" : "journée réalisée"],
      ...(b.requerantsMobilises !== undefined ? [[nb(b.requerantsMobilises), b.requerantsMobilises > 1 ? "requérants mobilisés" : "requérant mobilisé"] as [string, string]] : []),
      [b.delais ? `${pct(b.delais.sous96h, b.delais.mesures)} %` : "—", "des avis rendus en moins de 96 h"],
    ],
    besoins: besoinsPatients(b.bilanPatients),
    profil: profilPatients(b.bilanPatients),
    // Groupé par requérant (anonymisé), à défaut (serveur pas encore déployé) une ligne par journée.
    journees: b.requerants
      ? b.requerants.flatMap((r) => [
          { date: r.libelle, lieu: `${r.journees.length} journée${r.journees.length > 1 ? "s" : ""}`, ...ligne(r.patients, 0, r.suivi), niveau: 0 as const },
          ...r.journees.map((j) => ({ date: jourCourt(j.date), lieu: j.lieu, ...ligne(j.patients, 0, j.suivi), niveau: 1 as const })),
        ])
      : b.journees.map((j) => ({ date: jourCourt(j.date), lieu: j.lieu, ...ligne(j.patients, j.avis, j.suivi), niveau: 0 as const })),
    note:
      "Chiffres établis à partir des avis rendus par les dermatologues du réseau AvisDoc lors des journées citées. Patients comptés une fois par journée ; " +
      "un patient est orienté vers un professionnel de santé quand l'avis conseille une consultation ou une exérèse. Requérants numérotés, sans leur nom. " +
      `Ce bilan ne contient aucune donnée individuelle ; il n'est établi qu'au-delà de ${SEUIL_AIPD} avis, et le suivi d'une ligne n'est montré qu'au-delà de ${SEUIL_AIPD} avis, pour qu'aucun chiffre ne permette d'identifier une personne.`,
    moisEdition: capitaliser(new Date().toLocaleDateString("fr-FR", { month: "long", year: "numeric" })),
  };
}
