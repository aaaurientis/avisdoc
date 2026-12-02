// Partenaires (travail en indirect) : la journée a lieu chez la société visitée, le partenaire
// (titulaire de l'espace) apparaît dans les e-mails : « en partenariat avec Viabeez et AvisDoc ».

/** « VIABEEZ » → « Viabeez » : minuscules, majuscule sur la première lettre. */
export const nomPartenaire = (nom: string) => {
  const s = nom.trim().toLocaleLowerCase("fr-FR");
  return s.charAt(0).toLocaleUpperCase("fr-FR") + s.slice(1);
};

const comparable = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "");

/** Le partenaire à citer : le titulaire de l'espace, si la société visitée est une autre. */
export const partenaireDe = (societeVisitee: string, titulaire: string) =>
  societeVisitee.trim() && titulaire.trim() && comparable(societeVisitee) !== comparable(titulaire) ? nomPartenaire(titulaire) : "";

/** « en partenariat avec AvisDoc » → « en partenariat avec Viabeez et AvisDoc ». */
export const avecPartenaire = (texte: string, partenaire: string) =>
  partenaire ? texte.replace(/en partenariat avec AvisDoc/g, `en partenariat avec ${partenaire} et AvisDoc`) : texte;
