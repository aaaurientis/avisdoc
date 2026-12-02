-- Documents (Hub › Documents) : drapeau « disponible dans l'espace requérant ».
-- Les documents cochés apparaissent dans l'onglet « Supports » du portail requérant
-- (lus par la fonction requerant-espace, avec la clé de service : pas de RLS à ouvrir).
alter table public.admin_documents
  add column if not exists espace_requerant boolean not null default false;
