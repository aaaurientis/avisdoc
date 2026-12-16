// Les e-mails que la plateforme envoie d'elle-même (Hub › Admin › E-mails automatiques) : quand,
// à qui, avec quel objet, depuis quelle fonction. Tenu à jour avec supabase/functions.
//
// `reglable` dit ce que l'Admin peut changer (table admin_mails_reglages, migration 0110) :
//   - "complet" : couper l'e-mail et choisir ses destinataires (e-mails internes à l'équipe) ;
//   - "actif"   : seulement le couper (le destinataire est la personne concernée) ;
//   - absent    : rien depuis l'Admin ; `ou` dit où il se règle.

export type Groupe = "equipe" | "requerants" | "clients" | "site";

export const GROUPES: { cle: Groupe; titre: string; aide: string }[] = [
  { cle: "equipe", titre: "Équipe AvisDoc", aide: "E-mails internes : récaps, rappels, alertes." },
  { cle: "requerants", titre: "Infirmières requérantes", aide: "Inscription, convention, attestations, comptes rendus de journée." },
  { cle: "clients", titre: "Clients", aide: "Accès à l'espace client." },
  { cle: "site", titre: "Site public", aide: "Formulaires du site avisdoc.fr." },
];

export interface MailAuto {
  cle: string;
  groupe: Groupe;
  titre: string;
  /** Planifié (part seul) ou déclenché par une action (d'un admin, d'une personne). */
  declenchement: "planifie" | "action";
  quand: string;
  /** À qui, en clair. */
  a: string;
  /** Destinataires écrits dans la fonction (e-mails internes). */
  defaut?: string[];
  objet: string;
  fonction: string;
  reglable?: "complet" | "actif";
  /** Où il se règle, quand ce n'est pas ici. */
  ou?: string;
  remarque?: string;
}

const ASSOCIES = [
  "henry.pawin@avisdoc.fr",
  "laurent.boukobza@avisdoc.fr",
  "irene.lefondre@avisdoc.fr",
  "arthur.aurientis@avisdoc.fr",
  "stephan.nacer@avisdoc.fr",
];

