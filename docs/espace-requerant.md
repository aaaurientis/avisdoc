# Espace requérant (requerant.avisdoc.fr) — centre de gestion des requérants

Le portail requérant a quatre onglets (« Inscription » et « Supports » dès le départ, les autres une fois le dossier soumis) et un lien vers la
plateforme de téléexpertise (`https://app.avisdoc.fr`, bouton « Téléexpertise », requérant actif).

| Onglet | Contenu |
|---|---|
| **Inscription** | 5 étapes : Dossier (un bloc par document : identité ; RCP avec assureur, police, date de fin ; URSSAF avec la date de l'attestation, valable 6 mois ; attestation annuelle Ordre, valable jusqu'au 31/12) → Formation → Quiz → Contrat → Actif |
| **Mes journées** | Journées à venir (lieu, salle, contact, accès) ; journées passées : compte rendu + facture |
| **Mes documents** | Validité RCP / URSSAF, dépôt d'une version à jour (expirée ou < 30 j), preuve Ordre |
| **Supports** | Documents du Hub (Documents) cochés « Espace requérant », par catégorie, en téléchargement (lien signé 1 h). Migration `0101_doc_espace_requerant.sql`. |

Côté Hub, la fiche du requérant montre la formation (vidéo vue, PDF ouverts), le quiz
(score, tentatives) et les journées (compte rendu, facture téléchargeable, rappels envoyés).
La page Requérants a une vue **Carte** (bouton Liste / Carte).

## Mise en place

### 1. Migration
Exécuter `supabase/migrations/0100_req_espace_requerant.sql` dans le SQL Editor (projet admin).

### 2. Formation (vidéo + PDF)
1. Supabase → Storage → bucket public **`req-formation`** : déposer la vidéo (MP4) et les PDF.
2. Copier leurs URL publiques dans `supabase/functions/_shared/formation-contenu.ts`
   (`FORMATION.video.url`, `FORMATION.pdfs` avec un `id` stable par PDF).
3. Déployer (merge sur `main`).

La vidéo est validée quand au moins **95 %** a réellement été lu (pas d'avance rapide au-delà
de ce qui a été vu). La formation est terminée quand la vidéo est validée et chaque PDF ouvert.

### 3. Quiz
Remplir `supabase/functions/_shared/quiz.ts` (`QUIZ.questions` : `id`, `question`, `choix`,
`bonne` = index de la bonne réponse) ; seuil dans `QUIZ.seuilPourcent` (80 % par défaut).
Les réponses restent côté serveur ; la correction se fait dans la fonction `requerant-espace`.
Tentatives illimitées ; chacune est gardée (`req_quiz_tentatives`), le meilleur score et la
date de réussite sont reportés sur l'inscription.

**Tant que la vidéo ou le quiz n'est pas renseigné, l'étape affiche « bientôt disponible »
et ne bloque pas l'envoi du contrat.** Dès qu'ils sont en ligne, `contrat-envoyer` refuse
d'envoyer le contrat tant que la formation n'est pas terminée et le quiz réussi.

### 4. Journées : colonne e-mail dans l'export
Les journées sont lues dans la dernière extraction S3 (mêmes secrets que `journees-s3`) et
rattachées au requérant par **son e-mail**. L'export doit avoir une colonne nommée par
exemple **« Email requérant »** (acceptés aussi : « Mail requérant », « Courriel requérant »,
« E-mail requérant », « Requérant email »…). Sans cette colonne, l'onglet « Mes journées »
affiche « bientôt » et aucun rappel ne part.

Une journée = date + client + lieu (plusieurs créneaux le même jour au même endroit comptent
pour une). Le compte rendu et la facture se déposent à partir du jour de la journée.

Compte rendu (formulaire) : la journée a-t-elle eu lieu ? · personnes vues · dossiers transmis
en téléexpertise · déroulement (bien / quelques difficultés / difficile) · matériel OK ? ·
commentaire (obligatoire en cas de difficulté, de problème de matériel ou d'annulation).

### 5. E-mails automatiques (cron Supabase)
Les deux fonctions sont protégées par l'en-tête `x-secret` = secret `REQ_ECHEANCES_SECRET`.

| Fonction | Quand | Ce qu'elle fait |
|---|---|---|
| `req-rappels-journees` | chaque soir (~19 h Paris, ex. `0 17 * * *` UTC l'hiver) | demande le compte rendu le soir de la journée, relance 3 jours après si toujours rien (2 e-mails max, journées de moins de 14 jours) |
| `req-echeances` (existante) | chaque jour | RCP, URSSAF et attestation Ordre : rappel 30 j avant expiration ; à l'expiration : suspension + e-mail « document expiré à déposer », puis relance tous les 7 jours tant qu'il n'est pas remplacé |

Exemple de planification (SQL Editor, extension `pg_cron` + `pg_net`) :

```sql
select cron.schedule('req-rappels-journees', '0 17 * * *', $$
  select net.http_post(
    url := 'https://wtovhzxymlqnfxyjxrdq.supabase.co/functions/v1/req-rappels-journees',
    headers := jsonb_build_object('x-secret', '<REQ_ECHEANCES_SECRET>')
  );
$$);
```
