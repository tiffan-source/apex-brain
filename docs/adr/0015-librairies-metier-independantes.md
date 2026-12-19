# ADR 0015 — Les librairies métier sont indépendantes

- Statut : accepté
- Date : 2026-12-19

## Contexte

Chaque domaine d'Apex a sa librairie (`objective`, `chat`, `ai`, `collaboration`), et le lint leur
interdit de s'importer : un domaine ne connaît que le noyau
([architecture](../architecture.md#la-règle-de-dépendance-vérifiée-par-le-lint)). `chat` et `ai`
vont plus loin que le lint : ils ne portent aucune trace d'un autre domaine. Une conversation est
rattachée à une « référence externe », dont `chat` ne sait pas qu'elle est un objectif.

La collaboration ([ADR 0012](./0012-collaboration-sur-un-objectif.md)) respectait le lint, pas
l'esprit. Pour ne pas importer `objective`, elle déclarait chez elle ce qu'elle voulait en savoir :
un port, `TreeLocator`, qui décrivait l'arbre d'un objectif (son objectif principal, son titre, son
propriétaire, la nature de l'élément) ; un service qui s'en servait, `TreePlaces` ; et la copie
d'une erreur de l'objectif, `OBJECTIVE_NOT_FOUND`. Aucun import, donc rien que le lint puisse voir.
Mais ce port ne s'implémentait qu'en lisant les données d'un autre domaine : la dépendance était
là, seulement cachée.

Il fallait dire ce qu'« indépendant » veut dire.

## Options

- **Assumer la dépendance** : `collaboration` importe `objective`, comme un workflow importe les
  domaines qu'il compose. La dépendance se voit, mais tout domaine peut alors en tirer un autre, et
  plus rien ne le distingue d'un workflow.
- **Interdire l'import, permettre le port** : ce que faisait la collaboration. Le lint reste vert,
  et la dépendance passe par un port que le domaine déclare lui-même.
- **Interdire les deux** : un domaine ne porte rien d'un autre, ni par un import, ni par ce qu'il
  déclare.

## Décision

**Une librairie métier ne dépend d'aucune autre : ni par ses imports, ni par ce qu'elle déclare.**

- **Elle n'importe que le noyau.** Le lint le vérifie (`type:domain`).
- **Elle ne déclare rien qui décrive un autre domaine** : ni port, ni type, ni erreur, ni service.
  De ce qui appartient à un autre, elle ne tient qu'un id, qu'elle reçoit et ne sait pas lire.
- **Le test, pour un port** : pour l'implémenter, faut-il rendre quelque chose qui appartient à un
  autre domaine (son titre, sa structure, son propriétaire) ? Si oui, ce port n'est pas à elle.
- **Elle répond avec ses propres erreurs.** La collaboration dit `INVITATION_NOT_FOUND` ou
  `COLLABORATOR_NOT_FOUND`, jamais `OBJECTIVE_NOT_FOUND`.

Ce qu'un geste doit savoir d'un autre domaine a trois chemins, et aucun ne passe par un port du
domaine :

| Le besoin | Où il vit | Exemples |
|---|---|---|
| une valeur que l'appelant connaît déjà | l'entrée du geste | l'id du propriétaire, l'adresse de la personne connectée |
| enchaîner plusieurs domaines ou services | un workflow | inviter un collaborateur ([ADR 0012](./0012-collaboration-sur-un-objectif.md#inviter-est-un-workflow)) |
| vérifier un droit avant le geste | un mécanisme d'accès, appelé à l'entrée de l'API | les rôles ([ADR 0008](./0008-roles.md)), le quota d'Akari ([ADR 0009](./0009-droits-akari.md)), la place sur un arbre |

Un mécanisme d'accès vit dans une lib à lui, à côté des domaines (`type:identity`) : il déclare ses
propres ports, et seules l'infrastructure et l'application le voient.

Écarté : assumer la dépendance, qui ferait de chaque domaine un workflow possible ; et le port
déclaré chez soi, que nous avons eu puis retiré. Il gardait le lint vert en cachant ce que la règle
voulait montrer.

## Conséquences

- **`libs/collaboration` ne sait plus rien de l'objectif** que son id. `TreeLocator`, `TreePlaces`
  et sa copie d'`OBJECTIVE_NOT_FOUND` en sortent. Ses six gestes ne dépendent que de son dépôt.
- **La place d'une personne sur un arbre a sa lib**, `libs/tree-access`, un mécanisme d'accès comme
  `akari-access`. Elle croise ce que deux domaines savent sans en importer aucun : à qui est l'arbre
  (`TreeLocator`, lu dans les tables des objectifs) et le droit que la personne y a reçu
  (`TreeRights`, que l'application lit dans le dépôt de la collaboration). `TreeAccessGuard`
  l'appelle.
- **Le contrat HTTP change sur quatre routes.** Annuler, changer le droit, retirer et quitter
  répondent toujours `404` à une personne étrangère, mais avec le code de la collaboration.
  `409 OWNER_CANNOT_LEAVE` disparaît : dire au propriétaire qu'il est propriétaire demandait de lire
  l'objectif. Il reçoit `404 COLLABORATOR_NOT_FOUND`, puisqu'il n'est pas collaborateur.
- **`NOT_A_MAIN_OBJECTIVE` devient une erreur du workflow d'invitation** : lui seul voit à la fois
  l'objectif et la collaboration.
- **Un adaptateur peut lire la table d'un autre domaine pour filtrer**, jamais pour en rendre
  quelque chose. Ceux de `chat` et de `collaboration` retrouvent le propriétaire par l'objectif
  ([ADR 0002](./0002-acces-aux-donnees.md)) : c'est la base qui porte les clés étrangères, pas la
  librairie.
- **Le lint ne voit que les imports.** Le reste de la règle se vérifie à la relecture, avec le test
  ci-dessus.
- **Reste à trancher : les lectures BFF qui croisent plusieurs domaines.** Celles de la
  collaboration rendent l'arbre d'un objectif partagé, son titre et le nom des personnes. Ce sont
  des ports pour les clients, sans règle métier ([ADR 0006](./0006-commandes-et-bff.md)), mais ils
  vivent dans `libs/collaboration`, qui déclare donc encore la forme d'un nœud d'objectif. De même,
  ses modèles appellent encore `objectiveId` ce que `chat` appelle une référence externe.
