-- Profil des communes (docs/heatmap-risque.md, étapes 3 et 4) : population, catégories sociales des
-- 15 ans ou plus (recensement INSEE), niveau de vie médian (Filosofi) et contour simplifié (geo.api.gouv.fr).
-- Sert à extrapoler le risque des zones où AvisDoc a dépisté à toute la France et à dessiner la carte
-- par commune (Statistiques › Zones à risque). Remplie par l'Edge Function profil-communes, un
-- département à la fois (bouton « Recalculer » de la page). Données publiques.
--
-- À exécuter dans le SQL Editor du projet admin (wtovhzxymlqnfxyjxrdq).

create table if not exists public.admin_communes_profil (
  code            text primary key,          -- code commune INSEE (« 73054 »)
  nom             text not null,
  departement     text not null,
  lat             double precision,          -- centre de la commune
  lng             double precision,
  population      integer,                   -- population municipale (geo.api.gouv.fr)
  surface_ha      double precision,
  pop15           double precision,          -- recensement : 15 ans ou plus
  agriculteurs    double precision,          -- PCS 1
  artisans        double precision,          -- PCS 2 : artisans, commerçants, chefs d'entreprise
  cadres          double precision,          -- PCS 3
  intermediaires  double precision,          -- PCS 4
  employes        double precision,          -- PCS 5
  ouvriers        double precision,          -- PCS 6
  retraites       double precision,          -- PCS 7
  autres_inactifs double precision,          -- PCS 8
  annee_rp        integer,
  revenu_median   double precision,          -- Filosofi : médiane du niveau de vie (€/an), absente pour les petites communes
  annee_revenu    integer,
  contour         text,                      -- anneaux extérieurs simplifiés, polylignes encodées (précision 1e-4), séparés par une espace
  maj_le          timestamptz not null default now()
);
create index if not exists admin_communes_profil_dep on public.admin_communes_profil (departement);

create table if not exists public.admin_communes_deps (
  departement text primary key,
  communes    integer not null default 0,
  avec_rp     integer not null default 0,
  maj_le      timestamptz not null default now()
);

alter table public.admin_communes_profil enable row level security;
alter table public.admin_communes_deps enable row level security;
drop policy if exists "communes_profil_equipe" on public.admin_communes_profil;
create policy "communes_profil_equipe" on public.admin_communes_profil for all to authenticated
  using (public.is_avisdoc_user()) with check (public.is_avisdoc_user());
drop policy if exists "communes_deps_equipe" on public.admin_communes_deps;
create policy "communes_deps_equipe" on public.admin_communes_deps for all to authenticated
  using (public.is_avisdoc_user()) with check (public.is_avisdoc_user());
