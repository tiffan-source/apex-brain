-- Un objectif supprimé emporte ses invitations (docs/adr/0016-invitation-generique-workflow-par-ressource.md).
--
-- La ressource d'une invitation est générique, sans clé étrangère. Pour un objectif, ces deux triggers en
-- tiennent lieu : le premier est sa cascade, le second refuse une invitation arrivée après la suppression.

-- Le client web supprime encore des objectifs sans passer par l'API, et n'a aucun droit sur les invitations :
-- la fonction s'exécute avec ceux de son propriétaire.
create function public.delete_invitations_of_objective()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.invitations where resource_type = 'objective' and resource_id = old.id;
  return null;
end;
$$;

create trigger trg_delete_invitations_of_objective
after delete on public.objectives
for each row
execute function public.delete_invitations_of_objective();

-- Le verrou est celui d'une clé étrangère. Si une suppression est en cours, l'invitation l'attend, puis est
-- refusée ; si l'invitation est passée la première, la suppression l'attend, puis l'emporte.
create function public.check_invited_objective_exists()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  perform 1 from public.objectives where id = new.resource_id for key share;
  if not found then
    raise exception 'invitations_objective_exists: objective % does not exist', new.resource_id
      using errcode = 'foreign_key_violation';
  end if;
  return new;
end;
$$;

create trigger trg_check_invited_objective_exists
before insert on public.invitations
for each row
when (new.resource_type = 'objective')
execute function public.check_invited_objective_exists();

-- Les invitations laissées par les objectifs déjà supprimés : plus personne ne peut les accepter.
delete from public.invitations
where resource_type = 'objective'
  and not exists (select 1 from public.objectives where objectives.id = invitations.resource_id);
