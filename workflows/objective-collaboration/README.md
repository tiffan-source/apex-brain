# objective-collaboration

Le workflow de la collaboration à un objectif, une fois l'invitation acceptée
([ADR 0017](../../docs/adr/0017-une-collaboration-a-son-propre-workflow.md)). Pour l'instant, le propriétaire retire un
collaborateur.

`ObjectiveCollaborationWorkflow` a une instance par demande. Le geste rend `{ requestId }` dès que la demande est
prise ; son issue n'arrive que par un événement (`events/`), et personne ne peut l'attendre.

```text
remove()
  vérifier la collaboration    COLLABORATOR_NOT_FOUND
  y mettre fin                 les relations de collaborateur, dans OpenFGA
        objective-collaboration.remove.succeeded | .failed
```

- Son acteur (`workflow/actors.protocols.ts`) et le service qui l'implémente : `CollaborationService`, sur
  `Authorization`. Aucun cas d'usage, aucun dépôt.
- **Un droit ajouté au modèle s'ajoute à `COLLABORATOR_RELATIONS`** (`collaboration/`), sinon un retrait le laisserait.
- Ses erreurs sont dans `errors/`.
- Le droit de retirer ne se vérifie pas ici : OpenFGA le décide à l'entrée de l'API (`can_remove_collaborator`).

- Tests : `npx nx vite:test objective-collaboration`
- Lint : `npx nx lint objective-collaboration`
- Types : `npx nx typecheck objective-collaboration`
