# Espace client (client.avisdoc.fr) — Journées et fiche logistique

Onglet **Journées** : calendrier, journées à venir (fiche logistique à remplir), journées passées
avec leurs chiffres (avis rendus, répartition des recommandations au-delà de 10 dossiers — AIPD —,
délai médian). Le logo du client s'affiche dans la barre latérale.

- Fonction `client-journees` (actions `liste`, `fiche`, `logo`) : lit la dernière extraction S3
  (mêmes secrets que `journees-s3`) et garde les lignes dont la colonne **Client** correspond au
  nom de l'espace (même nom, ou l'un contient l'autre, sans accents ni forme juridique).
- Fiche logistique : modèle « Fiche logistique établissement » v1.0
  (`supabase/functions/_shared/fiche-logistique.ts`), table `admin_journee_logistique`
  (migration `0103_journee_logistique.sql`), une fiche par journée (clé date|client|lieu).
  Le client remplit les journées à venir ; AvisDoc complète l'IDEL dans le Hub (détail d'une
  journée, Statistiques › Journées), où la fiche remplace le détail venu de l'extraction.
- E-mails de campagne : la date et le lieu sont repris de la journée à venir choisie.

## Résultats et rapport d'une période

- Les journées passées s'affichent en tableau : avis rendus, consultations conseillées, exérèses indispensables et part des personnes orientées vers un dermatologue, avec l'écart à la **moyenne AvisDoc** (tous les avis rendus en journée sur la plateforme, renvoyée par `client-journees` › `liste` › `moyenne`).
- Le filtre « Du / au » restreint le tableau ; « Rapport PDF de la période » appelle `client-journees` › `bilan` (`du`, `au`) et produit le même PDF que le Hub (`rapportPdf.ts`). Il n'est établi qu'au-delà de 10 avis sur la période.
- Hub › Rapport d'un contrat : même bloc « Besoins de nouvelles consultations » avec la moyenne AvisDoc, et choix de la période (paramètres `du` / `au`).

## Onglets et journées historiques

- L'espace client sépare **Journées à venir** (`/journees` : calendrier, fiches logistiques ; la navigation affiche le nombre de fiches à remplir) et **Statistiques** (`/statistiques` : tableau des résultats, période, rapport PDF).
- Les journées historiques recomposées (`journees_historique`, migrations 0104 et 0105) s'ajoutent aux journées passées du client (rattachement par le nom du client, un jour déjà présent dans l'export est ignoré) ; leurs avis sont retrouvés par identifiant de dossier et comptent aussi dans la moyenne AvisDoc.
