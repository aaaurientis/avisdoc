// Attestation d'inscription à l'Ordre : renouvelée chaque année (cotisation annuelle).
// L'attestation porte sur une année civile et vaut jusqu'au 31 décembre de cette année.
// Années acceptées : l'année précédente, l'année en cours et la suivante (l'attestation
// de l'année suivante est souvent délivrée dès décembre).

export function anneesOrdre(aujourdhui = new Date()): number[] {
  const y = aujourdhui.getFullYear();
  return [y - 1, y, y + 1];
}

export function anneeOrdreValide(annee: unknown, aujourdhui = new Date()): annee is number {
  return typeof annee === "number" && anneesOrdre(aujourdhui).includes(annee);
}

/** Fin de validité de l'attestation : 31 décembre de l'année. */
export function finOrdre(annee: number): string {
  return `${annee}-12-31`;
}
