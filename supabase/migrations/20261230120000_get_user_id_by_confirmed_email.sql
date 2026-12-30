-- Retrouver un compte par son adresse : les comptes confirmés seulement
-- (docs/adr/0016-invitation-generique-workflow-par-ressource.md).
--
-- Un compte qui n'a pas confirmé son adresse n'a pas prouvé qu'elle est à lui : il ne peut ni répondre à une
-- invitation faite à cette adresse, ni priver son titulaire de l'e-mail qui l'invite à rejoindre Apex.
-- `create or replace` garde les droits donnés par 20261226120000 : seul `service_role` peut l'appeler.

create or replace function public.get_user_id_by_email(p_email text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select id::text
  from auth.users
  where email = lower(btrim(p_email)) and is_sso_user = false and email_confirmed_at is not null
$$;
