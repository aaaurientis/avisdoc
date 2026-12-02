-- Journées historiques : journées de dépistage tenues avant la plateforme (« hors PF »),
-- reconstituées à partir du suivi tenu à la main et contrôlées contre l'extraction des expertises.
--
--   - Une ligne = un requérant sur une journée (une journée à plusieurs requérants = plusieurs lignes
--     avec la même journee_cle).
--   - journee_cle = date|client|lieu normalisés (même forme que req_journees).
--   - inscription_id : l'inscription requérant rattachée par le nom quand elle existe (sinon vide ;
--     le nom saisi reste dans requerant_nom / requerant_prenom).
--   - requis : déduit des expertises envoyées par le requérant ce jour-là.
--
-- Lues par le Hub : module Journées (ajoutées à l'extraction S3, sans doublon) et fiche requérant.
-- Pas de relance de compte rendu : ces journées ne passent pas par req_journees.
--
-- À exécuter dans le SQL Editor du projet admin (wtovhzxymlqnfxyjxrdq).

create table if not exists public.journees_historique (
  id                   uuid primary key default gen_random_uuid(),
  journee_cle          text not null,
  date                 date not null,
  client               text not null,
  client_precision     text,          -- ex. Groupama : Nièvre, Cher, Nexson
  lieu                 text not null,
  code_postal          text,
  requerant_nom        text not null,
  requerant_prenom     text not null default '',
  requerant_autre_nom  text,          -- nom de naissance / d'usage noté dans le suivi
  inscription_id       uuid references public.req_inscriptions (id) on delete set null,
  requis               text,
  patients_vus         int,
  places               int,
  patients_factures    int,
  patients_saisie      text,          -- valeur saisie telle quelle (« 32/32 », « 32 ? »…)
  patients_incertain   boolean not null default false,
  date_formation       date,
  expertises           int,           -- expertises du requérant ce jour-là (contrôle)
  controle             text,          -- verdict du contrôle contre les expertises
  source_ligne         int,           -- ligne du fichier de suivi d'origine
  note                 text,
  created_at           timestamptz not null default now(),
  unique (journee_cle, requerant_nom, requerant_prenom)
);
create index if not exists idx_journees_historique_date on public.journees_historique (date);
create index if not exists idx_journees_historique_inscription on public.journees_historique (inscription_id);

alter table public.journees_historique enable row level security;
drop policy if exists "journees_historique_equipe" on public.journees_historique;
create policy "journees_historique_equipe" on public.journees_historique
  for all to authenticated
  using (public.is_avisdoc_user()) with check (public.is_avisdoc_user());
