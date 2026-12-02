-- Fichier RPPS des dermatologues (France entière), géolocalisé : sert à trouver les dermatologues
-- les plus proches du lieu d'une journée (Hub › Journées). Copie de l'extraction RPPS en libre accès
-- (Annuaire Santé, ANS, data.gouv.fr), spécialité SM15, un lieu d'exercice par ligne.
-- Remplie par l'Edge Function rpps-dermatologues, département par département (remplacé à chaque
-- mise à jour). Données publiques, aucune donnée de patient.
--
-- À exécuter dans le SQL Editor du projet admin (wtovhzxymlqnfxyjxrdq).

create table if not exists public.admin_rpps_dermatologues (
  rpps            text not null,
  cle             text not null,            -- identifiant du lieu (structure ou adresse normalisée)
  departement     text not null,
  civilite        text,
  nom             text not null,
  prenom          text not null default '',
  raison_sociale  text,
  adresse         text,
  code_postal     text,
  commune         text,
  telephone       text,
  mode_exercice   text,
  lat             double precision,
  lng             double precision,
  geo_type        text,
  maj_le          timestamptz not null default now(),
  primary key (rpps, cle)
);
create index if not exists idx_rpps_dermatologues_dep on public.admin_rpps_dermatologues (departement);
create index if not exists idx_rpps_dermatologues_pos on public.admin_rpps_dermatologues (lat, lng);

create table if not exists public.admin_rpps_dermatologues_deps (
  departement   text primary key,
  dermatologues int not null default 0,
  lieux         int not null default 0,
  extrait_le    timestamptz,
  maj_le        timestamptz not null default now()
);

alter table public.admin_rpps_dermatologues enable row level security;
alter table public.admin_rpps_dermatologues_deps enable row level security;
drop policy if exists "rpps_derm_lecture" on public.admin_rpps_dermatologues;
create policy "rpps_derm_lecture" on public.admin_rpps_dermatologues for select to authenticated using (public.is_avisdoc_user());
drop policy if exists "rpps_derm_deps_lecture" on public.admin_rpps_dermatologues_deps;
create policy "rpps_derm_deps_lecture" on public.admin_rpps_dermatologues_deps for select to authenticated using (public.is_avisdoc_user());
