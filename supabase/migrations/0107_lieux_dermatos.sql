-- Accès aux dermatologues depuis le lieu des journées : les 5 dermatologues les plus proches (fichier RPPS,
-- migration 0106) et le temps de trajet en voiture (API Routes de Google), calculés une fois par lieu.
-- Remplie par le Hub (Statistiques › Journées) ; sert aux statistiques « temps pour atteindre le premier
-- dermatologue ».
--
-- À exécuter dans le SQL Editor du projet admin (wtovhzxymlqnfxyjxrdq).

create table if not exists public.admin_lieux_dermatos (
  cle          text primary key,          -- adresse normalisée (minuscules, sans accents ni ponctuation)
  adresse      text not null,
  lat          double precision,
  lng          double precision,
  dermatos     jsonb not null default '[]',  -- les 5 plus proches : rpps, nom, adresse, km, trajetKm, trajetMin, estime
  premier_min  double precision,          -- temps de trajet jusqu'au plus proche (minutes)
  premier_km   double precision,
  moyenne_km   double precision,          -- distance moyenne (route) des 5 plus proches
  estime       boolean not null default false,
  calcule_le   timestamptz not null default now(),
  calcule_par  text
);

alter table public.admin_lieux_dermatos enable row level security;
drop policy if exists "lieux_dermatos_equipe" on public.admin_lieux_dermatos;
create policy "lieux_dermatos_equipe" on public.admin_lieux_dermatos for all to authenticated
  using (public.is_avisdoc_user()) with check (public.is_avisdoc_user());
