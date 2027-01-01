# authorization

L'autorisation, vue du code : « cette personne a-t-elle cette relation avec cette ressource ? »
([ADR 0015](../../docs/adr/0015-openfga-decide-de-l-acces.md)). Un mécanisme transversal (tag
`type:runtime`), comme `event-bus` et `workflow-runtime` : l'API et les workflows peuvent s'en servir, le
métier non, et la lib ne connaît aucune ressource en particulier.

- `Authorization` : le port. `check` vérifie un accès, `listUsers` rend les personnes qui ont une relation
  avec une ressource, `writeRelationship` enregistre une relation et `deleteRelationship` l'efface.
  `deleteRelationships` en efface plusieurs et `replaceRelationship` en remplace une par une autre, chacune en une
  seule écriture. En production, OpenFGA l'implémente (`libs/openfga`).
- `InMemoryAuthorization` : la version en mémoire. Elle ne connaît aucune règle, seulement ce qu'on lui
  accorde (`grant`). Pour les tests, et pour l'API tant qu'OpenFGA n'est pas configuré (elle refuse alors
  tout).

Une route n'appelle pas `check` elle-même : elle déclare ce qu'elle exige avec `@RequiresAccess`
(`apps/api/src/authorization/`).

- Lint : `npx nx lint authorization`
- Types : `npx nx typecheck authorization`
