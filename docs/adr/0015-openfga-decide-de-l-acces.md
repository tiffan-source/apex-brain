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

## Décision

OpenFGA décide de l'accès, et le métier n'en sait rien.

- **Le modèle** (`libs/openfga/model.fga`) sépare ce qu'on écrit de ce qu'OpenFGA en déduit : des
  relations (`owner`) et des permissions (`can_view_participants`). Le code demande toujours une
  permission, jamais « est-ce le propriétaire ? » : ouvrir un geste à d'autres ne touche que le modèle.
- **Une garde pose la question.** La route dit ce qu'elle exige,
  `@RequiresAccess('can_view_participants')`, et `ObjectiveAccessGuard` demande à OpenFGA pour la
  personne du jeton et l'objectif de l'URL, à la manière de `@Roles`
  ([ADR 0008](./0008-roles.md)). Écartés : un middleware, qui passe avant que NestJS ait choisi la
  route et ne saurait pas quoi demander ; un interceptor, fait pour transformer une réponse. La garde
  passe après la limitation de débit, pour qu'essayer des ids en série n'atteigne pas OpenFGA.
- **Un port entre les deux** : `ObjectiveAccess` (`libs/authorization`), sans NestJS ni OpenFGA.
- **Qui participe se lit dans les relations**, sans table à côté.
- **Un refus répond `404 OBJECTIVE_NOT_FOUND`**, comme partout ailleurs (ADR 0002). **Une panne répond
  `500`** : l'accès ne s'ouvre jamais sans réponse.

On avance par étapes, chacune un parcours complet. La première, la consultation des participants, ne
connaît que le propriétaire.

## Conséquences

- **Rien n'écrit encore les relations.** Seuls les tests en posent : en production, la consultation des
  participants refuse tout le monde tant qu'une étape suivante ne les écrit pas.
- **La propriété est notée deux fois**, `user_id` dans Supabase et `owner` dans OpenFGA. Les autres
  routes filtrent toujours sur `ownerId` ; elles passeront à la garde une étape après l'autre, puis
  `ownerId` quittera le métier.
- **OpenFGA est facultatif tant qu'il n'est pas déployé** : sans `FGA_API_URL`, l'API démarre et refuse
  la consultation à tous. Il deviendra obligatoire quand d'autres routes en dépendront.
- **Changer une règle** demande d'écrire une nouvelle version du modèle dans OpenFGA, puis de donner son
  id à l'API (`FGA_MODEL_ID`) : l'ancienne sert jusque-là.
