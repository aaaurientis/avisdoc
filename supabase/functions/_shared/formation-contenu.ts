// Contenu de la formation des requérants — lu par le portail (requerant.avisdoc.fr) et par
// la fonction requerant-espace. Aucune donnée sensible ici : ce fichier part dans le navigateur.
//
// Vidéo : lien YouTube (non répertoriée) ou URL publique d'un MP4 (bucket « req-formation »).
// PDF : URL publiques (bucket « req-formation »). Tant que la vidéo n'a pas d'URL, l'étape
// « Formation » affiche « en préparation » et ne bloque pas le contrat.

export interface SupportPdf {
  /** Identifiant stable (ne pas le changer une fois en service : il sert au suivi). */
  id: string;
  titre: string;
  url: string;
}

export const FORMATION = {
  video: {
    titre: "Formation AvisDoc — avril 2026",
    /** Lien YouTube ou URL publique du MP4. Vide = formation pas encore en ligne. */
    url: "https://youtu.be/g0_GB5XjK0E",
  },
  pdfs: [
    // { id: "guide-journee", titre: "Guide de la journée de dépistage", url: "https://…/guide.pdf" },
  ] as SupportPdf[],
  /** Part de la vidéo à avoir réellement regardée (sans avance rapide) pour la valider. */
  couvertureMin: 95,
};

/** La formation est en ligne (et donc exigée avant le contrat). */
export const formationEnLigne = () => !!FORMATION.video.url;
