# invitation

Domaine invitation : la proposition faite au titulaire d'une adresse e-mail d'avoir un droit sur une
ressource ([ADR 0016](../../docs/adr/0016-invitation-generique-workflow-par-ressource.md)).

Il est **générique** : une ressource est un type et un id, sans plus. Il ne sait ni ce qu'est un
objectif, ni qui invite, ni qui en a le droit. Les règles propres à une ressource sont des étapes de son
workflow (`workflows/objective-invitation` pour les objectifs).

- `Invitation` : elle existe, donc elle attend une réponse. Ni statut, ni historique.
- `AddInvitationCommand` : l'enregistrer. L'unicité (destinataire et ressource) se joue dans l'écriture :
  deux demandes simultanées ne font qu'une invitation, et `added` dit laquelle. Une ressource supprimée est refusée
  de même (`resourceNotFound`), et emporte ses invitations.
- `GetInvitationQuery` : la retrouver par son id. Vérifier à qui elle est adressée revient à l'appelant.
- `RemoveInvitationCommand` : l'effacer, quand elle n'attend plus de réponse.

- Tests : `npx nx vite:test invitation`
- Lint : `npx nx lint invitation`
- Types : `npx nx typecheck invitation`
