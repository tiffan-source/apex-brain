# objective-invitation

Le workflow de l'invitation sur un objectif : inviter, puis accepter, refuser ou annuler
([ADR 0016](../../docs/adr/0016-invitation-generique-workflow-par-ressource.md)). Propre aux objectifs,
il relie des domaines qui ne se connaissent pas : `objective`, `user` et `invitation`.

`ObjectiveInvitationWorkflow` a une instance par invitation. Chaque geste rend `{ requestId }` dès que la demande
est prise ; son issue n'arrive que par un événement (`events/`), et personne ne peut l'attendre.

```text
invite()
  vérifier l'objectif          OBJECTIVE_NOT_FOUND       ┐
  vérifier le destinataire     CANNOT_INVITE_YOURSELF    ├─► fin
  vérifier la collaboration    ALREADY_COLLABORATOR      │
  enregistrer                  ALREADY_INVITED,          ┘
                               OBJECTIVE_NOT_FOUND (supprimé entre-temps)
  si l'adresse n'a pas de compte confirmé :
    lui écrire                 l'inviter à rejoindre Apex
      si l'e-mail ne part pas  FAIL_TO_SEND_INVITATION, après avoir effacé l'invitation ─► fin
    │   objective-invitation.succeeded | .failed
    ▼
en attente d'une réponse ◄──────────────────────────── refus ou panne
    │
accept() | decline() | cancel()
  trouver l'invitation         INVITATION_NOT_FOUND
  si on annule :
    vérifier qu'elle porte     INVITATION_NOT_FOUND
    sur l'objectif demandé
  sinon :
    vérifier le destinataire   INVITATION_NOT_FOUND
  si on accepte :
    vérifier l'objectif        INVITATION_NOT_FOUND
    ajouter le collaborateur   la relation `reader`, dans OpenFGA
  effacer l'invitation ─► fin
        objective-invitation.accept.succeeded  | .accept.failed
        objective-invitation.decline.succeeded | .decline.failed
        objective-invitation.cancel.succeeded  | .cancel.failed
```

- **La table fait foi, pas l'instance** : chaque réponse y relit l'invitation, et une instance dont l'état manque
  ou ne se relit plus se rebâtit.
- **Une réponse à la fois**, annulation comprise : les suivantes attendent leur tour, et chacune a son issue.
- Ses acteurs (`workflow/actors.protocols.ts`) et les services qui les implémentent : `ObjectiveService` sur
  `IsMainObjectiveQuery`, `UserService` sur `GetUserByEmailQuery`, `InvitationService` sur
  `AddInvitationCommand`, `GetInvitationQuery` et `RemoveInvitationCommand`, `CollaborationService` sur
  `Authorization`, `EmailService` (qui remplit le template du message) sur `EmailSender`. Aucun cas d'usage, aucun dépôt.
- Ses erreurs sont dans `errors/`.
- Le droit d'inviter ou d'annuler ne se vérifie pas ici : OpenFGA le décide à l'entrée de l'API (`can_invite`). Que l'invitation
  soit adressée à qui y répond se vérifie au contraire ici : OpenFGA ne connaît pas les invitations.
- Une réponse interrompue par un arrêt du serveur reprend à la réponse suivante, avant elle.

- Tests : `npx nx vite:test objective-invitation`
- Lint : `npx nx lint objective-invitation`
- Types : `npx nx typecheck objective-invitation`
