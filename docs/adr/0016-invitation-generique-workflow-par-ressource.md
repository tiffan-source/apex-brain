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
- **Une instance de workflow par invitation**, qui attend la réponse et finit avec elle (voir plus bas). Une demande
  rejetée finit aussitôt. Le runtime garde l'état final et libère sa mémoire
  ([ADR 0010](./0010-runtime-des-workflows-et-bus-d-evenements.md)).

### Répondre (28 décembre 2026)

Accepter et refuser prolongent le même workflow, `ObjectiveInvitationWorkflow` : son instance naît avec
l'invitation, attend la réponse, et finit quand l'invité accepte ou refuse. Un workflow par geste aurait
passé le relais par la base, sans rien pour ordonner deux gestes simultanés. Chaque réponse reste asynchrone :
`202 { requestId }`, puis `objective-invitation.accept.succeeded` ou `.failed`,
`objective-invitation.decline.succeeded` ou `.failed`.

- **La table fait foi, pas l'instance.** Chaque réponse commence par relire l'invitation. L'unicité et la liste des
  invitations d'une personne ont besoin de la table, le stockage des workflows ne cherchant que par clé ; et une
  sauvegarde d'état ratée n'est que journalisée. L'instance se rebâtit donc depuis la table quand son état manque
  ou ne se relit plus, ce qui arrivera : une invitation peut attendre des semaines, et la machine changer.
- **La clé est l'id de l'invitation, préfixé** (`objective-invitation:<id>`). Le stockage est commun aux workflows
  et cet id vient de l'URL : sans préfixe, l'id d'un objectif ouvrirait l'état de son assistant.
- **Une réponse à la fois.** Celles qui arrivent pendant une étape attendent leur tour, et chacune a son issue. Entre
  accepter et refuser, la première l'emporte. Chaque fait annoncé porte donc sa demande (`requestId`, `userId`).
- **Un échec ramène à l'attente** : une panne, ou la réponse de quelqu'un d'autre, ne ferme pas l'invitation. Il en va
  de même d'une panne pendant l'enregistrement de l'invitation, qui ne dit pas si elle s'est écrite.
- **Accepter** : trouver l'invitation ; vérifier que son adresse est celle du compte ; vérifier que l'objectif existe
  toujours ; enregistrer la collaboration ; effacer l'invitation. **Refuser** : les deux premières étapes, puis effacer.
  On peut refuser une invitation sur un objectif supprimé.
- **Le destinataire se vérifie dans le workflow**, pas par `@RequiresAccess` : OpenFGA ne connaît pas les
  invitations, qui visent une adresse et non un compte. C'est donc cette étape qui protège
  `GetInvitationQuery` et `RemoveInvitationCommand`, qui ne prennent aucun id de personne.
- **Un seul refus, `INVITATION_NOT_FOUND`**, que l'invitation n'existe plus, soit adressée à quelqu'un d'autre
  ou vise un objectif supprimé.
- **La collaboration est la relation `reader`** du modèle OpenFGA. Elle rend `participant`, qui ouvre la
  consultation des participants. Inviter reste au propriétaire.
- **La collaboration s'enregistre avant que l'invitation s'efface**, faute de transaction commune aux deux
  bases : une panne entre les deux laisse une invitation qu'on peut accepter de nouveau. L'ordre inverse
  pourrait la perdre sans rien donner. Refuser à ce moment-là échoue, et efface l'invitation restée : la
  personne est déjà collaboratrice.

### Refuser d'inviter un collaborateur (29 décembre 2026)

Une fois l'invitation acceptée, elle disparaît : l'unicité de la table ne protège plus de rien. Une étape du workflow,
juste avant d'enregistrer, demande donc à OpenFGA si le titulaire de l'adresse a déjà un droit de collaborateur sur
cet objectif, et refuse par `ALREADY_COLLABORATOR`.

- **Rien n'est gardé ailleurs** : la relation d'OpenFGA est la collaboration. L'effacer (retrait, départ) suffira à
  rendre une nouvelle invitation possible.
- **C'est un fait qu'on vérifie, pas un accès** : l'étape lit les relations enregistrées qui donnent un droit
  (`reader`), et non une permission `can_*`.
- **Une panne d'OpenFGA refuse l'invitation** (`UNKNOWN_ERROR`), plutôt que d'en faire une à tort.

### Annuler (29 décembre 2026)

`DELETE /v2/objectives/{objectiveId}/invitations/{invitationId}` est une réponse de plus dans la même machine, à la
suite des autres : trouver l'invitation, vérifier qu'elle porte sur cet objectif, l'effacer. La route répond
`202 { requestId }`, et non le `204` prévu par l'[ADR 0012](./0012-collaboration-sur-un-objectif.md) ; l'issue est
`objective-invitation.cancel.succeeded` ou `.failed`.

