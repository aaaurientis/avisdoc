// État d'un document suivi (RCP, URSSAF, Ordre) côté portail : à déposer / à renouveler ?

import type { ReqPiece } from "../../admin/req/types";

export const DOCS_SUIVIS = ["rcp", "urssaf", "ordre"] as const;
export type TypeSuivi = (typeof DOCS_SUIVIS)[number];

/** Délai (jours) avant expiration à partir duquel on demande la nouvelle version. */
export const SEUIL_RENOUVELLEMENT = 30;

const joursAvant = (iso: string, maintenant = Date.now()) =>
  Math.round((new Date(`${iso}T12:00:00`).getTime() - maintenant) / 86_400_000);

export function etatDocument(piece?: ReqPiece, maintenant = Date.now()) {
  const j = piece?.dateFin ? joursAvant(piece.dateFin, maintenant) : null;
  const expiree = piece?.etat === "expiree" || (j != null && j < 0);
  const bientot = !expiree && piece?.etat === "validee" && j != null && j <= SEUIL_RENOUVELLEMENT;
  const enAttente = piece?.etat === "deposee";
  const refusee = piece?.etat === "refusee";
  const manquante = !piece || piece.etat === "remplacee";
  return { j, expiree, bientot, enAttente, refusee, manquante, aDeposer: expiree || bientot || refusee || manquante };
}

/** Nombre de documents à actualiser (pièces triées par version décroissante). */
export function nbDocumentsAActualiser(pieces: ReqPiece[], maintenant = Date.now()): number {
  return DOCS_SUIVIS.filter((t) => etatDocument(pieces.find((p) => p.type === t), maintenant).aDeposer).length;
}
