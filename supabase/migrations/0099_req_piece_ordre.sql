-- Requérants : pièce « preuve d'inscription à l'Ordre » (avec l'année d'inscription).
--
-- · nouveau type de pièce « ordre » ;
-- · colonne annee_inscription (année d'inscription à l'Ordre, saisie par l'équipe).
--
-- La pièce d'identité reste à part : son fichier est supprimé dès le contrôle (RGPD),
-- seule la trace du contrôle est gardée (storage_path vidé, voir piece-controler).

alter table public.req_pieces drop constraint if exists req_pieces_type_check;
alter table public.req_pieces
  add constraint req_pieces_type_check check (type in ('rcp', 'urssaf', 'identite', 'ordre'));

alter table public.req_pieces add column if not exists annee_inscription int
  check (annee_inscription is null or annee_inscription between 1900 and 2100);
