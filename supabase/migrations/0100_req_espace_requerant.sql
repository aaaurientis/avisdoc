-- Espace requérant (requerant.avisdoc.fr) : centre de gestion des requérants.
--
--   1. Formation : vidéo vue (couverture vérifiée côté portail), PDF ouverts.
--   2. Quiz : questions fixes (fonction requerant-espace), seuil minimum ; chaque
--      tentative est gardée, la réussite est reportée sur l'inscription.
--   3. Journées : facture et compte rendu par journée (les journées viennent de
--      l'export S3, rattachées par l'e-mail du requérant).
--   4. Documents expirés : relance périodique (colonne de déduplication).
--
-- À exécuter dans le SQL Editor du projet admin (wtovhzxymlqnfxyjxrdq).

-- ----------------------------------------------------------------------------
-- 1 & 2. Formation et quiz, sur l'inscription.
-- ----------------------------------------------------------------------------
alter table public.req_inscriptions
  add column if not exists formation_video_couverture int not null default 0,  -- % de la vidéo réellement vu
  add column if not exists formation_video_vue_le     timestamptz,
  add column if not exists formation_pdfs_vus         jsonb not null default '{}'::jsonb, -- { id: date d'ouverture }
  add column if not exists formation_terminee_le      timestamptz,
  add column if not exists quiz_score                 int,   -- meilleur score (bonnes réponses)
  add column if not exists quiz_total                 int,
  add column if not exists quiz_tentatives            int not null default 0,
  add column if not exists quiz_reussi_le             timestamptz;

create table if not exists public.req_quiz_tentatives (
  id             uuid primary key default gen_random_uuid(),
  inscription_id uuid not null references public.req_inscriptions (id) on delete cascade,
  at             timestamptz not null default now(),
  score          int not null,
  total          int not null,
  reussi         boolean not null,
  reponses       jsonb not null default '{}'::jsonb
);
create index if not exists idx_req_quiz_inscription on public.req_quiz_tentatives (inscription_id);

-- ----------------------------------------------------------------------------
-- 3. Journées du requérant : facture et compte rendu.
--    journee_cle = date|client|lieu (normalisés) — stable d'un export à l'autre.
-- ----------------------------------------------------------------------------
create table if not exists public.req_journees (
  id                 uuid primary key default gen_random_uuid(),
  inscription_id     uuid not null references public.req_inscriptions (id) on delete cascade,
  journee_cle        text not null,
  date               date not null,
  client             text,
  lieu               text,
  facture_path       text,
  facture_deposee_le timestamptz,
  cr                 jsonb,          -- compte rendu (formulaire structuré)
  cr_le              timestamptz,
  cr_rappel_le       timestamptz,    -- e-mail « compte rendu à remplir » envoyé
  cr_rappels         int not null default 0, -- nombre d'e-mails envoyés (2 au plus)
  created_at         timestamptz not null default now(),
  unique (inscription_id, journee_cle)
);
create index if not exists idx_req_journees_inscription on public.req_journees (inscription_id);

-- ----------------------------------------------------------------------------
-- 4. Relance des documents expirés.
-- ----------------------------------------------------------------------------
alter table public.req_pieces add column if not exists expiree_rappel_le timestamptz;

-- ----------------------------------------------------------------------------
-- RLS : l'équipe voit tout ; le requérant lit les siennes (écritures par les fonctions).
-- ----------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['req_quiz_tentatives', 'req_journees'] loop
    execute format('alter table public.%I enable row level security;', t);
    execute format('drop policy if exists "req_admin_all" on public.%I;', t);
    execute format(
      'create policy "req_admin_all" on public.%I for all to authenticated
         using (public.is_avisdoc_user()) with check (public.is_avisdoc_user());', t);
    execute format('drop policy if exists "req_self_read" on public.%I;', t);
    execute format(
      'create policy "req_self_read" on public.%I for select to authenticated
         using (exists (select 1 from public.req_inscriptions i
                        where i.id = inscription_id and i.auth_user_id = auth.uid()));', t);
  end loop;
end $$;

-- ----------------------------------------------------------------------------
-- Stockage : factures (privé, lecture équipe ; dépôt par URL signée) et supports de
-- formation (public : vidéo et PDF lus par le portail).
-- ----------------------------------------------------------------------------
insert into storage.buckets (id, name, public) values
  ('req-factures', 'req-factures', false),
  ('req-formation', 'req-formation', true)
on conflict (id) do nothing;

drop policy if exists "req_factures_admin_read" on storage.objects;
create policy "req_factures_admin_read" on storage.objects
  for select to authenticated
  using (bucket_id = 'req-factures' and public.is_avisdoc_user());
