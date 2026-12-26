# invitation

Domaine invitation : proposer au titulaire d'une adresse e-mail un droit sur une ressource
([ADR 0016](../../docs/adr/0016-invitation-generique-workflow-par-ressource.md)).

Il est **générique** : une ressource est un type et un id, sans plus. Il ne sait ni ce qu'est un
objectif, ni qui a le droit d'inviter (OpenFGA le décide à l'entrée de l'API), ni ce qui suit une
invitation (un workflow par type de ressource, `workflows/objective-invitation` pour les objectifs).

- `Invitation` : elle existe, donc elle attend une réponse. Ni statut, ni historique : y répondre ou
  l'annuler l'effacera.
- `InviteUsecase` : inviter. Refuse sa propre adresse (`CANNOT_INVITE_YOURSELF`) et une adresse déjà
  invitée sur la même ressource (`ALREADY_INVITED`).
- `InvitationRepository` : le port. L'unicité se joue dans l'insertion elle-même, pas dans une lecture
  avant elle : deux demandes simultanées ne font qu'une invitation.

- Tests : `npx nx vite:test invitation`
- Lint : `npx nx lint invitation`
- Types : `npx nx typecheck invitation`
