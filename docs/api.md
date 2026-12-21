# Contrat de l'API

Le document OpenAPI complet est servi par l'API : `/docs` (Swagger UI) et `/docs-json` (pour
générer un client typé). Ce document-ci en donne la vue d'ensemble et les règles communes.

## Règles communes

- **Versions** : toutes les routes sont sous `/v2`, sauf `/health`. Pour les objectifs et les pas,
  la v2 sépare les **commandes** (un geste nommé chacune) des **lectures BFF** (tag `bff`)
  ([ADR 0006](./adr/0006-commandes-et-bff.md)). La v1 a été retirée : `/v1/…` répond
  `404 NOT_FOUND` ([ADR 0007](./adr/0007-retrait-de-la-v1.md)).
- **Authentification** : `Authorization: Bearer <accessToken>` sur toute route sauf
  `/v2/auth/register`, `/v2/auth/login`, `/v2/auth/refresh` et `/health`.
- **Rôles** : une personne a des rôles (`standard`, `premium`, `admin`) ; tout nouveau compte
  reçoit `standard`, et un compte sans rôle n'a accès à rien. Une route réservée répond
  `403 FORBIDDEN` à une personne connectée dont aucun rôle ne l'ouvre. Deux le sont : l'envoi d'un
  message à Akari (les trois rôles) et l'invitation d'un collaborateur (`premium`, `admin`)
  ([ADR 0008](./adr/0008-roles.md)).
- **Corps** : JSON. Les dates en entrée acceptent `2027-04-01` ou un instant ISO 8601 ; en sortie,
  ce sont des instants ISO 8601 (`2027-04-01T00:00:00.000Z`).
- **Réponses** : le corps d'une réponse réussie est la sortie du cas d'usage, telle quelle (mêmes
  noms de champs que dans Apex). Les commandes rendent toujours l'entité entière (`null` ou `""`
  pour ce qui est vide).
- **Une route qui déclenche un workflow répond `202`**, dès que la demande est prise en compte, sans
  attendre la fin du traitement : l'envoi d'un message à Akari, l'invitation d'un collaborateur.
  Sa réponse ne dit que les erreurs de cette prise en compte (une requête mal formée, un droit qui
  manque). Ce que le workflow en fait ensuite, il le fait savoir par ses événements
  ([ADR 0010](./adr/0010-runtime-des-workflows-et-bus-d-evenements.md)) : ce n'est jamais dans la
  réponse.
