# collaboration

Domaine collaboration : le lien entre un collaborateur et une ressource partagée, avec son droit
([ADR 0016](../../docs/adr/0016-invitation-generique-workflow-par-ressource.md)).

Il est **générique**, comme le domaine invitation : une ressource est un type et un id, sans plus. Il ne sait
ni ce qu'est un objectif, ni qui peut demander un geste : cela se décide à l'entrée de l'API
([ADR 0015](../../docs/adr/0015-openfga-decide-de-l-acces.md)).

- `Collaboration` : un collaborateur, une ressource, un droit (la lecture, seule pour l'instant).
- `LeaveSharedResourceUsecase` : quitter. Le collaborateur met fin lui-même à sa collaboration. Le propriétaire
  ne quitte pas sa ressource (`OWNER_CANNOT_LEAVE`) ; qui n'y collabore pas, ou plus, n'a rien à quitter
  (`COLLABORATION_NOT_FOUND`).
- `CollaborationRepository` : le port. Les collaborations n'ont pas de table : `libs/openfga` l'implémente sur
  les relations du système d'autorisation (`OpenFgaCollaborationRepository`).

Une collaboration naît quand un invité accepte. C'est encore le workflow d'invitation qui l'enregistre
(`workflows/objective-invitation`), sans passer par ce domaine.

- Tests : `npx nx vite:test collaboration`
- Lint : `npx nx lint collaboration`
- Types : `npx nx typecheck collaboration`
