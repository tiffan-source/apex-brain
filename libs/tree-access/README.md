# tree-access

La place d'une personne sur un arbre : son propriétaire, quelqu'un qui y a reçu un droit (lecture
ou écriture), ou personne. C'est ce que l'entrée de l'API demande avant une commande qui vise un
objectif, une étape ou un pas
([ADR 0012](../../docs/adr/0012-collaboration-sur-un-objectif.md#le-droit-à-lentrée-de-lapi)).

Un mécanisme du système, pas du métier, comme `akari-access` : la lib n'a pas de cas d'usage (ni
`usecases/`, ni `Result`). Identité (tag `type:identity`) : seules l'infrastructure et l'app la
voient, aucun domaine ni aucun workflow ne peut l'importer.

Elle existe parce que cette place croise ce que deux domaines savent, et qu'une librairie métier ne
porte rien d'un autre domaine
([ADR 0015](../../docs/adr/0015-librairies-metier-independantes.md)) : à qui est un arbre regarde
les objectifs, le droit qu'une personne y a reçu regarde la collaboration. Elle n'importe ni l'un
ni l'autre : elle déclare ses deux ports, et l'infrastructure et l'application les branchent.

- `TreePlaces.of(personne, élément)` : la place, rendue comme une valeur (`owner`, `write`, `read`
  ou `none`), avec le propriétaire et l'objectif principal de l'arbre, sauf pour qui n'y a aucune
  place : on ne lui dit rien de l'arbre, pas même qu'il existe. Relue à chaque demande : un droit
  changé ou retiré compte dès la requête suivante.
- `rightCovers(droit, exigence)` : ce qu'un droit couvre de ce qu'un geste exige (`read`, `write`
  ou `owner`). Aucun droit ne couvre ce qui revient au propriétaire.
- Ports : `TreeLocator` (à qui est l'arbre d'un élément : son objectif principal, son
  propriétaire) et `TreeRights` (le droit qu'une personne a reçu sur un arbre). `TreeLocator` est
  le seul port du serveur qui ne filtre sur personne, puisqu'on lui demande justement à qui est
  l'arbre : il ne rend rien de son contenu. En production : `SupabaseTreeLocator`
  (`libs/supabase`, une lecture dans les tables des objectifs) et `CollaborationTreeRights`
  (`apps/api/src/tree-access/`, qui lit le dépôt de la collaboration).
- La garde `TreeAccessGuard` (`apps/api/src/tree-access/`) ne décide rien : elle demande la place,
  et traduit en HTTP (`403 WRITE_RIGHT_REQUIRED`, `403 OWNER_ONLY`, ou le propriétaire de l'arbre
  donné à la commande).
- En mémoire : `InMemoryTreeLocator` et `InMemoryTreeRights` dans `@org/tree-access/testing`.

- Tests : `npx nx vite:test tree-access`
- Lint : `npx nx lint tree-access`
- Types : `npx nx typecheck tree-access`