- **La permission est `can_invite`** : qui peut proposer un accès peut retirer sa proposition. Aucun rôle n'est exigé
  (ADR 0012).
- **OpenFGA répond pour l'objectif de la route, le workflow pour l'invitation.** Sans la seconde vérification, être
  propriétaire d'un objectif quelconque suffirait à annuler l'invitation d'un autre. L'échec est
  `INVITATION_NOT_FOUND`, et l'invitation attend toujours.
- **Entre annuler et accepter, la première demande prise l'emporte**, l'autre reçoit `INVITATION_NOT_FOUND`. Une
  acceptation qui a donné le droit sans pouvoir effacer l'invitation l'emporte aussi : annuler efface l'invitation
  restée, mais échoue.

### Quitter (29 décembre 2026)

`POST /v2/objectives/{objectiveId}/leave` : le collaborateur met fin lui-même à sa collaboration. Sa relation
s'efface d'OpenFGA, et la route répond `204`.

- **Pas de workflow, ni d'événement** : le geste ne touche qu'OpenFGA, ne traverse aucun domaine, n'attend personne et
  n'a rien à ordonner. La réponse donne donc l'issue, comme le prévoyait
  l'[ADR 0012](./0012-collaboration-sur-un-objectif.md). `CollaborationService`, qui sait déjà quelle relation donne un
  droit, porte le geste et sa règle ; l'API l'appelle.
- **Des faits, pas une permission.** La garde ne sait répondre que `404`, or le propriétaire doit apprendre pourquoi
  il ne part pas : la route n'a pas de `@RequiresAccess`, et le geste lit lui-même ce que la personne est pour
  l'objectif.

  | Elle est… | Réponse |
  |---|---|
  | propriétaire | `409 OWNER_CANNOT_LEAVE` : elle n'y collabore pas, elle le possède, et il ne change pas de propriétaire |
  | collaboratrice | `204`, sa relation est effacée |
  | ni l'un ni l'autre | `404 OBJECTIVE_NOT_FOUND`, la réponse faite à tout étranger |

- **La propriété l'emporte** : un propriétaire qui aurait aussi un droit de collaborateur reçoit `409`, et le garde.
- **On ne quitte que pour soi** : la personne vient du jeton, et seule sa relation sur cet objectif s'efface.
- **Rien d'autre à défaire** : la relation est la collaboration. La personne redevient étrangère, et une nouvelle
  invitation réussit.
- **Effacer une relation qui n'existe plus ne change rien** (`Authorization.deleteRelationship`) : deux départs
  simultanés réussissent tous les deux.

## Conséquences

- **L'issue ne sort pas encore du serveur** : l'événement est interne, et aucun flux ne le porte au client
  ([ADR 0014](./0014-temps-reel-un-flux-par-personne.md)). Un échec est journalisé.
- **Pas de clé étrangère vers l'objectif**, puisque la ressource est générique : le supprimer laisse ses
  invitations. Il faudra les effacer, comme sa relation dans OpenFGA.
- **L'état d'une invitation, final compris, reste dans le stockage des workflows** (Firestore), avec l'adresse
  invitée. C'est une trace technique ; « aucun historique » vaut pour les invitations.
- **Une réponse interrompue par un arrêt du serveur reprend à la réponse suivante**, avant elle : une acceptation
  interrompue l'emporte sur un refus envoyé après le redémarrage. Une demande d'inviter interrompue avant son
  écriture est perdue, et aucun événement ne le dit.
- **Une écriture dans OpenFGA dont la réponse se perd passe pour un échec** : l'acceptation est annoncée en panne, et
  refuser ou annuler ensuite efface l'invitation sans retirer le droit. Accepter de nouveau remet tout d'accord.
- **Une seule instance de l'API** : la file des réponses est dans la mémoire du processus qui héberge l'instance
  (ADR 0010).
- **Une acceptation simultanée peut échapper à la vérification** : si l'invité accepte entre celle-ci et
  l'enregistrement, un collaborateur garde une invitation en attente, faute de transaction commune aux deux
  bases. L'accepter ne change rien ; la refuser l'efface sans lui retirer son droit.
- **Quitter ne ferme pas une invitation restée en attente** (une acceptation qui a donné le droit sans pouvoir
  l'effacer, ou simultanée à une nouvelle invitation) : la personne partie peut l'accepter, et revenir. Le propriétaire
  l'a invitée, et peut annuler.
- **À déployer** : les deux migrations ; puis écrire la nouvelle version du modèle dans OpenFGA et donner son id à l'API
  (`FGA_MODEL_ID`). Avec l'ancienne, inviter répond `500`.
