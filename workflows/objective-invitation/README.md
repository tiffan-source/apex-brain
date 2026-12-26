# objective-invitation

Le workflow « inviter une personne sur un objectif »
([ADR 0016](../../docs/adr/0016-invitation-generique-workflow-par-ressource.md)). Propre aux objectifs, il
relie trois domaines qui ne se connaissent pas : `objective`, `user` et `invitation`.

```text
request() ─► { requestId }            la demande est prise, rien de plus

  vérifier l'objectif          OBJECTIVE_NOT_FOUND
  vérifier le destinataire     CANNOT_INVITE_YOURSELF
  inviter                      ALREADY_INVITED
    ├─► objective-invitation.succeeded { requestId, userId, objectiveId, invitationId }
    └─► objective-invitation.failed    { requestId, userId, objectiveId, code, message }
```

- `InviteToObjectiveWorkflow` : une instance par demande. Son issue n'arrive que par un événement
  (`events/objective-invitation-events.ts`) ; personne ne peut l'attendre.
- Ses acteurs (`workflow/actors.protocols.ts`) et les services qui les implémentent : `ObjectiveService` sur
  `IsMainObjectiveQuery`, `UserService` sur `GetUserByEmailQuery`, `InvitationService` sur
  `AddInvitationCommand`. Aucun cas d'usage, aucun dépôt.
- Ses erreurs sont dans `errors/`.
- Le droit d'inviter ne se vérifie pas ici : OpenFGA le décide à l'entrée de l'API (`can_invite`).
- Une demande interrompue par un arrêt du serveur n'est pas reprise, et n'a pas d'événement.

- Tests : `npx nx vite:test objective-invitation`
- Lint : `npx nx lint objective-invitation`
- Types : `npx nx typecheck objective-invitation`
