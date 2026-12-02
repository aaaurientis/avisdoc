// Contenu de la formation des requérants — lu par le portail (requerant.avisdoc.fr) et par
// la fonction requerant-espace. Aucune donnée sensible ici : ce fichier part dans le navigateur.
//
// À REMPLIR : déposer la vidéo (MP4) et les PDF dans le bucket public Supabase
// « req-formation », puis coller leurs URL publiques ci-dessous. Tant que la vidéo n'a
// pas d'URL, l'étape « Formation » affiche « en préparation » et ne bloque pas le contrat.

export interface SupportPdf {
  /** Identifiant stable (ne pas le changer une fois en service : il sert au suivi). */
  id: string;
  titre: string;
  url: string;
}

export const FORMATION = {
  video: {
    titre: "Formation requérant AvisDoc",
    /** URL publique du MP4 (bucket req-formation). Vide = formation pas encore en ligne. */
    url: "",
  },
  pdfs: [
    // { id: "guide-journee", titre: "Guide de la journée de dépistage", url: "https://…/guide.pdf" },
  ] as SupportPdf[],
  /** Part de la vidéo à avoir réellement regardée (sans avance rapide) pour la valider. */
  couvertureMin: 95,
};

/** La formation est en ligne (et donc exigée avant le contrat). */
export const formationEnLigne = () => !!FORMATION.video.url;
