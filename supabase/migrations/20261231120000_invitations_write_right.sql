-- Une invitation peut aussi proposer l'écriture (docs/adr/0016-invitation-generique-workflow-par-ressource.md).

alter table public.invitations
  drop constraint invitations_right_known,
  add constraint invitations_right_known check (access_right in ('read', 'write'));
