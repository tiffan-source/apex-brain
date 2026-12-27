# objective-invitation

Les workflows « inviter une personne sur un objectif » et « accepter une invitation »
([ADR 0016](../../docs/adr/0016-invitation-generique-workflow-par-ressource.md)). Propres aux objectifs,
ils relient des domaines qui ne se connaissent pas : `objective`, `user` et `invitation`.

## Inviter

```text
request() ─► { requestId }            la demande est prise, rien de plus

  vérifier l'objectif          OBJECTIVE_NOT_FOUND
  vérifier le destinataire     CANNOT_INVITE_YOURSELF
  inviter                      ALREADY_INVITED
    ├─► objective-invitation.succeeded { requestId, userId, objectiveId, invitationId }
    └─► objective-invitation.failed    { requestId, userId, objectiveId, code, message }
```

## Accepter

```text
request() ─► { requestId }            la demande est prise, rien de plus

  trouver l'invitation         INVITATION_NOT_FOUND
  vérifier le destinataire     INVITATION_NOT_FOUND
  vérifier l'objectif          INVITATION_NOT_FOUND
  ajouter le collaborateur     la relation `reader`, dans OpenFGA
  effacer l'invitation
    ├─► objective-invitation-acceptance.succeeded { requestId, userId, invitationId, objectiveId }
    └─► objective-invitation-acceptance.failed    { requestId, userId, invitationId, code, message }
```

## Les deux

- `InviteToObjectiveWorkflow`, `AcceptObjectiveInvitationWorkflow` : une instance par demande.
  Son issue n'arrive que par un événement (`events/`) ; personne ne peut l'attendre.
- Ses acteurs (`workflow/actors.protocols.ts`) et les services qui les implémentent : `ObjectiveService` sur
  `IsMainObjectiveQuery`, `UserService` sur `GetUserByEmailQuery`, `InvitationService` sur
  `AddInvitationCommand`, `GetInvitationQuery` et `RemoveInvitationCommand`, `CollaborationService` sur
  `Authorization`. Aucun cas d'usage, aucun dépôt.
- Ses erreurs sont dans `errors/`.
- Le droit d'inviter ne se vérifie pas ici : OpenFGA le décide à l'entrée de l'API (`can_invite`). Que l'invitation
  soit adressée à qui l'accepte se vérifie au contraire ici : OpenFGA ne connaît pas les invitations.
- Une demande interrompue par un arrêt du serveur n'est pas reprise, et n'a pas d'événement.

- Tests : `npx nx vite:test objective-invitation`
- Lint : `npx nx lint objective-invitation`
- Types : `npx nx typecheck objective-invitation`
