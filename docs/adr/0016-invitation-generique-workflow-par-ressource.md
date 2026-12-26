# ADR 0016 — Une invitation générique, un workflow propre aux objectifs

- Statut : accepté
- Date : 2026-12-26

## Contexte

Le propriétaire d'un objectif invite quelqu'un à le lire. C'est la troisième étape du partage, après
la consultation des participants et la propriété ([ADR 0015](./0015-openfga-decide-de-l-acces.md)).
L'[ADR 0012](./0012-collaboration-sur-un-objectif.md) rangeait invitations et collaborations dans un seul
domaine, lié à l'objectif. Depuis, OpenFGA garde les relations.

## Décision

| Sujet | Choix |
|---|---|
| Domaine invitation | générique : une ressource est un type et un id |
| Workflow d'invitation | propre aux objectifs |
| Collaborations | dans OpenFGA, sans domaine ni table |
| Historique des invitations | aucun |
| Statut d'une invitation | implicite : elle existe, donc elle attend |
| Interdiction de s'inviter soi-même | dans le domaine invitation |
| Unicité | un destinataire et une ressource |
| Exécution du workflow | asynchrone |
| Résultat | un événement |

- **Le domaine** (`libs/invitation`) invite une adresse e-mail sur une ressource, avec un droit. Il ne
  sait pas ce qu'est un objectif, ni qui a invité : l'adresse de cette personne ne lui sert qu'à refuser
  qu'elle s'invite, et n'est pas gardée.
- **L'unicité est une contrainte de la table**, pas une lecture avant l'écriture : deux demandes
  simultanées ne font qu'une invitation.
- **Le workflow** (`workflows/objective-invitation`) relie les deux domaines : l'objectif existe-t-il
  toujours, puis inviter. Partager une autre ressource demandera un autre workflow, pas un autre domaine. Il ne connaît que deux protocoles d'acteurs, `IObjectiveActor` et
  `IInvitationActor` ; leurs services passent par une query (`IsMainObjectiveQuery`) et par la commande
  « inviter » (`InviteUsecase`), comme `ChatService` pour l'assistant.
- **Le droit d'inviter** est une permission du modèle, `can_invite`, vérifiée à l'entrée de l'API. Le
  propriétaire seul l'a. Les étapes n'ont pas de propriétaire à elles : on n'y invite pas.
- **La route répond `202 { requestId }`** dès que la demande est prise. Elle ne refuse que ce qui se sait
  avant : le corps, le rôle (`premium` ou `admin`, ADR 0012), la permission. Le reste arrive par
  `objective-invitation.succeeded` ou `objective-invitation.failed`, sous le même `requestId`.
- **Une instance de workflow par demande, qui finit.** Le runtime garde son état final et libère sa mémoire
  ([ADR 0010](./0010-runtime-des-workflows-et-bus-d-evenements.md)).

## Conséquences

- **L'issue ne sort pas encore du serveur** : l'événement est interne, et aucun flux ne le porte au client
  ([ADR 0014](./0014-temps-reel-un-flux-par-personne.md)). Un échec est journalisé.
- **Pas de clé étrangère vers l'objectif**, puisque la ressource est générique : le supprimer laisse ses
  invitations. Il faudra les effacer, comme sa relation dans OpenFGA.
- **L'état final d'une demande reste dans le stockage des workflows** (Firestore), avec les deux adresses.
  C'est une trace technique, que rien ne lit ; « aucun historique » vaut pour les invitations.
- **Une demande interrompue par un arrêt du serveur est perdue** : personne ne redemande sa clé, et aucun
  événement ne le dit.
- **À déployer** : écrire la nouvelle version du modèle dans OpenFGA et donner son id à l'API
  (`FGA_MODEL_ID`). Avec l'ancienne, inviter répond `500`.
