-- Réglages des e-mails automatiques (Hub › Admin › E-mails automatiques).
--
-- Une ligne par e-mail (cle : voir src/admin/lib/mailsAuto.ts) :
--   - actif : false = l'e-mail ne part plus (la fonction fait le reste de son travail) ;
--   - destinataires : pour les e-mails internes à l'équipe, la liste qui remplace celle
--     écrite dans la fonction ; null = celle de la fonction.
-- Sans ligne, ou table absente : chaque fonction garde son comportement d'avant.
-- Lue par les fonctions (clé service) ; lue et écrite par l'équipe @avisdoc.fr.
-- À exécuter dans le SQL Editor du projet admin (wtovhzxymlqnfxyjxrdq).

create table if not exists public.admin_mails_reglages (
  cle            text primary key,
  actif          boolean not null default true,
  destinataires  text[],
  modifie_par    text,
  updated_at     timestamptz not null default now()
);

alter table public.admin_mails_reglages enable row level security;
drop policy if exists "admin_mails_reglages_equipe" on public.admin_mails_reglages;
create policy "admin_mails_reglages_equipe" on public.admin_mails_reglages
  for all to authenticated
  using (public.is_avisdoc_user()) with check (public.is_avisdoc_user());

drop trigger if exists trg_audit_admin_mails_reglages on public.admin_mails_reglages;
create trigger trg_audit_admin_mails_reglages
  after insert or update or delete on public.admin_mails_reglages
  for each row execute function public.audit_data_change();
