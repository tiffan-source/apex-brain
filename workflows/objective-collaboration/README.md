# objective-collaboration

Le workflow de la collaboration à un objectif, une fois l'invitation acceptée
([ADR 0017](../../docs/adr/0017-une-collaboration-a-son-propre-workflow.md)). Deux gestes y mettent fin : le
propriétaire retire un collaborateur, ou le collaborateur quitte l'objectif. Un troisième change son droit.

`ObjectiveCollaborationWorkflow` a une instance par demande. Le geste rend `{ requestId }` dès que la demande est
prise ; son issue n'arrive que par un événement (`events/`), et personne ne peut l'attendre.

```text
leave()             refuser au propriétaire      OWNER_CANNOT_LEAVE
remove(), leave()   vérifier la collaboration    COLLABORATOR_NOT_FOUND
                    y mettre fin                 les relations de collaborateur, dans OpenFGA

        objective-collaboration.remove.succeeded | .failed
        objective-collaboration.leave.succeeded  | .failed

changeRight()       remplacer le droit           COLLABORATOR_NOT_FOUND s'il n'y en a aucun

        objective-collaboration.change-right.succeeded | .failed
```

- Son acteur (`workflow/actors.protocols.ts`) et le service qui l'implémente : `CollaborationService`, sur
  `Authorization`. Aucun cas d'usage, aucun dépôt.
- **Un droit ajouté au modèle s'ajoute à `RELATION_OF_RIGHT`** (`collaboration/`), sinon retirer et quitter le
  laisseraient.
- **Changer un droit remplace une relation, n'en écrit jamais une seule** : une personne retirée au même moment ne
  redevient pas collaboratrice.
- Ses erreurs sont dans `errors/`.
- Le droit de faire un geste ne se vérifie pas ici : OpenFGA le décide à l'entrée de l'API (`can_remove_collaborator`,
  `can_request_leave`, `can_change_collaborator_right`).

- Tests : `npx nx vite:test objective-collaboration`
- Lint : `npx nx lint objective-collaboration`
- Types : `npx nx typecheck objective-collaboration`
