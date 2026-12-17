-- Collaboration sur un objectif (docs/adr/0012-collaboration-sur-un-objectif.md).
--
-- Le propriétaire d'un objectif principal invite des adresses e-mail à y collaborer, avec un droit
-- (`read` ou `write`). Une invitation acceptée devient une collaboration, liée au compte qui accepte.
--
-- La collaboration n'existe qu'à travers l'API : la RLS est activée sur les deux tables sans aucune
-- politique, anon et authenticated n'y ont aucun droit, et le serveur (service_role) y accède en
-- filtrant lui-même sur une personne : le propriétaire, le collaborateur, ou l'adresse confirmée de
-- l'invité (docs/adr/0002-acces-aux-donnees.md). La RLS des objectifs et des pas ne change pas : elle
-- reste celle du propriétaire.

-- 1. Les invitations : une adresse (en minuscules, sans espaces autour), un droit, une date. Une
-- seule par objectif et par adresse. Elles n'expirent pas ; effacer l'objectif les emporte.
create table public.objective_invitations (
  id text not null,
  objective_id text not null,
  email text not null,
  "right" text not null,
  created_at timestamptz not null default now(),
  constraint objective_invitations_pkey primary key (id),
  constraint objective_invitations_objective_id_fkey
    foreign key (objective_id) references public.objectives (id) on delete cascade,
  constraint objective_invitations_objective_id_email_key unique (objective_id, email),
  constraint objective_invitations_email_normalized check (email <> '' and email = lower(btrim(email))),
  constraint objective_invitations_right_check check ("right" in ('read', 'write'))
);

-- Les invitations faites à une adresse : ce que lit l'invité.
create index idx_objective_invitations_email on public.objective_invitations (email);

-- 2. Les collaborations : une personne, un droit, la date de l'acceptation. Une seule par objectif
-- et par personne. Effacer l'objectif, ou le compte, les emporte.
create table public.objective_collaborations (
  objective_id text not null,
  user_id uuid not null,
  "right" text not null,
  created_at timestamptz not null default now(),
  constraint objective_collaborations_pkey primary key (objective_id, user_id),
  constraint objective_collaborations_objective_id_fkey
    foreign key (objective_id) references public.objectives (id) on delete cascade,
  constraint objective_collaborations_user_id_fkey
    foreign key (user_id) references auth.users (id) on delete cascade,
  constraint objective_collaborations_right_check check ("right" in ('read', 'write'))
);

-- Les objectifs partagés avec une personne : ce que lit le collaborateur.
create index idx_objective_collaborations_user_id on public.objective_collaborations (user_id);

-- 3. Ce qui se partage est un objectif principal, avec tout son arbre : jamais une étape seule.
create or replace function public.check_collaboration_targets_main_objective()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.objectives o
    where o.id = new.objective_id and o.parent_id is not null
  ) then
    raise exception 'Une invitation ou une collaboration vise un objectif principal (sans parent_id)'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

-- Une fonction de trigger n'a rien à faire dans l'API de données.
revoke execute on function public.check_collaboration_targets_main_objective() from public, anon, authenticated;

create trigger trg_objective_invitation_main_objective
before insert or update of objective_id on public.objective_invitations
for each row
execute function public.check_collaboration_targets_main_objective();

create trigger trg_objective_collaboration_main_objective
before insert or update of objective_id on public.objective_collaborations
for each row
execute function public.check_collaboration_targets_main_objective();

-- 4. Aucun accès hors du serveur.
alter table public.objective_invitations enable row level security;
alter table public.objective_collaborations enable row level security;

revoke all on table public.objective_invitations from anon, authenticated;
revoke all on table public.objective_collaborations from anon, authenticated;

grant select, insert, update, delete on table public.objective_invitations to service_role;
grant select, insert, update, delete on table public.objective_collaborations to service_role;

-- 5. Accepter une invitation : elle devient une collaboration en une seule instruction. Deux
-- acceptations simultanées ne créent pas deux collaborations : la seconde attend la première, ne
-- trouve plus l'invitation et ne rend rien. Filtré sur l'adresse confirmée de l'invité, que le
-- serveur lit dans l'annuaire. Une personne déjà collaboratrice (elle a changé d'adresse depuis)
-- garde une seule collaboration, avec le droit proposé.
create or replace function public.accept_objective_invitation(
  p_invitation_id text,
  p_user_id uuid,
  p_email text
)
returns setof public.objective_collaborations
language sql
volatile
set search_path = ''
as $$
  with accepted as (
    delete from public.objective_invitations i
    where i.id = p_invitation_id
      and i.email = lower(btrim(p_email))
    returning i.objective_id, i."right"
  )
  insert into public.objective_collaborations (objective_id, user_id, "right")
  select a.objective_id, p_user_id, a."right"
  from accepted a
  on conflict (objective_id, user_id) do update set "right" = excluded."right"
  returning *;
$$;

