# Heatmap des zones à risque — approche validée (2026-12-02)

Objectif : une statistique en heatmap qui sert d'abord à **choisir les prochaines journées**,
avec une option pour voir le **risque** seul.

## Constats de départ

- Les expertises ne donnent pas le domicile des patients : seulement le **lieu de la journée**
  (souvent le lieu de travail). Les données IRIS/communes servent à **extrapoler**, pas à corriger
  les taux observés.
- Les avis hors journée n'ont pas de lieu : ils sortent du calcul géographique.
- Le métier se lit mieux par le **client** que par la zone (BTP, monde agricole…).

## 1. Taux de détection normalisé

- Deux indicateurs, affichables l'un ou l'autre :
  - **exérèse** (avis qui recommande une exérèse) ;
  - **exérèse + consultation** (avis qui oriente vers un dermatologue).
- Modèle logistique : effet par **requis** (sévérité du dermatologue), si possible par
  **requérant** (qualité des photos), plus secteur du client, travail en extérieur, saison.
- Par zone : ratio **observé / attendu** (1,3 = 30 % de plus qu'attendu à dermatologues et
  clients égaux), lissé (bayésien empirique, puis spatial) pour ne pas faire ressortir les zones
  à quelques avis.
- Contrôle préalable : les requis ne doivent pas être cantonnés chacun à une région, sinon leur
  effet et celui de la zone se confondent.

## 2. Secteur du client (règle validée)

- **Client direct** : le secteur vient du SIREN du client Qonto → code NAF → indicateur
  « travail en extérieur » (agriculture, construction, espaces verts, transport…).
- **Sinon** (partenaire) : « **collectivité locale** » ou « **entreprise inconnue** ».

### Mise en œuvre (étapes 1 et 2)

- Page Statistiques › Zones à risque (`src/admin/pages/journees/Risque.tsx`, modèle `src/admin/lib/risque.ts`).
- Secteur : `src/admin/lib/secteurs.ts` (NAF → agriculture, BTP, espaces verts, transport, eau/déchets/
  carrières, industrie, services ; catégorie juridique 7xxx ou NAF 84 → collectivité). Le registre vient de
  la fonction `qonto` (action `registre_clients`, annuaire public des entreprises), gardé 30 jours dans le
  navigateur ; le bouton « Recalculer » le relit et relance le calcul.
- « Client direct » = typologie dont le nom contient « direct ».

## 3. Profil des zones (données publiques)

| Donnée | Source | Maille |
|---|---|---|
| Âge, sexe | INSEE, recensement | IRIS / commune |
| CSP (agriculteurs, ouvriers, artisans) | INSEE, recensement | IRIS / commune |
| Revenus, pauvreté | INSEE, Filosofi | IRIS / commune |
| Diplômes | INSEE, recensement | IRIS / commune |
| Exposition UV | Copernicus CAMS / Météo-France | grille 10–25 km |
| Altitude, latitude | IGN | commune |
| Accès au dermatologue | RPPS (migrations 0106 / 0107) | commune |
| Incidence du mélanome (contrôle externe) | Santé publique France | département |

## 4. Extrapolation

- On relie le risque des zones observées à leurs caractéristiques, puis on prédit partout.
- Deux cartes :
  - **charge** (par défaut, choix des journées) : risque × population exposée × éloignement
    du dermatologue ;
  - **risque** par habitant (option).
- Validation : validation croisée par département ; comparaison avec l'incidence du mélanome
  (Santé publique France).

### Mise en œuvre (étapes 3 et 4)

- Maille : **commune** (environ 35 000) plutôt qu'IRIS : nos volumes d'avis ne permettent pas d'estimer plus fin.
- Données : table `admin_communes_profil` (migration 0108), remplie par l'Edge Function `profil-communes`, un
  département par appel : communes, centre, population, surface et contour (geo.api.gouv.fr, contour simplifié
  et encodé) ; catégories sociales des 15 ans ou plus (INSEE Melodi, `DS_RP_POPULATION_COMP`, millésime 2023) ;
  niveau de vie médian (`DS_FILOSOFI_CC`, 2023, absent pour les petites communes). L'API Melodi est limitée à
  30 appels par minute : le calcul global prend une quinzaine de minutes, une fois (bouton « Recalculer »).
- Modèle (`src/admin/lib/extrapolation.ts`) : chaque avis est rattaché à la commune de son lieu de journée ;
  régression de Poisson pénalisée de log(observés / attendus) sur la part d'agriculteurs, d'artisans,
  d'ouvriers, de cadres, de retraités, la densité, le niveau de vie, la latitude et la distance au premier
  dermatologue (RPPS) ; pénalité choisie par validation croisée par département ; prédiction partout ; une
  commune dépistée combine sa prédiction et ses propres avis (a priori gamma, méthode des moments).
- Carte (`src/admin/pages/journees/CarteCommunes.tsx`) : canvas, communes colorées, sans fond de carte.
  **Charge** (par défaut) = 15 ans ou plus × risque × éloignement (×2 à 20 km du premier dermatologue,
  plafonné à 60 km), en 9 classes de même effectif ; **Risque** = ratio de ×0,5 à ×2.
- UV : pas encore de donnée ; la latitude sert d'approximation.

## Validation externe (registres des cancers)

- Référence : incidence du mélanome de la peau des registres Francim, 2018-2022 (INCa, data.gouv.fr, jeu
  `67471ec9ef258604e8dd3e86`), 17 départements de métropole, recopiée dans `src/admin/lib/registres.ts`.
- Carte « Validation externe » de la page Zones à risque : pour chaque département à registre, l'incidence
  brute et standardisée (rapportées à la moyenne), le risque moyen prédit par le modèle (pondéré par les
  15 ans ou plus) et le ratio lissé des avis ; corrélation de rang de Spearman et seuil du hasard (5 %).
- Ce qu'on peut en attendre : un avis positif est une lésion suspecte, pas un mélanome confirmé ; les
  journées ne dépistent qu'une faible part de la population d'un département. Une corrélation positive
  conforte le modèle, une absence de corrélation sur peu de départements ne l'invalide pas.
- Points de la littérature à confronter aux effets appris :
  - le mélanome suit surtout l'exposition solaire **intermittente** (loisirs, vacances, coups de soleil) et
    est plus fréquent chez les catégories aisées ; l'exposition **professionnelle** chronique (agriculteurs,
    BTP) pèse surtout sur les carcinomes cutanés (épidermoïdes). Un effet « agriculteurs » fort dans nos avis
    peut donc refléter les carcinomes et les kératoses plus que le mélanome ;
  - l'incidence n'est pas un simple gradient nord-sud : dans les registres, l'Isère et la Haute-Vienne sont
    les plus hautes, l'Hérault sous la moyenne. La latitude est une approximation faible des UV ;
  - l'incidence brute augmente fortement avec l'âge : sans l'âge des patients, l'effet « retraités » du modèle
    mêle âge et exposition.

## Limites

- Volumes : quelques milliers d'avis. Estimation à la commune ou au département ; l'IRIS sert
  à l'affichage de la prédiction.
- Biais écologique tant que l'âge et le sexe des patients ne sont pas connus.
- AIPD : agrégats seulement, seuils de masquage existants (10 / 20 dossiers).

## Améliorations à garder pour plus tard

- **Données patients par dossier** : âge, sexe, code postal du domicile, phototype. Ajustement
  individuel au lieu d'écologique : l'amélioration la plus forte du modèle.
- **Partenaires** : utiliser la « société visitée » des fiches logistiques (partenaires en
  indirect) pour retrouver le secteur au lieu de « entreprise inconnue ».
