# ADR 0018 — Ce qu'un objectif supprimé laisse hors de la base s'efface en arrière-plan

- Statut : accepté
- Date : 2027-01-01

## Contexte

Supprimer un objectif est un cas d'usage, et la base emporte tout ce qu'elle contient. Deux choses vivent ailleurs :
les relations de l'objectif dans OpenFGA ([ADR 0015](./0015-openfga-decide-de-l-acces.md)) et l'état de son assistant
dans Firestore. Aucune transaction n'est commune à ces trois stockages.

Une première version enchaînait ces effacements dans le contrôleur. Il décidait alors quoi nettoyer, quand, et comment
reprendre après une panne, ce qui n'est pas son rôle. La personne attendait OpenFGA, et recevait `500` pour un objectif
pourtant supprimé.

## Décision

- **La base note ce qu'il reste à faire.** Un trigger écrit chaque objectif principal supprimé dans
  `deleted_objectives`, dans la transaction de la suppression. Il couvre aussi les suppressions que le client web fait
  sans passer par l'API.
- **Une tâche de fond de l'API nettoie** (`DeletedObjectivesCleanup`), au démarrage puis chaque minute : elle efface
  l'état de l'assistant, puis les relations, puis la ligne. Une panne laisse la ligne, et le passage suivant
  recommence : chaque effacement peut être rejoué.
- **La route ne fait plus que la suppression** : elle répond `204` même si OpenFGA ou Firestore est en panne.
- **Ce n'est ni un cas d'usage, ni un workflow** : personne ne fait ce geste, et il n'a pas d'issue à annoncer. Le port
  `DeletedObjectives` ne prend pas d'`ownerId`, et aucune route ne s'en sert.

Écartés :

- un interceptor NestJS, qui ne ferait que déplacer la reprise après une panne ;
- un événement (`@OnEvent`), ni stocké ni rejoué ([ADR 0010](./0010-runtime-des-workflows-et-bus-d-evenements.md)) :
  une panne laisserait les accès pour toujours ;
- un workflow, que rien ne relance seul, et qui ferait de la suppression une de ses étapes.

## Conséquences

- **Les accès restent jusqu'au passage suivant**, et aussi longtemps qu'OpenFGA est en panne. Ils n'ouvrent que les
  participants d'un objectif qui n'existe plus : tout le reste lit d'abord la base.
- **Une réponse d'Akari en cours s'arrête au passage suivant**, et non plus aussitôt. Sans conversation, elle
  n'enregistre rien.
- **Quand l'API dort ou s'arrête, rien ne se perd** : les lignes attendent son démarrage.
- **Deux instances peuvent nettoyer le même objectif**, pendant un déploiement par exemple : le résultat est le même.
- **Les objectifs supprimés avant cette migration ne sont pas notés** : leurs relations restent dans OpenFGA.
- **La migration passe avant l'API** : sans la table, chaque passage échoue et le journalise, sans gêner le reste.
