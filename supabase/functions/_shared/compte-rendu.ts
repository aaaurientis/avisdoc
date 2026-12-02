// Compte rendu de journée — formulaire structuré, partagé par le portail (saisie), le Hub
// (lecture) et la fonction requerant-espace (validation).

export type Deroulement = "bien" | "difficultes" | "difficile";

export interface CompteRendu {
  /** La journée a eu lieu (sinon : annulée, le reste est facultatif). */
  realisee: boolean;
  /** Personnes vues sur la journée. */
  personnesVues: number | null;
  /** Dossiers transmis en téléexpertise (app.avisdoc.fr). */
  dossiersTransmis: number | null;
  deroulement: Deroulement | null;
  /** Le matériel (dermatoscope, connexion, tablette) a bien fonctionné. */
  materielOk: boolean | null;
  commentaire: string;
}

export const DEROULEMENT_LABEL: Record<Deroulement, string> = {
  bien: "Bien",
  difficultes: "Quelques difficultés",
  difficile: "Difficile",
};

const entier = (v: unknown) => {
  const n = Number(v);
  return v === null || v === "" || v === undefined || !Number.isInteger(n) || n < 0 || n > 10000 ? null : n;
};

/** Valide et normalise une saisie ; renvoie l'erreur à afficher, le cas échéant. */
export function validerCompteRendu(v: Record<string, unknown>): { cr?: CompteRendu; erreur?: string } {
  const realisee = v?.realisee !== false;
  const commentaire = String(v?.commentaire ?? "").trim().slice(0, 2000);
  if (!realisee) {
    if (!commentaire) return { erreur: "Indiquez pourquoi la journée n'a pas eu lieu." };
    return { cr: { realisee, personnesVues: null, dossiersTransmis: null, deroulement: null, materielOk: null, commentaire } };
  }
  const personnesVues = entier(v.personnesVues);
  const dossiersTransmis = entier(v.dossiersTransmis);
  const deroulement = (["bien", "difficultes", "difficile"] as const).find((d) => d === v.deroulement) ?? null;
  const materielOk = typeof v.materielOk === "boolean" ? v.materielOk : null;
  if (personnesVues === null) return { erreur: "Indiquez le nombre de personnes vues." };
  if (dossiersTransmis === null) return { erreur: "Indiquez le nombre de dossiers transmis en téléexpertise." };
  if (!deroulement) return { erreur: "Indiquez comment s'est déroulée la journée." };
  if (materielOk === null) return { erreur: "Indiquez si le matériel a bien fonctionné." };
  if ((deroulement !== "bien" || !materielOk) && !commentaire) {
    return { erreur: "Décrivez en commentaire la difficulté ou le problème de matériel." };
  }
  return { cr: { realisee, personnesVues, dossiersTransmis, deroulement, materielOk, commentaire } };
}
