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
| Interdiction de s'inviter soi-même | une étape du workflow |
| Unicité | un destinataire et une ressource |
| Exécution du workflow | asynchrone |
| Résultat | un événement |

- **Le domaine** (`libs/invitation`) invite une adresse e-mail sur une ressource, avec un droit. Il ne
  sait pas ce qu'est un objectif, ni qui a invité.
- **L'unicité est une contrainte de la table**, pas une lecture avant l'écriture : deux demandes
  simultanées ne font qu'une invitation. La commande le dit (`added`), le workflow en fait un refus.
- **Le workflow** (`workflows/objective-invitation`) porte les règles qui traversent les domaines, une étape
  chacune : l'objectif existe toujours ; l'adresse invitée n'est pas celle du compte qui invite ; puis
  inviter. Il définit leurs erreurs. Partager une autre ressource demandera un autre workflow, pas un autre
  domaine.
- **Il ne connaît que des protocoles d'acteurs**, dont les services passent par des queries et des commandes,
  jamais par un cas d'usage ni un dépôt : `IsMainObjectiveQuery`, `GetUserByEmailQuery`,
  `AddInvitationCommand`.
- **`IsMainObjectiveQuery` ne prend pas d'`ownerId`** : OpenFGA a déjà dit que la personne peut inviter. Le
  filtrer encore donnerait deux réponses à la même question, et refuserait à tort le jour où quelqu'un
  d'autre que le propriétaire pourra inviter. Elle ne s'appelle donc que derrière cette vérification.
- **Retrouver une personne par son adresse** est une query du domaine `user`. Elle ne rend qu'un id : le
  workflow ne voit toujours pas les rôles ([ADR 0008](./0008-roles.md)). Le lint lui ouvre `user`, et lui
  ferme encore `auth` et `akari-access`. Une adresse sans compte peut être invitée.
- **Le droit d'inviter** est une permission du modèle, `can_invite`, vérifiée à l'entrée de l'API. Le
  propriétaire seul l'a. Les étapes n'ont pas de propriétaire à elles : on n'y invite pas.
- **La route répond `202 { requestId }`** dès que la demande est prise. Elle ne refuse que ce qui se sait
  avant : le corps, le rôle (`premium` ou `admin`, ADR 0012), la permission. Le reste arrive par
  `objective-invitation.succeeded` ou `objective-invitation.failed`, sous le même `requestId`.
- **Une instance de workflow par demande, qui finit.** Le runtime garde son état final et libère sa mémoire
  ([ADR 0010](./0010-runtime-des-workflows-et-bus-d-evenements.md)).

### Accepter (28 décembre 2026)

Accepter est un second workflow de la même lib, `AcceptObjectiveInvitationWorkflow`, sous les mêmes règles :
`202 { requestId }`, une instance par demande, l'issue par un événement
(`objective-invitation-acceptance.succeeded` ou `.failed`).

- **Ses étapes** : trouver l'invitation ; vérifier que son adresse est celle du compte qui accepte ; vérifier
  que l'objectif existe toujours ; enregistrer la collaboration ; effacer l'invitation.
- **Le destinataire se vérifie dans le workflow**, pas par `@RequiresAccess` : OpenFGA ne connaît pas les
  invitations, qui visent une adresse et non un compte. C'est donc cette étape qui protège
  `GetInvitationQuery` et `RemoveInvitationCommand`, qui ne prennent aucun id de personne.
- **Un seul refus, `INVITATION_NOT_FOUND`**, que l'invitation n'existe plus, soit adressée à quelqu'un d'autre
  ou vise un objectif supprimé.
- **La collaboration est la relation `reader`** du modèle OpenFGA. Elle rend `participant`, qui ouvre la
  consultation des participants. Inviter reste au propriétaire.
- **La collaboration s'enregistre avant que l'invitation s'efface**, faute de transaction commune aux deux
  bases : une panne entre les deux laisse une invitation qu'on peut accepter de nouveau. L'ordre inverse
  pourrait la perdre sans rien donner.

## Conséquences

- **L'issue ne sort pas encore du serveur** : l'événement est interne, et aucun flux ne le porte au client
  ([ADR 0014](./0014-temps-reel-un-flux-par-personne.md)). Un échec est journalisé.
- **Pas de clé étrangère vers l'objectif**, puisque la ressource est générique : le supprimer laisse ses
  invitations. Il faudra les effacer, comme sa relation dans OpenFGA.
- **L'état final d'une demande reste dans le stockage des workflows** (Firestore), avec l'adresse invitée.
  C'est une trace technique, que rien ne lit ; « aucun historique » vaut pour les invitations.
- **Une demande interrompue par un arrêt du serveur est perdue** : personne ne redemande sa clé, et aucun
  événement ne le dit.
- **Annuler devra compter avec une acceptation en cours** : l'invitation est lue, puis effacée après que la
  collaboration est enregistrée. Annulée entre les deux, elle donne quand même une collaboration.
- **Un collaborateur peut être invité de nouveau**, puisque son invitation a disparu. Accepter ne change alors
  rien.
- **À déployer** : les deux migrations ; puis écrire la nouvelle version du modèle dans OpenFGA et donner son id à l'API
  (`FGA_MODEL_ID`). Avec l'ancienne, inviter répond `500`.
