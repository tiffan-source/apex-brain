# ADR 0015 — Autorisation : OpenFGA décide, une garde lui demande

- Statut : accepté
- Date : 2026-12-24

## Contexte

Un objectif va se partager ([ADR 0012](./0012-collaboration-sur-un-objectif.md)). Aujourd'hui, la
propriété est mêlée au métier : chaque port reçoit `ownerId`, chaque adaptateur filtre sur `user_id`
([ADR 0002](./0002-acces-aux-donnees.md)). Pour ouvrir un objectif à d'autres personnes, il faudrait
calculer leurs droits à côté, puis recommencer pour chaque nouvelle sorte de ressource à partager.

## Options

- **Calculer les droits dans l'API, depuis des tables Supabase** (ADR 0012, essayé dans la
  [PR #36](https://github.com/tiffan-source/apex-brain/pull/36)) : l'API traduit la personne en
  propriétaire de l'arbre avant d'appeler le métier. Le couplage entre domaines ne fait que se déplacer
  au bord de l'API, et tout serait à refaire pour une autre ressource.
- **Écrire notre propre table de relations** (personne, ressource, lien) et le code qui en déduit les
  droits : pas de service en plus, mais l'héritage des droits le long d'un arbre serait à notre charge.
- **OpenFGA**, un serveur dédié à l'autorisation par relations (ReBAC) : les règles tiennent dans un
  modèle lisible, hors du code, et une nouvelle ressource y ajoute un type. En échange, un service de
  plus à faire tourner.

Et pour lui parler depuis le code :

- **Un port par ressource** (`ObjectiveAccess`, puis `ConversationAccess`, `DocumentAccess`…), la première
  version écrite : la garde, l'adaptateur et la doublure se recopieraient pour chacune, alors que la
  question ne change pas.
- **Un seul port, qui reprend les termes d'OpenFGA** : une personne, une relation, une ressource.

## Décision

OpenFGA décide des accès, et le métier n'en sait rien.

- **Une seule question, pour toute ressource** : cette personne a-t-elle cette relation avec cette
  ressource ? `Authorization` (`libs/authorization`) la pose,
  `check({ userId, relation, resource: { type, id } })`, et `listUsers` pose la même sans la personne :
  qui a cette relation ? C'est un mécanisme transversal (`type:runtime`), comme le bus d'événements :
  l'API et les workflows peuvent s'en servir, le métier non.
- **Les règles sont dans le modèle** (`libs/openfga/model.fga`). Il sépare ce qu'on écrit (`owner`) de ce
  qu'OpenFGA en déduit : qui participe (`participant`), et ce que chacun peut faire
  (`can_view_participants`). Une garde demande toujours une permission `can_…`, jamais `owner` : ouvrir
  un geste à d'autres personnes ne touche que le modèle.
- **Une garde pose la question.** La route dit ce qu'elle exige, et `AuthorizationGuard`, la même pour
  toutes les ressources, le demande à OpenFGA, à la manière de `@Roles`
  ([ADR 0008](./0008-roles.md)) :

  ```ts
  @RequiresAccess({ resource: 'objective', relation: 'can_view_participants', idParam: 'objectiveId' })
  ```

  Le type et la permission sont fixés par le serveur ; la requête n'apporte que l'id, dans l'URL, et la
  personne, dans son jeton. Écartés : un middleware, qui passe avant que NestJS ait choisi la route et ne
  saurait pas quoi demander ; un interceptor, fait pour transformer une réponse. La garde passe après la
  limitation de débit, pour qu'essayer des ids en série n'atteigne pas OpenFGA.
- **Qui participe se lit dans les relations**, sans table à côté.
- **Un refus répond `404`, sous le code de la ressource** (`OBJECTIVE_NOT_FOUND`), comme partout ailleurs
  (ADR 0002). **Une panne répond `500`** : l'accès ne s'ouvre jamais sans réponse.

- **Créer un objectif en rend propriétaire.** L'API choisit l'id, enregistre la relation `owner`
  (`Authorization.writeRelationship`), puis crée l'objectif. Les deux bases n'ont pas de transaction
  commune, et cet ordre rend une panne sans danger : au pire, une relation vise un objectif qui n'existe
  pas. Écartés : l'ordre inverse, qui peut laisser un objectif sans propriétaire ; un événement après la
  création, qui peut se perdre (ADR 0010). Une étape n'a pas de propriétaire à elle : un objectif se
  partage avec tout son arbre.

- **Écrire dans un arbre** (étape 21, 30 décembre 2026). Le droit porte sur l'objectif principal, et l'URL nomme souvent
  un pas ou une étape. La route le déclare avec `@RequiresWriteInTree('task', 'taskId')` : la garde retrouve l'objectif
  principal dans Supabase, puis demande `can_write` à OpenFGA. Écarté : enregistrer chaque étape et chaque pas dans
  OpenFGA, qu'il faudrait tenir à jour à chaque ajout, déplacement et suppression, sans transaction commune.
- **Qui voit l'arbre apprend ce qui lui manque** : un lecteur reçoit `403 WRITE_RIGHT_REQUIRED`, puisqu'il sait déjà que
  l'arbre existe. Toute autre personne reçoit le `404` d'un élément inconnu. Une route qui ne le prévoit pas répond `404`
  à tous.
- **Le geste perd `ownerId` en passant à la garde** : cocher écrit par `EditTaskCommand`, un port sans propriétaire, sur
  une seule ligne. Le pas garde le sien.

On avance par étapes, chacune un parcours complet : consulter les participants, puis devenir propriétaire
de l'objectif que l'on crée, puis inviter ([ADR 0016](./0016-invitation-generique-workflow-par-ressource.md)).

## Conséquences

- **Créer un objectif dépend d'OpenFGA**, dès qu'il est configuré : s'il ne répond pas, la création répond
  `500`.
- **Les objectifs créés avant qu'OpenFGA soit configuré n'y ont pas de propriétaire** : la consultation de
  leurs participants est refusée, tant que leurs relations n'ont pas été reprises depuis Supabase.
- **Cocher un pas aussi dépend d'OpenFGA**, pour tout le monde : sans lui, ou sur un objectif dont il ne connaît pas le
  propriétaire, cocher répond `404` même au propriétaire. Le déployer et reprendre les propriétaires passe avant.
- **Supprimer un objectif n'efface pas encore sa relation** : son ancien propriétaire peut toujours
  consulter ses participants, et n'y trouve que lui.
- **La propriété est notée deux fois**, `user_id` dans Supabase et `owner` dans OpenFGA. Les autres
  routes filtrent toujours sur `ownerId` ; elles passeront à la garde une étape après l'autre, puis
  `ownerId` quittera le métier.
- **OpenFGA est facultatif tant qu'il n'est pas déployé** : sans `FGA_API_URL`, l'API démarre et refuse
  à tous ce qui lui demande une permission. Il deviendra obligatoire quand d'autres routes en dépendront.
- **Changer une règle** demande d'écrire une nouvelle version du modèle dans OpenFGA, puis de donner son
  id à l'API (`FGA_MODEL_ID`) : l'ancienne sert jusque-là.
