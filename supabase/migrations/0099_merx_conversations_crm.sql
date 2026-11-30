-- Chaque conversation avec Merx reste dans son CRM (Olivier, 30/11 : « chaque conversation
-- doit rester dans son bloc commercial et pas être mélangée aux autres »).
--
-- Les conversations existantes : le CRM de leur dernière recherche quand elles en ont lancé
-- une, sinon CRM Entreprise (le seul CRM avant le 09/11). Rejouable sans risque.

alter table public.admin_merx_conversations
  add column if not exists crm text not null default 'demarcher';

-- Le rattrapage ne touche que les conversations encore sur la valeur par défaut, et ne fait
-- pas remonter leur date (le déclencheur updated_at est suspendu le temps du rattrapage).
alter table public.admin_merx_conversations disable trigger trg_merx_conversations_updated;

update public.admin_merx_conversations c
   set crm = d.crm
  from (
    select distinct on (conversation_id) conversation_id, crm
      from public.admin_merx_demandes
     where conversation_id is not null
       and crm in ('demarcher', 'collectivites', 'mutuelles', 'intermediaires')
     order by conversation_id, created_at desc, id desc
  ) d
 where d.conversation_id = c.id
   and c.crm = 'demarcher'
   and d.crm <> 'demarcher';

alter table public.admin_merx_conversations enable trigger trg_merx_conversations_updated;

alter table public.admin_merx_conversations drop constraint if exists admin_merx_conversations_crm_check;
alter table public.admin_merx_conversations add constraint admin_merx_conversations_crm_check
  check (crm in ('demarcher', 'collectivites', 'mutuelles', 'intermediaires'));

create index if not exists idx_merx_conversations_owner_crm
  on public.admin_merx_conversations (lower(owner_email), crm, updated_at desc);