-- 6. Où se trouve un objectif, une étape ou un pas : l'objectif principal de son arbre, son titre et
-- son propriétaire. Une seule lecture, pour vérifier à l'entrée de l'API la place d'une personne sur
-- cet arbre. `kind` vaut `main-objective`, `stage` ou `step`.
create or replace function public.locate_objective_tree(p_element_id text)
returns table (kind text, main_objective_id text, main_objective_title text, owner_id uuid)
language sql
stable
set search_path = ''
as $$
  with recursive element as (
    -- Un pas : on part de l'objectif ou de l'étape qui le porte…
    select t.objective_id as holder_id, 'step'::text as kind, 0 as priority
    from public.tasks t
    where t.id = p_element_id
    union all
    -- … un objectif ou une étape : de lui-même.
    select o.id, case when o.parent_id is null then 'main-objective' else 'stage' end, 1
    from public.objectives o
    where o.id = p_element_id
  ),
  climb as (
    select o.id, o.parent_id, o.title, o.user_id, e.kind, e.priority
    from element e
    join public.objectives o on o.id = e.holder_id
    -- `union` et non `union all` : une boucle de parents, que rien ne doit créer, ne tournerait pas sans fin.
    union
    select parent.id, parent.parent_id, parent.title, parent.user_id, c.kind, c.priority
    from climb c
    join public.objectives parent on parent.id = c.parent_id
  )
  select c.kind, c.id, c.title, c.user_id
  from climb c
  where c.parent_id is null
  order by c.priority
  limit 1;
$$;

-- 7. Les arbres partagés avec une personne : les objectifs principaux où elle collabore et toutes
-- leurs étapes, puis leurs pas. Filtré sur le collaborateur.
create or replace function public.get_shared_objectives(p_user_id uuid)
returns setof public.objectives
language sql
stable
set search_path = ''
as $$
  with recursive shared as (
    select o.*
    from public.objectives o
    join public.objective_collaborations c on c.objective_id = o.id
    where c.user_id = p_user_id
    union
    select child.*
    from public.objectives child
    join shared s on child.parent_id = s.id
  )
  select * from shared;
$$;

create or replace function public.get_shared_tasks(p_user_id uuid)
returns setof public.tasks
language sql
stable
set search_path = ''
as $$
  select t.*
  from public.tasks t
  where t.objective_id in (select s.id from public.get_shared_objectives(p_user_id) s);
$$;

-- 8. L'annuaire des personnes. Les comptes vivent dans le schéma auth, que l'API de données n'expose
-- pas, et l'API d'administration de Supabase ne sait pas retrouver un compte par son adresse : ces
-- deux fonctions lisent auth.users avec les droits de leur propriétaire (security definer), et ne
-- rendent que ce que la collaboration montre d'une personne. `user_metadata` porte son nom affiché.

-- Le compte dont l'adresse **confirmée** est celle-ci, sans tenir compte de la casse ni des espaces
-- autour. Aucune ligne si personne n'a cette adresse, ou si son titulaire ne l'a pas confirmée.
create or replace function public.find_confirmed_account_by_email(p_email text)
returns table (id uuid, email text, email_confirmed boolean, user_metadata jsonb)
language sql
stable
security definer
set search_path = ''
as $$
  select u.id, u.email::text, true, coalesce(u.raw_user_meta_data, '{}'::jsonb)
  from auth.users u
  where lower(u.email) = lower(btrim(p_email))
    and u.email_confirmed_at is not null
  order by u.created_at, u.id
  limit 1;
$$;

-- Les comptes de ces personnes : leur adresse, si elle est confirmée, et leur nom.
create or replace function public.get_accounts(p_ids uuid[])
returns table (id uuid, email text, email_confirmed boolean, user_metadata jsonb)
language sql
stable
security definer
set search_path = ''
as $$
  select u.id, u.email::text, u.email_confirmed_at is not null, coalesce(u.raw_user_meta_data, '{}'::jsonb)
  from auth.users u
  where u.id = any (p_ids);
$$;

-- 9. Ces fonctions sont réservées au serveur. Sans ces `revoke`, toute fonction du schéma public
-- est exécutable par tous : n'importe quel compte lirait l'annuaire par l'API de données.
revoke execute on function public.accept_objective_invitation(text, uuid, text) from public, anon, authenticated;
revoke execute on function public.locate_objective_tree(text) from public, anon, authenticated;
revoke execute on function public.get_shared_objectives(uuid) from public, anon, authenticated;
revoke execute on function public.get_shared_tasks(uuid) from public, anon, authenticated;
revoke execute on function public.find_confirmed_account_by_email(text) from public, anon, authenticated;
revoke execute on function public.get_accounts(uuid[]) from public, anon, authenticated;

grant execute on function public.accept_objective_invitation(text, uuid, text) to service_role;
grant execute on function public.locate_objective_tree(text) to service_role;
grant execute on function public.get_shared_objectives(uuid) to service_role;
grant execute on function public.get_shared_tasks(uuid) to service_role;
grant execute on function public.find_confirmed_account_by_email(text) to service_role;
grant execute on function public.get_accounts(uuid[]) to service_role;
