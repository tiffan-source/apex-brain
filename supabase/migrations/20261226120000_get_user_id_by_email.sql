-- Retrouver un compte par son adresse (docs/adr/0016-invitation-generique-workflow-par-ressource.md).
--
-- Les comptes vivent dans le schéma `auth`, que l'API de données n'expose pas : la fonction les lit avec les
-- droits de son propriétaire (`security definer`), ne rend qu'un id, et seul le serveur peut l'appeler.
-- Supabase Auth garde les adresses en minuscules, uniques hors SSO.

create or replace function public.get_user_id_by_email(p_email text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select id::text
  from auth.users
  where email = lower(btrim(p_email)) and is_sso_user = false
$$;

revoke execute on function public.get_user_id_by_email(text) from public, anon, authenticated;
grant execute on function public.get_user_id_by_email(text) to service_role;
