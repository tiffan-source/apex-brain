-- Les objectifs supprimés dont il reste à effacer ce qui vit hors de la base : leurs relations dans OpenFGA et
-- l'état de leur assistant (docs/adr/0018-nettoyage-en-arriere-plan-des-objectifs-supprimes.md).
--
-- Une ligne est un nettoyage à faire : l'API le fait en arrière-plan, puis l'efface.

create table public.deleted_objectives (
  objective_id text primary key,
  deleted_at timestamptz not null default now()
);

-- Rien n'y accède hors de l'API : la RLS est activée sans aucune politique, et seul le serveur a des droits.
alter table public.deleted_objectives enable row level security;
revoke all on table public.deleted_objectives from anon, authenticated;
grant select, insert, update, delete on table public.deleted_objectives to service_role;

-- Dans la transaction de la suppression : l'objectif ne part jamais sans sa ligne. Le client web supprime encore des
-- objectifs sans passer par l'API, et n'a aucun droit sur cette table : la fonction s'exécute avec ceux de son
-- propriétaire.
create function public.record_deleted_objective()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.deleted_objectives (objective_id) values (old.id) on conflict do nothing;
  return null;
end;
$$;

-- Une étape n'a ni relation, ni assistant.
create trigger trg_record_deleted_objective
after delete on public.objectives
for each row
when (old.parent_id is null)
execute function public.record_deleted_objective();
