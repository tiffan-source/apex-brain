-- Les invitations (docs/adr/0016-invitation-generique-workflow-par-ressource.md).
--
-- Une ligne est une invitation en attente : ni statut, ni historique. La ressource est un type et un id,
-- sans clé étrangère, puisqu'une invitation peut porter sur autre chose qu'un objectif.

create table public.invitations (
  id text primary key,
  recipient_email text not null,
  resource_type text not null,
  resource_id text not null,
  access_right text not null,
  created_at timestamptz not null default now(),

  constraint invitations_one_per_recipient unique (resource_type, resource_id, recipient_email),
  -- L'unicité ne vaut que si une adresse ne s'écrit que d'une façon.
  constraint invitations_recipient_normalized check (recipient_email = lower(btrim(recipient_email))),
  constraint invitations_right_known check (access_right in ('read'))
);

-- Rien n'y accède hors de l'API : la RLS est activée sans aucune politique, et seul le serveur a des droits.
alter table public.invitations enable row level security;
revoke all on table public.invitations from anon, authenticated;
grant select, insert, update, delete on table public.invitations to service_role;