- **Propriété** : on ne voit et ne modifie que ce qui nous appartient, ou ce qu'un propriétaire a
  partagé avec nous, dans la limite de notre droit
  (voir [Collaboration sur un objectif](#collaboration-sur-un-objectif)). Un élément d'une autre
  personne, sur lequel on n'a aucun droit, répond `404`, comme un élément qui n'existe pas.
- **Limitation de débit** : par personne connectée (sinon par adresse IP), sur une minute
  (`THROTTLE_*_LIMIT`). Au-delà : `429 TOO_MANY_REQUESTS`.

## Erreurs

Toujours sous la forme :

```json
{ "error": { "code": "TASK_NOT_FOUND", "message": "Task with ID t1 not found" } }
```

Le **code** est le contrat : le client choisit sa phrase d'après lui. Le **message** est technique
(en anglais) et ne doit jamais être montré tel quel ; celui d'une panne inattendue est masqué.
`VALIDATION_ERROR` détaille les champs refusés dans `details: [{ path, message }]`, et
`AKARI_QUOTA_EXCEEDED` le quota épuisé dans `details: { limit, used, window, resetsAt }` (voir
[Conversation et assistant](#conversation-et-assistant)).

| Statut | Codes |
|---|---|
| 400 | `VALIDATION_ERROR`, `BAD_REQUEST` (JSON illisible), `WEAK_PASSWORD`, `INVALID_EMAIL` |
| 401 | `UNAUTHENTICATED` (jeton absent ou invalide), `INVALID_CREDENTIALS`, `INVALID_SESSION` |
| 403 | `EMAIL_NOT_CONFIRMED`, `FORBIDDEN` (aucun rôle de la personne n'ouvre la route), `AKARI_QUOTA_EXCEEDED` (quota d'Akari épuisé), `WRITE_RIGHT_REQUIRED` (un collaborateur en lecture tente de changer), `OWNER_ONLY` (un collaborateur tente un geste du propriétaire) |
| 404 | `OBJECTIVE_NOT_FOUND`, `TASK_NOT_FOUND`, `CONVERSATION_NOT_FOUND`, `INVITATION_NOT_FOUND`, `COLLABORATOR_NOT_FOUND`, `NOT_FOUND` (route) |
| 409 | `USER_ALREADY_EXIST`, `WORKFLOW_BUSY`, `NO_PENDING_PERMISSION` |
| 429 | `TOO_MANY_REQUESTS` |
| 500 | `FAIL_TO_SAVE_OBJECTIVE`, `FAIL_TO_SAVE_TASK`, `UNKNOWN_ERROR` |

`OBJECTIVE_NOT_FOUND`, `NOT_A_MAIN_OBJECTIVE`, `CANNOT_INVITE_YOURSELF`, `ALREADY_INVITED`,
`ALREADY_COLLABORATOR` et `FAIL_TO_SEND_INVITATION` sont aussi les codes d'une invitation qui
n'aboutit pas. Ceux-là ne sont pas des réponses HTTP : le workflow d'invitation les publie (voir
[Inviter : une demande, puis une issue](#inviter--une-demande-puis-une-issue)).

## Authentification

| Méthode et route | Cas d'usage | Corps | Réponse |
|---|---|---|---|
| `POST /v2/auth/register` | `CreateNewUserUseCase` | `{ email, password }` | `201 { user, session \| null }` |
| `POST /v2/auth/login` | `LogUserInUseCase` | `{ email, password }` | `200 { user, session }` |
| `POST /v2/auth/refresh` | `RefreshSessionUseCase` | `{ refreshToken }` | `200 { user, session }` |
| `POST /v2/auth/logout` | `LogUserOutUseCase` | — | `204` |
| `GET /v2/auth/me` | `GetCurrentUserUseCase` | — | `200 { id, name, email, roles }` |

`user` vaut `{ id, name, email, roles }` (`name` : le nom d'affichage, à défaut l'e-mail ;
`roles` : `standard`, `premium`, `admin`, au moins `standard` pour un nouveau compte, lus dans le jeton : un rôle donné compte
au prochain renouvellement) ; `session` vaut `{ accessToken, refreshToken, expiresAt }`. `session` est `null` à l'inscription tant que
l'e-mail doit être confirmé. Le client renouvelle la session avant `expiresAt` ou sur un `401`.

## Objectifs, étapes et pas (v2)

### Commandes

Chaque commande porte une intention, et son `operationId` OpenAPI est son nom. Elle rend l'entité
créée ou modifiée, entière mais sans ses enfants, pour que le client la remplace dans son arbre en
cache sans tout relire :

- `ObjectiveEntity` : `{ id, title, description, why, dueDate | null, parentObjectiveId | null, done }` ;
- `TaskEntity` : `{ id, title, importance, urgency, done, objectiveId }`.

| Méthode et route | `operationId` (cas d'usage) | Corps | Réponse | Exige |
|---|---|---|---|---|
| `POST /v2/objectives` | `createObjective` | `{ title, description?, why?, dueDate? }` | `201 ObjectiveEntity` | — |
| `POST /v2/objectives/{objectiveId}/sub-objectives` | `addSubObjective` | `{ title }` | `201 ObjectiveEntity` | écriture |
| `POST /v2/objectives/{objectiveId}/tasks` | `addTaskToObjective` | `{ title, importance, urgency }` | `201 TaskEntity` | écriture |
| `PATCH /v2/objectives/{objectiveId}/rename` | `renameObjective` | `{ title }` | `200 ObjectiveEntity` | écriture |
| `PATCH /v2/objectives/{objectiveId}/clarify` | `clarifyObjective` | `{ description?, why? }` (au moins un) | `200 ObjectiveEntity` | écriture |
| `PATCH /v2/objectives/{objectiveId}/set-deadline` | `setObjectiveDeadline` | `{ dueDate }` | `200 ObjectiveEntity` | écriture |
| `PATCH /v2/objectives/{objectiveId}/remove-deadline` | `removeObjectiveDeadline` | — | `200 ObjectiveEntity` | écriture |
| `DELETE /v2/objectives/{objectiveId}` | `deleteObjective` | — | `204` | propriétaire |
| `PATCH /v2/tasks/{taskId}/rename` | `renameTask` | `{ title }` | `200 TaskEntity` | écriture |
| `PATCH /v2/tasks/{taskId}/reprioritize` | `reprioritizeTask` | `{ importance, urgency }` | `200 TaskEntity` | écriture |
| `PATCH /v2/tasks/{taskId}/move` | `moveTask` | `{ objectiveId }` | `200 TaskEntity` | écriture |
| `PATCH /v2/tasks/{taskId}/complete` | `completeTask` | — | `200 TaskEntity` | écriture |
| `PATCH /v2/tasks/{taskId}/reopen` | `reopenTask` | — | `200 TaskEntity` | écriture |
| `DELETE /v2/tasks/{taskId}` | `deleteTask` | — | `204` | propriétaire |
| `GET /v2/tasks/today-focus` | `whatIsTodayFocus` | — | `200 [{ id, title, objectiveId, important, urgent, dueDate?, done }]` | — |

- **Exige** : ce qu'il faut être sur l'arbre visé pour faire le geste. Le propriétaire peut tout ;
  un collaborateur le peut si son droit suffit, sinon il reçoit `403 WRITE_RIGHT_REQUIRED` ou
  `403 OWNER_ONLY` ; `—` : la route ne vise l'arbre de personne d'autre
  (voir [Collaboration sur un objectif](#collaboration-sur-un-objectif)).
- Les commandes sur un objectif valent aussi pour une étape.
- `clarifyObjective` : un champ absent reste inchangé, `""` le vide ; `{}` répond
  `400 VALIDATION_ERROR`.
- Une commande sans effet réussit (`200` avec l'entité) : `completeTask` sur un pas fait,
  `reopenTask` sur un pas à faire, `removeObjectiveDeadline` sans échéance, `moveTask` vers
  l'objectif qui porte déjà le pas. Un client peut la rejouer après une coupure.
- `moveTask` déplace un pas dans son arbre : vers l'objectif principal ou une de ses étapes, à
  n'importe quel niveau (ADR 0011). Une destination hors de l'arbre répond `404 OBJECTIVE_NOT_FOUND`,
  comme une destination inconnue ou appartenant à une autre personne.
- `deleteObjective` vaut pour un objectif comme pour une étape, et emporte tout ce qui en dépend :
  ses étapes, leurs pas et, pour un objectif principal, sa conversation, ses messages et son
  assistant (arrêté même en plein tour). Supprimer une étape ne touche ni à son objectif, ni à sa
  conversation. La suppression est définitive : il n'y a pas de corbeille.
- Supprimer un élément déjà supprimé (double appui, nouvel essai après une coupure) répond `404` :
  le client peut le traiter comme un succès.
- `importance` et `urgency` vont de 1 à 5 (à partir de 3 : important, urgent).
- `whatIsTodayFocus` reste un cas d'usage : il porte la règle de priorité du jour. Il ne compte que
  les pas des objectifs dont la personne est propriétaire, jamais ceux d'un objectif partagé avec elle.
- `done` d'une `ObjectiveEntity` est celui de la base (voir plus bas).

### Lectures BFF

Des lectures taillées pour les clients d'Apex (web et mobile), sans logique métier : un port que
l'infrastructure implémente directement.

| Méthode et route | `operationId` | Réponse |
|---|---|---|
| `GET /v2/bff/objective-tree` | `getObjectiveTree` | `200 { objectives: ObjectiveTreeNode[] }` |

- `getObjectiveTree` ne rend que les objectifs dont la personne est propriétaire. Ceux qu'on a
  partagés avec elle se lisent par `GET /v2/bff/shared-objective-tree`
  (voir [Collaboration sur un objectif](#collaboration-sur-un-objectif)).
- `ObjectiveTreeNode` : `{ id, title, description, why, dueDate | null, done, tasks: [{ id, title,
  importance, urgency, done }], subObjectives: ObjectiveTreeNode[] }`. Seuls les objectifs principaux
  sont à la racine ; les étapes sont emboîtées à toute profondeur.
- **`done` d'un objectif ou d'une étape est lu tel qu'il est en base, sans calcul.** Rien ne tient
  la colonne à jour pour l'instant : elle vaut `false` à la création et y reste, même quand tous les
  pas sont faits. C'est assumé ([ADR 0006](./adr/0006-commandes-et-bff.md)). Le `done` des pas est juste.
- Les étapes d'un objectif n'ont aucun ordre, les pas d'une étape non plus : ils sont indépendants,
  aucun n'en attend un autre. Les listes sont triées par création, puis par id, pour que l'affichage
  ne saute pas d'une lecture à l'autre : ce tri ne porte aucun sens.

## Collaboration sur un objectif

Le propriétaire d'un objectif principal l'ouvre à d'autres personnes, les collaborateurs, chacune
avec un **droit** valable sur tout l'arbre ([ADR 0012](./adr/0012-collaboration-sur-un-objectif.md)) :

- `read` (lecture) : voir tout l'arbre ;
- `write` (écriture) : en plus, y créer et y changer. Jamais effacer.

Effacer, inviter, annuler une invitation, changer un droit et retirer un collaborateur restent au
propriétaire. Ce qu'un collaborateur ajoute appartient au propriétaire : il n'y a ni auteur, ni pas
attribué à quelqu'un. Ce qui se partage est un objectif principal avec tout son arbre, jamais une
étape ni un pas seuls.

### Ce que chaque route exige

Chaque route qui vise un arbre, par un objectif, une étape ou un pas, exige la lecture, l'écriture
ou le propriétaire (colonne **Exige** des tableaux). L'API regarde la place de la personne sur cet
arbre avant le geste :

| La personne est… | Réponse |
|---|---|
| le propriétaire | le geste se fait |
| un collaborateur dont le droit suffit | le geste se fait, dans l'arbre du propriétaire |
| un collaborateur en lecture sur une route qui exige l'écriture | `403 WRITE_RIGHT_REQUIRED` |
| un collaborateur sur une route qui exige le propriétaire | `403 OWNER_ONLY` |
| étrangère à l'arbre | `404`, comme pour un élément qui n'existe pas |

- Un droit changé compte dès la requête suivante. Après un départ ou un retrait, la personne est de
  nouveau étrangère à l'arbre : `404`.
- `moveTask` reste dans l'arbre : un collaborateur ne déplace pas un pas vers un autre objectif du
  propriétaire (`404 OBJECTIVE_NOT_FOUND`).
- Une route qui n'exige rien (`—`) ne s'ouvre pas aux collaborateurs : `getObjectiveTree` et
  `whatIsTodayFocus` ne rendent que ce dont la personne est propriétaire.
- `inviteCollaborator` répond `202` à une personne étrangère à l'arbre, comme au propriétaire : la
  route ne fait que prendre la demande, et c'est le workflow d'invitation qui la lui refuse
  (`OBJECTIVE_NOT_FOUND`). Un collaborateur, lui, est refusé à l'entrée (`403 OWNER_ONLY`).
- **Akari n'est pas encore ouvert aux collaborateurs** : sur un objectif partagé, les routes de la
  conversation et de l'assistant leur répondent `404 CONVERSATION_NOT_FOUND`
  ([ADR 0013](./adr/0013-akari-par-participant.md)).

### Gestes

| Méthode et route | `operationId` | Corps | Réponse | Qui |
|---|---|---|---|---|
| `POST /v2/objectives/{objectiveId}/invitations` | `inviteCollaborator` | `{ email, right }` | `202 { requestId }` | le propriétaire, rôle `premium` ou `admin` |
| `DELETE /v2/objectives/{objectiveId}/invitations/{invitationId}` | `cancelInvitation` | — | `204` | le propriétaire |
| `PATCH /v2/objectives/{objectiveId}/collaborators/{collaboratorId}/change-right` | `changeCollaboratorRight` | `{ right }` | `200 { id, right }` | le propriétaire |
| `DELETE /v2/objectives/{objectiveId}/collaborators/{collaboratorId}` | `removeCollaborator` | — | `204` | le propriétaire |
| `POST /v2/objectives/{objectiveId}/leave` | `leaveObjective` | — | `204` | le collaborateur lui-même |
| `POST /v2/invitations/{invitationId}/accept` | `acceptInvitation` | — | `200 { objectiveId, right }` | l'invité |
| `POST /v2/invitations/{invitationId}/decline` | `declineInvitation` | — | `204` | l'invité |

- `Collaborator` : `{ id, name, email, right }`, où `id` est celui de la personne (c'est le
  `collaboratorId` des routes) et `name` son nom affiché, à défaut son adresse.
- **Inviter** vise une adresse e-mail, pas un compte. L'adresse est nettoyée (espaces autour,
  minuscules) et se compare partout sans tenir compte de la casse. La route prend la demande et
  répond `202` : l'invitation se fait ensuite, sans que la requête l'attende (voir
  [Inviter : une demande, puis une issue](#inviter--une-demande-puis-une-issue)).
- **Seul inviter est réservé à un rôle.** Tout compte peut être invité, accepter et collaborer. Un
  propriétaire qui n'est plus `premium` garde ses collaborateurs et ses invitations, et peut
  toujours annuler, changer un droit et retirer.
- **Une invitation attend sans expirer.** Acceptée, elle devient une collaboration ; refusée ou
  annulée, elle disparaît, et le propriétaire peut inviter de nouveau. Son droit ne se change pas :
  on l'annule et on réinvite.
- **Accepter et refuser** valent pour l'adresse du compte de la personne connectée, jamais pour une
  adresse lue dans la requête. Toute autre invitation (faite à une autre adresse, annulée, déjà
  acceptée, ou dont l'objectif a été effacé) répond `404 INVITATION_NOT_FOUND`. Qu'une adresse
  appartienne bien à son titulaire, c'est Supabase Auth qui le garantit (confirmation d'e-mail,
  sans laquelle on ne se connecte pas). Accepter
  est une seule opération : deux requêtes simultanées ne créent qu'une collaboration, et la seconde
  répond `404`.
- `changeCollaboratorRight` et `removeCollaborator` sur une personne qui ne collabore pas à cet
  objectif : `404 COLLABORATOR_NOT_FOUND`. Redonner le même droit réussit. `cancelInvitation` sur
  une invitation d'un autre objectif que celui de la route : `404 INVITATION_NOT_FOUND`.
- **Sur ces trois gestes, une personne étrangère à l'objectif reçoit les mêmes `404`** : pour elle,
  il n'y a ni invitation à annuler, ni collaborateur à régler. La collaboration répond avec ses
  propres codes, jamais `OBJECTIVE_NOT_FOUND` : elle ne sait rien de l'objectif.
- `leaveObjective` : qui ne collabore pas à l'objectif n'a rien à quitter
  (`404 COLLABORATOR_NOT_FOUND`). C'est le cas d'une personne étrangère, d'un ancien collaborateur,
  et du propriétaire lui-même, qui n'est pas collaborateur de son objectif. Ce qu'un collaborateur a
  ajouté reste dans l'arbre après son départ ou son retrait.

### Inviter : une demande, puis une issue

Inviter déclenche un workflow ([ADR 0012](./adr/0012-collaboration-sur-un-objectif.md#inviter-est-un-workflow)).
La route ne l'attend pas :

```text
POST /v2/objectives/{objectiveId}/invitations  { email, right }
  └─► 202 { requestId }             la demande est prise en compte, rien de plus

      le workflow, sans la requête
        ├─ invitée     ─► collaboration-invitation.invitation.succeeded  { requestId, userId, objectiveId, invitationId }
        └─ pas invitée ─► collaboration-invitation.invitation.failed     { requestId, userId, objectiveId, code, step, message }
```

- **`202 { requestId }`** : `requestId` identifie la demande, et se retrouve dans l'événement de
  son issue. La réponse est la même que l'adresse ait un compte ou non, que l'objectif existe ou
  non : elle ne dit rien de l'invitation, qui n'existe pas encore.
- **Ce que la route refuse elle-même**, avant de prendre la demande : `400 VALIDATION_ERROR` (le
  corps), `401`, `403 FORBIDDEN` (un compte ni `premium` ni `admin`), `403 OWNER_ONLY` (un
  collaborateur de l'objectif), `429`. Et `500 UNKNOWN_ERROR` si la demande ne peut pas être prise
  en compte : aucun workflow n'est alors lancé.
- **Ce que le workflow décide**, et que la réponse ne dit jamais. Une invitation faite : elle est
  enregistrée ; sans compte à cette adresse, son titulaire reçoit un e-mail qui l'invite à
  rejoindre Apex, sinon il n'est prévenu que dans l'application. Une invitation qui n'aboutit pas
  porte un code, dans l'ordre des vérifications :

  | `code` | Pourquoi |
  |---|---|
  | `OBJECTIVE_NOT_FOUND` | l'objectif n'est pas à la personne, ou n'existe pas (ou plus) |
  | `NOT_A_MAIN_OBJECTIVE` | c'est une étape : seul un objectif principal se partage |
  | `CANNOT_INVITE_YOURSELF` | c'est sa propre adresse |
  | `ALREADY_INVITED` | l'adresse est déjà invitée sur cet objectif |
  | `ALREADY_COLLABORATOR` | l'adresse est celle d'un collaborateur |
  | `FAIL_TO_SEND_INVITATION` | l'e-mail n'est pas parti : l'invitation est défaite, le propriétaire peut recommencer |
  | `UNKNOWN_ERROR` | une panne ; son message, technique, ne sort pas du serveur |

- **Comment un client apprend l'issue, aujourd'hui.** Une invitation faite apparaît dans
  `pendingInvitations` de `GET /v2/bff/objectives/{objectiveId}/participants` : le client relit
  cette lecture après sa demande. Un refus ou une panne n'est pas encore porté jusqu'à lui :
  l'événement est publié dans le serveur, qui le journalise. Le porter au client, à celui qui a
  invité (l'issue de sa demande, avec son `requestId` et le code d'un refus) comme à l'invité (une
  invitation reçue), revient au flux par personne
  ([ADR 0014](./adr/0014-temps-reel-un-flux-par-personne.md),
  [#22](https://github.com/tiffan-source/apex-brain/issues/22)), qui n'existe pas encore.
- **Une invitation interrompue par un redémarrage du serveur n'est pas reprise**, et aucun
  événement n'en dit l'issue. Si elle était déjà enregistrée, elle reste en attente : le
  propriétaire la voit, et peut l'annuler.

Ce qui a changé le 21 décembre 2026, quand le geste a cessé d'attendre la fin de l'invitation :

| | Avant | Maintenant |
|---|---|---|
| Réussite | `201` et l'invitation `{ id, objectiveId, email, right, createdAt }` | `202 { requestId }` ; l'invitation se lit dans `pendingInvitations` |
| Objectif d'une autre personne, ou inconnu | `404 OBJECTIVE_NOT_FOUND` | `202`, puis l'événement d'échec `OBJECTIVE_NOT_FOUND` |
| Étape, sa propre adresse, adresse déjà invitée ou collaboratrice | `409` et le code | `202`, puis l'événement d'échec avec le même code |
| E-mail qui ne part pas | `500 FAIL_TO_SEND_INVITATION` | `202`, puis l'événement d'échec `FAIL_TO_SEND_INVITATION` |
| Panne pendant l'invitation | `500 UNKNOWN_ERROR` | `202`, puis l'événement d'échec `UNKNOWN_ERROR` |
| Corps invalide, rôle, collaborateur | `400`, `403 FORBIDDEN`, `403 OWNER_ONLY` | inchangé |

Aucun client n'appelait encore cette route.

### Lectures BFF

| Méthode et route | `operationId` | Réponse | Exige |
|---|---|---|---|
| `GET /v2/bff/shared-objective-tree` | `getSharedObjectiveTree` | `200 { objectives: SharedObjective[] }` | — |
| `GET /v2/bff/objectives/{objectiveId}/participants` | `getObjectiveParticipants` | `200 Participants` | lecture |
| `GET /v2/bff/invitations` | `getInvitations` | `200 { invitations: ReceivedInvitation[] }` | — |

- `SharedObjective` : un objectif principal où la personne est collaboratrice, avec tout son arbre.
  Les mêmes champs qu'un `ObjectiveTreeNode` (ses étapes et ses pas emboîtés de la même façon,
  `SharedObjectiveTreeNode` dans OpenAPI), plus `right` (le droit de la personne) et
  `owner: { name, email }`. Jamais ses propres objectifs : les deux lectures se complètent.
- `Participants` : `{ owner: { id, name, email }, collaborators: Collaborator[],
  pendingInvitations: [{ id, email, right, createdAt }] }`, pour un objectif principal (`404
  OBJECTIVE_NOT_FOUND` pour une étape, ou pour une personne étrangère). Tous les participants
  voient le propriétaire et les collaborateurs, donc leurs adresses ; `pendingInvitations` n'est
  rempli que pour le propriétaire, et vaut `[]` pour un collaborateur.
- `ReceivedInvitation` : `{ id, objectiveTitle, right, invitedBy: { name, email }, createdAt }`,
  pour les invitations faites à l'adresse du compte de la personne. Avant d'accepter, l'invité ne
  voit rien d'autre de l'objectif que son titre.
- Les listes sont triées par création (date d'invitation, date d'acceptation), pour un affichage
  stable.

## Conversation et assistant

| Méthode et route | Capacité | Corps | Réponse |
|---|---|---|---|
| `GET /v2/objectives/{objectiveId}/conversation` | `GetConversationsQuery` | — | `200 { id, messages: [{ id, sender, content, createdAt }] }` |
| `GET /v2/objectives/{objectiveId}/assistant` | `startWorkFlow` + `getState` | — | `200 WorkflowState` |
| `GET /v2/objectives/{objectiveId}/assistant/events` | les événements de l'assistant en direct (SSE, voir plus bas) | — | `200 text/event-stream` |
| `POST /v2/objectives/{objectiveId}/assistant/messages` | `sendMessage` (rôles `standard`, `premium`, `admin`) | `{ message }` | `202 WorkflowState` |
| `POST /v2/objectives/{objectiveId}/assistant/permission` | `respondToPermission` | `{ granted, toolCallId? }` | `202 WorkflowState` |

Seul un objectif principal a une conversation (une étape, ou un objectif supprimé, répond
`404 CONVERSATION_NOT_FOUND`), et seule sa propriétaire y accède pour l'instant : un collaborateur
reçoit la même réponse sur ces routes ([ADR 0013](./adr/0013-akari-par-participant.md)). L'envoi d'un message répond `403 FORBIDDEN` à un compte sans rôle
`standard`, `premium` ou `admin` ; la lecture de l'état et la réponse à une demande d'accord restent
ouvertes, pour qu'un tour déjà lancé puisse finir.

**Quota d'Akari.** Chaque rôle a une règle : une limite de messages (ou illimité) sur une fenêtre
(`total`, `day` ou `month`).
Au départ, `standard` a 3 messages au total, `premium` et `admin` sont illimités. Avec plusieurs
rôles, la règle la plus généreuse l'emporte. Les règles se règlent sans déploiement, dans la console
Firestore ([ADR 0009](./adr/0009-droits-akari.md)) ; un changement vaut dès l'envoi suivant. Seul
compte un **tour réussi** : un message auquel Akari a répondu (un tour qui a demandé un accord
compte une fois, accord donné ou refusé). Un tour en panne (`lastError`), un tour abandonné ou un
envoi refusé ne comptent pas, et supprimer un objectif ne rend pas ses messages. L'envoi répond :

- `403 FORBIDDEN` quand aucun des rôles de la personne n'a de règle ;
- `403 AKARI_QUOTA_EXCEEDED` quand le quota est épuisé, avec
  `details: { limit, used, window, resetsAt }` : la limite de la règle, les tours déjà comptés dans
  la fenêtre, la fenêtre, et l'instant de sa remise à zéro.

Les fenêtres sont **calendaires, en UTC**, quel que soit le fuseau de la personne :

| `window` | Compte les tours… | `resetsAt` |
|---|---|---|
| `total` | depuis toujours | `null` : jamais remis à zéro |
| `day` | depuis minuit UTC | le prochain minuit UTC |
| `month` | depuis le 1ᵉʳ du mois à minuit UTC | le 1ᵉʳ du mois suivant à minuit UTC |

`resetsAt` est le début de la fenêtre suivante, en ISO 8601 UTC : à cet instant précis, l'envoi est
de nouveau accepté. Le client le convertit dans le fuseau de la personne pour lui dire quand revenir
(minuit UTC n'est pas minuit chez elle). Changer la fenêtre d'une règle n'efface rien : les tours
déjà enregistrés sont recomptés dans la nouvelle fenêtre dès l'envoi suivant.

```json
{ "error": { "code": "AKARI_QUOTA_EXCEEDED", "message": "…",
  "details": { "limit": 3, "used": 3, "window": "total", "resetsAt": null } } }

{ "error": { "code": "AKARI_QUOTA_EXCEEDED", "message": "…",
  "details": { "limit": 10, "used": 10, "window": "month", "resetsAt": "2028-01-01T00:00:00.000Z" } } }
```

Aucune route ne donne le quota restant. La limitation de débit de l'envoi reste en place, à part.
`sender` vaut l'id de la personne, ou `AI` pour Akari.

```text
WorkflowState = {
  objectiveId,
  value,              // déprécié : la valeur de la machine XState (lire `activity`)
  status,             // ready | processing | awaiting-permission
  activity,           // ce que fait Akari, null au repos (voir plus bas)
  pendingToolCall,    // { id, name, arguments } quand status = awaiting-permission, sinon null
  lastRegisteredMessage, // { id, content, sender, createdAt } | null
  lastError           // { code, step, at } | null : la panne du dernier tour
}

activity = {
  step,               // ce qu'Akari fait maintenant
  elapsedMs,          // le temps déjà passé sur cette étape, mesuré par le serveur
  round,              // ses passages par l'IA depuis le début du tour (2 et plus : un tour de boucle)
  done                // ce qu'il a déjà fait pendant ce tour, du plus ancien au plus récent
}
```

`step` et `done` utilisent les codes ci-dessous. Ils sont le contrat : les clients choisissent leur
phrase d'après eux et ignorent un code qu'ils ne connaissent pas. Ils ne disent ni quel outil tourne,
ni quel fournisseur d'IA répond, ni dans quel état est la machine.

| Code | Akari… |
|---|---|
| `saving-message` | enregistre le message de la personne |
| `thinking` | réfléchit à la demande (premier passage par l'IA) |
| `checking-permission` | vérifie si ce qu'il veut faire demande l'accord de la personne |
| `awaiting-permission` | attend cet accord (`status: awaiting-permission`) |
| `reading` | lit les données de la personne |
| `writing` | écrit ce que la personne a accepté |
| `reviewing` | fait le point sur ce qu'il vient de faire (nouveau passage par l'IA) |
| `saving-reply` | enregistre sa réponse |

`done` garde les étapes trop brèves pour qu'une interrogation chaque seconde les voie passer : la
vérification d'un accord dure quelques millisecondes, un appel à l'IA plusieurs secondes. Une étape y
figure parce qu'elle a eu lieu, pas parce qu'elle a réussi : une écriture refusée par un outil reste
`writing`, et c'est Akari qui le dit dans sa réponse. Un tour commencé avant l'arrivée de `activity`
peut être `processing` avec `activity: null`.

Un tour se déroule ainsi :

1. `POST …/assistant/messages` → `202`, `status: processing`. Un message pendant un tour en cours
   répond `409 WORKFLOW_BUSY`.
2. Le client interroge `GET …/assistant` (Apex : chaque seconde) jusqu'à `ready` ou
   `awaiting-permission`. `activity` dit ce que fait Akari, `lastRegisteredMessage` donne le message
   enregistré à afficher. Le flux `GET …/assistant/events` annonce la réponse d'Akari sans attendre
   l'interrogation suivante ; il ne porte pas l'état.
3. Si Akari veut ajouter une étape (`createSubObjective`) ou un pas (`createTask`) :
   `status: awaiting-permission`, `pendingToolCall` décrit la proposition. Le client répond par
   `POST …/assistant/permission` avec `granted` et le `toolCallId` reçu, puis reprend
   l'interrogation. Après un ajout accepté, recharger `GET /v2/bff/objective-tree`.
4. Une panne (IA indisponible…) ramène à `ready` avec `lastError` : le message de la personne est
   enregistré, elle peut réessayer. `lastError` disparaît au message suivant.

### Les événements de l'assistant en direct (SSE)

`GET /v2/objectives/{objectiveId}/assistant/events` ouvre un flux `text/event-stream` pour la
propriétaire de l'objectif, authentifiée comme sur toute route (`Authorization: Bearer`)
([ADR 0010](./adr/0010-runtime-des-workflows-et-bus-d-evenements.md)) :

| `event` | Quand | `data` |
|---|---|---|
| `turn.succeeded` | Akari a répondu, sa réponse est écrite | `{ replyMessageId }` |

- Le flux ne porte ni l'état de l'assistant, ni les étapes d'un tour : ils se lisent par
  `GET …/assistant`, que le client continue d'interroger pendant un tour. Quand `turn.succeeded`
  arrive, l'état est déjà à jour : le client peut le relire aussitôt.
- Chaque événement a un `id`. À l'ouverture, le flux donne le délai de reconnexion (`retry`, 3 s)
  avec un commentaire `: open`, sans événement. Un commentaire `: ping` part toutes les 25 secondes.
- Le flux ne porte que ce que l'API choisit d'annoncer pour cet objectif, à sa propriétaire : jamais
  ce qui concerne une autre personne ou un autre objectif, ni une panne (elle se lit dans
  `lastError`, sans son détail technique).
- Refusé avant tout flux, en JSON : `401` sans jeton, `404 CONVERSATION_NOT_FOUND` pour l'objectif
  d'une autre personne, ou sans conversation.
- Le flux se ferme (durée maximale d'une fonction, proxy, réseau, arrêt ou redéploiement du
  serveur) : le client se reconnecte après `retry` et relit l'état, car un événement publié pendant
  la coupure n'est pas renvoyé.
- L'API tourne sur une seule instance : un flux n'annonce que les tours joués sur l'instance où il
  est ouvert ([ADR 0010](./adr/0010-runtime-des-workflows-et-bus-d-evenements.md)).
- L'`EventSource` des navigateurs n'envoie pas d'en-tête `Authorization`, et React Native n'en a pas :
  il faut un client SSE qui accepte des en-têtes (à base de `fetch` sur le web, une bibliothèque sur
  mobile).

## Passer le client web d'Apex à l'API

Les stores d'Apex appellent des ports (`CreateObjectiveUsecase`, `GetConversationsQuery`,
`SendMessageToAIWorkflow`…). Pour migrer sans toucher aux stores, on remplace dans
`apps/apex-client/src/chore/providers/*.ts` chaque implémentation par un adaptateur HTTP qui rend
la même chose : un `Result<T>` construit depuis la réponse (`{ success: true, data }`, ou
`{ success: false, error }` depuis le corps d'erreur), les dates ISO converties en `Date`.
L'`ownerId` que les stores passent encore n'est plus nécessaire : le serveur le tire du jeton.
