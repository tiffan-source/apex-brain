# authorization

L'accès aux objectifs : qui y participe, et ce que chacun peut y faire
([ADR 0015](../../docs/adr/0015-openfga-decide-de-l-acces.md)). Identité (tag `type:identity`) : seules
l'infrastructure et l'app la voient ; le métier ne sait pas qu'on vérifie un accès.

- `ObjectiveAccess` : le port. `allows` répond à « cette personne peut-elle faire ce geste ? »,
  `participants` à « qui participe ? ». En production, OpenFGA l'implémente (`libs/openfga`).
- `InMemoryObjectiveAccess` : la version en mémoire, pour les tests, et pour l'API tant qu'OpenFGA
  n'est pas configuré (elle refuse alors tout le monde).

Un nouveau geste s'ajoute à `ObjectivePermission` et au modèle (`libs/openfga/model.fga`), sous le même
nom.

- Lint : `npx nx lint authorization`
- Types : `npx nx typecheck authorization`
