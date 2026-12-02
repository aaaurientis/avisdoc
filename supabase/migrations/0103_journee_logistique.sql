-- Fiche logistique d'une journée de dépistage (modèle « Fiche logistique établissement »).
-- Remplie par le client sur client.avisdoc.fr (onglet Journées), complétée par AvisDoc dans le Hub
-- (infirmier(e) prestataire). Une fiche par journée : clé = date|client|lieu de l'extraction.
-- Le client n'écrit pas en direct : la fonction client-journees passe en service_role.

create table if not exists public.admin_journee_logistique (
  cle        text primary key,
  client_id  uuid references public.admin_clients (id) on delete set null,
  date       date not null,
  lieu       text not null default '',
  fiche      jsonb not null default '{}'::jsonb,
  maj_par    text,
  maj_le     timestamptz not null default now()
);
create index if not exists idx_ajl_client on public.admin_journee_logistique (client_id);
create index if not exists idx_ajl_date on public.admin_journee_logistique (date);

alter table public.admin_journee_logistique enable row level security;
drop policy if exists ajl_admin on public.admin_journee_logistique;
create policy ajl_admin on public.admin_journee_logistique
  for all to authenticated using (public.is_avisdoc_user()) with check (public.is_avisdoc_user());
