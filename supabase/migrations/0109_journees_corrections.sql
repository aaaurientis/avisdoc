-- Corrections d'affectation des journées : pour une journée de dépistage, les requérants et les
-- experts (requis) qui y ont réellement participé. Le Hub en déduit les expertises de la journée :
-- celles envoyées le jour de la journée par l'un de ces requérants et rendues par l'un de ces
-- experts (sans expert choisi : le requérant et le jour suffisent). La correction l'emporte sur
-- l'extraction S3 : une expertise rattachée ici quitte la journée où l'export la mettait.
--
--   - journee_cle : clé de la journée dans le Hub (date|lieu|numéro ; journées historiques :
--     h|date|lieu|requérant), normalisée comme dans src/admin/lib/expertises.ts (cleJournee).
--   - requerants / requis : clés des personnes telles que dans l'extraction des expertises
--     (e-mail ou nom), en minuscules.
--   - date, client, lieu : rappel lisible de la journée corrigée (la journée peut disparaître
--     d'une extraction ultérieure ; la correction reste alors visible dans l'Admin).
--
-- Lue et écrite par le Hub (Admin › Affectations des journées, et détail d'une journée).
-- À exécuter dans le SQL Editor du projet admin (wtovhzxymlqnfxyjxrdq).

create table if not exists public.journees_corrections (
  id           uuid primary key default gen_random_uuid(),
  journee_cle  text not null unique,
  date         date not null,
  client       text not null default '',
  lieu         text not null default '',
  requerants   text[] not null default '{}',
  requis       text[] not null default '{}',
  note         text,
  modifie_par  text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists idx_journees_corrections_date on public.journees_corrections (date);

alter table public.journees_corrections enable row level security;
drop policy if exists "journees_corrections_equipe" on public.journees_corrections;
create policy "journees_corrections_equipe" on public.journees_corrections
  for all to authenticated
  using (public.is_avisdoc_user()) with check (public.is_avisdoc_user());

-- Traçabilité : chaque création, modification ou suppression est notée au journal d'audit.
drop trigger if exists trg_audit_journees_corrections on public.journees_corrections;
create trigger trg_audit_journees_corrections
  after insert or update or delete on public.journees_corrections
  for each row execute function public.audit_data_change();