export const MAILS_AUTO: MailAuto[] = [
  // ── Équipe ──
  {
    cle: "recap-du-soir",
    groupe: "equipe",
    titre: "Récap du soir",
    declenchement: "planifie",
    quand: "Tous les jours à 19 h (Paris) : tout ce qui s'est passé depuis le récap précédent.",
    a: "Liste fixe",
    defaut: ["arthur@avisdoc.fr"],
    objet: "AvisDoc Admin — le point du <date>",
    fonction: "recap-du-soir",
    reglable: "complet",
  },
  {
    cle: "recap-semaine",
    groupe: "equipe",
    titre: "Récap de la semaine",
    declenchement: "planifie",
    quand: "Le vendredi à 19 h (Paris) : chiffres, actions de la semaine, semaine suivante, prospection, dépenses.",
    a: "Les associés",
    defaut: ASSOCIES,
    objet: "AvisDoc, semaine du <du> au <au> : <n> sociétés contactées, <n> dossiers approfondis",
    fonction: "recap-semaine",
    reglable: "complet",
    remarque: "Un envoi d'essai part toujours à olivier@audeger.fr seul.",
  },
  {
    cle: "rappels-actions",
    groupe: "equipe",
    titre: "Rappel d'une action programmée",
    declenchement: "planifie",
    quand: "15 minutes avant l'action (2 heures avant un rendez-vous sur place ou chez le client). Une fois par action.",
    a: "La personne qui a programmé l'action",
    objet: "À <heure> : <action> — <fiche> avec <contact>",
    fonction: "rappels-actions",
    reglable: "actif",
  },
  {
    cle: "alerte-fullenrich",
    groupe: "equipe",
    titre: "Alerte FullEnrich",
    declenchement: "planifie",
    quand: "À 80 % puis à 100 % du plafond mensuel de crédits. Une alerte de chaque sorte par mois.",
    a: "Liste fixe",
    defaut: ["arthur@avisdoc.fr"],
    objet: "AvisDoc — 80 % du plafond FullEnrich · AvisDoc — plafond FullEnrich atteint",
    fonction: "fullenrich",
    reglable: "complet",
  },
  {
    cle: "veille",
    groupe: "equipe",
    titre: "Rapport de veille (Scope)",
    declenchement: "planifie",
    quand: "Les jours choisis dans le Paramétrage veille, à 9 h. Plus les alertes « En direct » activées, et un mail de panne (au plus toutes les 6 heures).",
    a: "Destinataires fixés côté serveur, par veille (commerciale, marché)",
    objet: "Selon le rapport",
    fonction: "veille",
    ou: "Rythme : Admin › Paramétrage veille. Destinataires : secrets VEILLE_DESTINATAIRES_COMMERCIALE / _MARCHE dans Supabase (volontairement hors de l'écran).",
  },
  // ── Infirmières requérantes ──
  {
    cle: "req-rappels-journees",
    groupe: "requerants",
    titre: "Demande de compte rendu de journée",
    declenchement: "planifie",
    quand: "Le soir de la journée (vers 19 h) ; une relance 3 jours plus tard sans compte rendu (2 e-mails au plus) ; plus rien après 14 jours.",
    a: "Le requérant de la journée",
    objet: "Compte rendu de votre journée — AvisDoc · Rappel : compte rendu de journée — AvisDoc",
    fonction: "req-rappels-journees",
    reglable: "actif",
  },
  {
    cle: "req-echeances",
    groupe: "requerants",
    titre: "Échéance des attestations (RCP, URSSAF, Ordre)",
    declenchement: "planifie",
    quand: "Chaque jour : un rappel unique 30 jours avant l'échéance ; « document expiré » le jour où elle expire, puis tous les 7 jours tant qu'il n'est pas remplacé.",
    a: "L'infirmière concernée",
    objet: "Attestation à renouveler — AvisDoc · Document expiré à déposer — AvisDoc",
    fonction: "req-echeances",
    reglable: "actif",
    remarque: "Coupé, seuls les e-mails s'arrêtent : une attestation échue suspend toujours l'inscription.",
  },
  {
    cle: "inscription-invitation",
    groupe: "requerants",
    titre: "Invitation à s'inscrire",
    declenchement: "action",
    quand: "Quand l'équipe invite une infirmière (lien valable 7 jours).",
    a: "L'infirmière invitée",
    objet: "Votre inscription AvisDoc",
    fonction: "inscription-inviter",
  },
  {
    cle: "inscription-lien",
    groupe: "requerants",
    titre: "Lien de connexion",
    declenchement: "action",
    quand: "Quand l'équipe clique « Renvoyer le lien », ou quand l'infirmière le demande depuis la page de connexion.",
    a: "L'infirmière",
    objet: "Votre lien de connexion AvisDoc",
    fonction: "inscription-action · inscription-renvoyer",
  },
  {
    cle: "contrat",
    groupe: "requerants",
    titre: "Convention à signer",
    declenchement: "action",
    quand: "Quand l'équipe envoie la convention (dossier prêt à signer). Yousign envoie aussi ses propres e-mails de signature.",
    a: "L'infirmière",
    objet: "Signez votre convention AvisDoc",
    fonction: "contrat-envoyer",
  },
  // ── Clients ──
  {
    cle: "espace-client",
    groupe: "clients",
    titre: "Invitation et lien de connexion à l'espace client",
    declenchement: "action",
    quand: "Quand l'équipe invite les utilisateurs d'un client ou renvoie un lien ; quand un utilisateur demande un lien depuis la page de connexion.",
    a: "Les utilisateurs déclarés du client (domaines autorisés)",
    objet: "Modèles Supabase (invitation, lien magique)",
    fonction: "inviter-espace",
    ou: "Textes : Supabase › Authentication › Email templates.",
  },
  // ── Site ──
  {
    cle: "contact",
    groupe: "site",
    titre: "Message du formulaire de contact",
    declenchement: "action",
    quand: "À chaque message envoyé depuis le site ; « Répondre » répond au visiteur.",
    a: "Boîte de contact",
    defaut: ["contact@avisdoc.fr"],
    objet: "Contact AvisDoc — <profil> : <nom>",
    fonction: "send-contact-message",
    ou: "Secret CONTACT_TO dans Supabase.",
  },
  {
    cle: "suppression-donnees",
    groupe: "site",
    titre: "Demande de suppression de données (RGPD)",
    declenchement: "action",
    quand: "À chaque demande envoyée depuis le site.",
    a: "Liste fixe",
    defaut: ["arthur@avisdoc.fr"],
    objet: "Demande de suppression de données personnelles - <e-mail>",
    fonction: "send-data-deletion-request",
    ou: "Écrit dans la fonction.",
  },
];

/** Une ligne de admin_mails_reglages. */
export interface ReglageMail {
  cle: string;
  actif: boolean;
  /** null : ceux de la fonction. */
  destinataires: string[] | null;
  modifie_par?: string | null;
  updated_at?: string | null;
}

export const adresseValide = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.trim());

/** Les adresses d'un champ libre (virgules, points-virgules, espaces ou retours à la ligne). */
export const lireAdresses = (texte: string) => [...new Set(texte.split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean))];
