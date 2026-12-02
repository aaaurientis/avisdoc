// Attestation de vigilance URSSAF : valable 6 mois à compter de sa date (mise à jour).

/** Fin de validité : date de l'attestation + 6 mois (AAAA-MM-JJ). */
export function finUrssaf(dateAttestation: string): string {
  const d = new Date(`${dateAttestation.slice(0, 10)}T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + 6);
  return d.toISOString().slice(0, 10);
}

/** Problème éventuel sur la date déclarée (null si elle convient). */
export function problemeDateUrssaf(dateAttestation: unknown, aujourdhui = new Date()): string | null {
  if (typeof dateAttestation !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(dateAttestation)) {
    return "Indiquez la date de l'attestation.";
  }
  const jour = aujourdhui.toISOString().slice(0, 10);
  if (dateAttestation > jour) return "La date de l'attestation ne peut pas être dans le futur.";
  if (finUrssaf(dateAttestation) < jour) {
    return "Cette attestation a plus de 6 mois : téléchargez une attestation à jour sur urssaf.fr.";
  }
  return null;
}
