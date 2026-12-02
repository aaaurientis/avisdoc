-- Espaces clients indépendants du CRM (Hub › Clients › Espaces clients, bouton « Créer un espace »).
-- Un espace créé hors CRM est une ligne admin_clients avec crm = 'espace' : le portail
-- client.avisdoc.fr, les invitations, les documents générés et les rendez-vous marchent
-- à l'identique, mais la ligne n'apparaît dans aucun CRM (Pipeline, Synthèse, Merx…).
alter table public.admin_clients drop constraint if exists admin_clients_crm_check;
alter table public.admin_clients add constraint admin_clients_crm_check
  check (crm in ('demarcher', 'collectivites', 'mutuelles', 'intermediaires', 'espace'));
