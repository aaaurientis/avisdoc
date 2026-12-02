-- Journées historiques : les expertises de chaque affectation (identifiants de dossier de
-- l'extraction des expertises). Ces expertises n'ont ni date d'événement ni numéro de journée
-- (elles ont été envoyées hors planning) : sans cette liste, le Hub ne peut pas les rattacher.
-- Remplie par le script de rattachement (requérant + jour d'envoi, contrôlé à la reconstitution).
--
-- À exécuter dans le SQL Editor du projet admin (wtovhzxymlqnfxyjxrdq).

alter table public.journees_historique
  add column if not exists expertises_ids text[] not null default '{}';
