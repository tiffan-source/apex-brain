# openfga

L'adaptateur OpenFGA du port `Authorization` (`libs/authorization`), le modèle d'Apex
([ADR 0015](../../docs/adr/0015-openfga-decide-de-l-acces.md)), et ce qu'OpenFGA garde pour le métier.

- `model.fga` : les règles. Les relations (`owner`, `reader`) sont des faits qu'on écrit ; OpenFGA en déduit qui
  participe et les permissions (`can_…`).
- `OpenFgaAuthorization` : traduit une question d'Apex pour le serveur, quelle que soit la ressource.
- `OpenFgaCollaborationRepository` : le dépôt du domaine collaboration (`libs/collaboration`). Une collaboration est
  une relation, sans table : il la lit et l'efface par `Authorization`, et sait quelle relation du modèle donne
  chaque droit.

## L'essayer en local

Avec Docker et la [CLI `fga`](https://openfga.dev/docs/getting-started/cli). Le serveur garde tout en
mémoire : les données partent avec lui.

```bash
docker run --detach --publish 8080:8080 openfga/openfga:v1.23.1 run

# Le test de bout en bout, qui prépare et efface ses propres données
FGA_TEST_URL=http://localhost:8080 npx nx vite:test api

# Ou à la main : un magasin avec le modèle, puis la propriétaire d'un objectif
fga store create --name apex --model libs/openfga/model.fga
fga tuple write --store-id <magasin> user:<id de la personne> owner objective:<id de l'objectif>
```

La deuxième façon demande de donner à l'API `FGA_API_URL`, `FGA_STORE_ID` (`store.id`) et `FGA_MODEL_ID`
(`model.authorization_model_id`), que `fga store create` affiche.

- Lint : `npx nx lint openfga`
- Types : `npx nx typecheck openfga`
