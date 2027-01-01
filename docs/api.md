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
  `403 FORBIDDEN` à une personne connectée dont aucun rôle ne l'ouvre ; l'envoi d'un message à
  Akari et l'invitation sur un objectif le sont ([ADR 0008](./adr/0008-roles.md)).
- **Corps** : JSON. Les dates en entrée acceptent `2027-04-01` ou un instant ISO 8601 ; en sortie,
  ce sont des instants ISO 8601 (`2027-04-01T00:00:00.000Z`).
- **Réponses** : le corps d'une réponse réussie est la sortie du cas d'usage, telle quelle (mêmes
  noms de champs que dans Apex). Les commandes rendent toujours l'entité entière (`null` ou `""`
  pour ce qui est vide).
- **Propriété** : on ne voit et ne modifie que ce qui nous appartient. Un élément d'une autre
  personne répond `404`, comme un élément qui n'existe pas.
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
| 403 | `EMAIL_NOT_CONFIRMED`, `FORBIDDEN` (aucun rôle de la personne n'ouvre la route), `WRITE_RIGHT_REQUIRED` (un collaborateur en lecture tente d'écrire), `AKARI_QUOTA_EXCEEDED` (quota d'Akari épuisé) |
| 404 | `OBJECTIVE_NOT_FOUND`, `TASK_NOT_FOUND`, `CONVERSATION_NOT_FOUND`, `NOT_FOUND` (route) |
| 409 | `USER_ALREADY_EXIST`, `WORKFLOW_BUSY`, `NO_PENDING_PERMISSION` |
| 429 | `TOO_MANY_REQUESTS` |
| 500 | `FAIL_TO_SAVE_OBJECTIVE`, `FAIL_TO_SAVE_TASK`, `UNKNOWN_ERROR` |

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

| Méthode et route | `operationId` (cas d'usage) | Corps | Réponse |
|---|---|---|---|
| `POST /v2/objectives` | `createObjective` | `{ title, description?, why?, dueDate? }` | `201 ObjectiveEntity` |
| `POST /v2/objectives/{objectiveId}/sub-objectives` | `addSubObjective` | `{ title }` | `201 ObjectiveEntity` |
| `POST /v2/objectives/{objectiveId}/tasks` | `addTaskToObjective` | `{ title, importance, urgency }` | `201 TaskEntity` |
| `PATCH /v2/objectives/{objectiveId}/rename` | `renameObjective` | `{ title }` | `200 ObjectiveEntity` |
| `PATCH /v2/objectives/{objectiveId}/clarify` | `clarifyObjective` | `{ description?, why? }` (au moins un) | `200 ObjectiveEntity` |
| `PATCH /v2/objectives/{objectiveId}/set-deadline` | `setObjectiveDeadline` | `{ dueDate }` | `200 ObjectiveEntity` |
| `PATCH /v2/objectives/{objectiveId}/remove-deadline` | `removeObjectiveDeadline` | — | `200 ObjectiveEntity` |
| `DELETE /v2/objectives/{objectiveId}` | `deleteObjective` | — | `204` |
| `PATCH /v2/tasks/{taskId}/rename` | `renameTask` | `{ title }` | `200 TaskEntity` |
| `PATCH /v2/tasks/{taskId}/reprioritize` | `reprioritizeTask` | `{ importance, urgency }` | `200 TaskEntity` |
| `PATCH /v2/tasks/{taskId}/move` | `moveTask` | `{ objectiveId }` | `200 TaskEntity` |
| `PATCH /v2/tasks/{taskId}/complete` | `completeTask` | — | `200 TaskEntity` |
| `PATCH /v2/tasks/{taskId}/reopen` | `reopenTask` | — | `200 TaskEntity` |
| `DELETE /v2/tasks/{taskId}` | `deleteTask` | — | `204` |
| `GET /v2/tasks/today-focus` | `whatIsTodayFocus` | — | `200 [{ id, title, objectiveId, important, urgent, dueDate?, done }]` |

- Les commandes sur un objectif valent aussi pour une étape.
- `completeTask` est ouverte au propriétaire de l'arbre et à ses collaborateurs en écriture, à n'importe quel niveau de
  l'arbre ; le pas reste au propriétaire. Un collaborateur en lecture reçoit `403 WRITE_RIGHT_REQUIRED`, une personne
  extérieure `404 TASK_NOT_FOUND`, comme pour un pas qui n'existe pas. C'est OpenFGA qui décide : `500` s'il ne répond pas,
  et `404` même pour la propriétaire d'un objectif dont il ne connaît pas la relation (créé avant qu'il soit configuré).
  Les autres commandes de ce tableau restent réservées au propriétaire.
- `clarifyObjective` : un champ absent reste inchangé, `""` le vide ; `{}` répond
  `400 VALIDATION_ERROR`.
- `createObjective` fait de la personne la propriétaire de l'objectif : sa relation est enregistrée dans
  OpenFGA avant l'objectif ([ADR 0015](./adr/0015-openfga-decide-de-l-acces.md)). Si OpenFGA ne répond pas,
  la commande répond `500` et l'objectif n'est pas créé.
- Une commande sans effet réussit (`200` avec l'entité) : `completeTask` sur un pas fait,
  `reopenTask` sur un pas à faire, `removeObjectiveDeadline` sans échéance, `moveTask` vers
  l'objectif qui porte déjà le pas. Un client peut la rejouer après une coupure.
- `moveTask` déplace un pas dans son arbre : vers l'objectif principal ou une de ses étapes, à
  n'importe quel niveau (ADR 0011). Une destination hors de l'arbre répond `404 OBJECTIVE_NOT_FOUND`,
  comme une destination inconnue ou appartenant à une autre personne.
- `deleteObjective` vaut pour un objectif comme pour une étape, et emporte tout ce qui en dépend :
  ses étapes, leurs pas et, pour un objectif principal, sa conversation, ses messages et son
  assistant (arrêté même en plein tour). Supprimer une étape ne touche ni à son objectif, ni à sa
  conversation. Les invitations en attente sur l'objectif disparaissent avec lui : y répondre échoue par
  `INVITATION_NOT_FOUND`. La suppression est définitive : il n'y a pas de corbeille.
- Supprimer un élément déjà supprimé (double appui, nouvel essai après une coupure) répond `404` :
  le client peut le traiter comme un succès.
- `importance` et `urgency` vont de 1 à 5 (à partir de 3 : important, urgent).
- `whatIsTodayFocus` reste un cas d'usage : il porte la règle de priorité du jour.
- `done` d'une `ObjectiveEntity` est celui de la base (voir plus bas).

### Inviter sur un objectif

| Méthode et route | `operationId` | Corps | Réponse |
|---|---|---|---|
| `POST /v2/objectives/{objectiveId}/invitations` | `inviteToObjective` | `{ email, right: "read" }` | `202 { requestId }` |

- **`202` dit que la demande est prise, pas que l'invitation est faite**
  ([ADR 0016](./adr/0016-invitation-generique-workflow-par-ressource.md)). La route ne refuse que : `400`
  (le corps), `403 FORBIDDEN` (ni `premium`, ni `admin`), `404 OBJECTIVE_NOT_FOUND` (une personne qui n'est
  pas propriétaire, une étape), et `500` si OpenFGA ou le stockage ne répond pas.
- L'issue est un événement **du serveur**, qu'aucun flux ne porte encore aux clients :

  | Événement | Charge |
  |---|---|
  | `objective-invitation.succeeded` | `{ requestId, userId, objectiveId, invitationId }` |
  | `objective-invitation.failed` | `{ requestId, userId, objectiveId, code, message }` |

  `code` : `CANNOT_INVITE_YOURSELF`, `ALREADY_INVITED` (cette adresse a une invitation en attente sur cet
  objectif), `ALREADY_COLLABORATOR` (son titulaire collabore déjà à cet objectif : son droit ne change pas),
  `OBJECTIVE_NOT_FOUND` (supprimé entre-temps) ou `UNKNOWN_ERROR` (une panne).
- L'adresse se compare sans les majuscules ni les espaces autour. L'invité n'a encore aucun accès.

### Annuler une invitation

| Méthode et route | `operationId` | Corps | Réponse |
|---|---|---|---|
| `DELETE /v2/objectives/{objectiveId}/invitations/{invitationId}` | `cancelInvitation` | — | `202 { requestId }` |

- L'invitation disparaît et son id ne sert plus à rien ; le propriétaire peut inviter de nouveau la même adresse, sous
  un nouvel id. Aucun rôle n'est exigé : qui n'est plus `premium` annule encore ce qu'il a proposé.
- **`202` dit que la demande est prise**, comme pour inviter. La route ne refuse que `400` (les ids), `401`,
  `404 OBJECTIVE_NOT_FOUND` (une personne qui n'est pas propriétaire de cet objectif), et `500` si OpenFGA ou le
  stockage ne répond pas.
- L'issue est un événement **du serveur**, qu'aucun flux ne porte encore aux clients :

  | Événement | Charge |
  |---|---|
  | `objective-invitation.cancel.succeeded` | `{ requestId, userId, invitationId, objectiveId }` |
  | `objective-invitation.cancel.failed` | `{ requestId, userId, invitationId, code, message }` |

  `code` : `INVITATION_NOT_FOUND` (elle n'existe pas ou plus, ou porte sur un autre objectif que celui de la route :
  elle reste alors intacte) ou `UNKNOWN_ERROR` (une panne : on peut annuler de nouveau).
- Si l'invité répond au même moment, une seule décision prend effet : la première prise, l'autre reçoit
  `INVITATION_NOT_FOUND`.

### Répondre à une invitation

| Méthode et route | `operationId` | Corps | Réponse |
|---|---|---|---|
| `POST /v2/invitations/{invitationId}/accept` | `acceptInvitation` | — | `202 { requestId }` |
| `POST /v2/invitations/{invitationId}/decline` | `declineInvitation` | — | `202 { requestId }` |

- **Accepter** : l'invité devient collaborateur de l'objectif avec le droit proposé, et l'invitation disparaît.
  **Refuser** : l'invitation disparaît, sans rien lui donner ; le propriétaire peut inviter de nouveau. Tout compte
  peut répondre, `standard` compris.
- **`202` dit que la demande est prise**, comme pour inviter. La route ne refuse que `400` (l'id) et `401`. Une
  invitation inconnue ou adressée à quelqu'un d'autre reçoit aussi `202`.
- L'issue est un événement **du serveur**, qu'aucun flux ne porte encore aux clients :

  | Événement | Charge |
  |---|---|
  | `objective-invitation.accept.succeeded`, `objective-invitation.decline.succeeded` | `{ requestId, userId, invitationId, objectiveId }` |
  | `objective-invitation.accept.failed`, `objective-invitation.decline.failed` | `{ requestId, userId, invitationId, code, message }` |

  `code` : `INVITATION_NOT_FOUND` (elle n'existe pas ou plus, est adressée à quelqu'un d'autre, ou son objectif
  a été supprimé) ou `UNKNOWN_ERROR` (une panne : on peut répondre de nouveau).
- Deux réponses à la fois, ou une réponse et une annulation, se traitent l'une après l'autre : la première l'emporte, l'autre reçoit
  `INVITATION_NOT_FOUND`.
- **Ce qu'un collaborateur peut faire pour l'instant** : consulter les participants de l'objectif, et le quitter. Les
  autres routes, dont la lecture de l'arbre, lui répondent encore comme à un étranger.

### Retirer un collaborateur

| Méthode et route | `operationId` | Corps | Réponse |
|---|---|---|---|
| `DELETE /v2/objectives/{objectiveId}/collaborators/{collaboratorId}` | `removeCollaborator` | — | `202 { requestId }` |

- `collaboratorId` est l'id de la personne, tel que les participants le donnent. Elle perd tout droit sur l'objectif :
  sa requête suivante y reçoit la réponse d'une personne étrangère. Les autres collaborateurs gardent leurs droits, et
  elle garde les siens sur les autres objectifs. Le propriétaire peut l'inviter de nouveau.
- Aucun rôle n'est exigé : qui n'est plus `premium` retire encore un collaborateur.
- **`202` dit que la demande est prise**, comme pour inviter. La route ne refuse que `400` (les ids), `401`,
  `404 OBJECTIVE_NOT_FOUND` (une personne qui n'est pas propriétaire de cet objectif), et `500` si OpenFGA ne répond pas.
- L'issue est un événement **du serveur**, qu'aucun flux ne porte encore aux clients :

  | Événement | Charge |
  |---|---|
  | `objective-collaboration.remove.succeeded` | `{ requestId, userId, objectiveId, collaboratorId }` |
  | `objective-collaboration.remove.failed` | `{ requestId, userId, objectiveId, collaboratorId, code, message }` |

  `code` : `COLLABORATOR_NOT_FOUND` (cette personne ne collabore pas, ou plus, à cet objectif ; le propriétaire non plus)
  ou `UNKNOWN_ERROR` (une panne : on peut retirer de nouveau).

### Quitter un objectif

| Méthode et route | `operationId` | Corps | Réponse |
|---|---|---|---|
| `POST /v2/objectives/{objectiveId}/leave` | `leaveObjective` | — | `202 { requestId }` |

- Le collaborateur met fin à sa propre collaboration, avec les mêmes effets que s'il était retiré : il devient un
  étranger sur cet objectif, et sur lui seul. Tout compte peut quitter, `standard` compris.
- **`202` dit que la demande est prise.** La route ne refuse que `400` (l'id), `401`, `404 OBJECTIVE_NOT_FOUND` (une
  personne étrangère à l'objectif, ou qui l'a déjà quitté : le client peut le traiter comme un succès), et `500` si
  OpenFGA ne répond pas. Le propriétaire reçoit donc `202` lui aussi.
- L'issue est un événement **du serveur**, qu'aucun flux ne porte encore aux clients :

  | Événement | Charge |
  |---|---|
  | `objective-collaboration.leave.succeeded` | `{ requestId, userId, objectiveId }` |
  | `objective-collaboration.leave.failed` | `{ requestId, userId, objectiveId, code, message }` |

  `code` : `OWNER_CANNOT_LEAVE` (l'objectif est à cette personne, où rien ne change), `COLLABORATOR_NOT_FOUND` (sa
  collaboration vient de finir par une autre demande) ou `UNKNOWN_ERROR` (une panne : on peut quitter de nouveau).

### Changer le droit d'un collaborateur

| Méthode et route | `operationId` | Corps | Réponse |
|---|---|---|---|
| `PATCH /v2/objectives/{objectiveId}/collaborators/{collaboratorId}/change-right` | `changeCollaboratorRight` | `{ right }` | `202 { requestId }` |

- `right` vaut `read` ou `write`, et remplace le droit de la personne sur tout l'arbre, sans nouvelle invitation. Le
  changement compte dès sa requête suivante. Redonner le droit qu'elle a déjà réussit sans rien changer.
- **Changer un droit ne crée jamais un collaborateur** : qui ne collabore pas, ou plus, n'obtient rien.
- Aucun rôle n'est exigé. Comme pour retirer, `202` dit que la demande est prise ; la route ne refuse que `400` (les
  ids, `right`), `401`, `404 OBJECTIVE_NOT_FOUND` (une personne qui n'est pas propriétaire de cet objectif), et `500` si
  OpenFGA ne répond pas.
- L'écriture n'ouvre pour l'instant que `completeTask` ; les autres commandes de l'arbre suivront une à une.
- L'issue est un événement **du serveur**, qu'aucun flux ne porte encore aux clients :

  | Événement | Charge |
  |---|---|
  | `objective-collaboration.change-right.succeeded` | `{ requestId, userId, objectiveId, collaboratorId, right }` |
  | `objective-collaboration.change-right.failed` | `{ requestId, userId, objectiveId, collaboratorId, right, code, message }` |

  `code` : `COLLABORATOR_NOT_FOUND` (cette personne ne collabore pas, ou plus, à cet objectif ; le propriétaire non plus)
  ou `UNKNOWN_ERROR` (une panne : on peut recommencer).

### Lectures BFF

Des lectures taillées pour les clients d'Apex (web et mobile), sans logique métier : un port que
l'infrastructure implémente directement.

| Méthode et route | `operationId` | Réponse |
|---|---|---|
| `GET /v2/bff/objective-tree` | `getObjectiveTree` | `200 { objectives: ObjectiveTreeNode[] }` |
| `GET /v2/bff/objectives/{objectiveId}/participants` | `getObjectiveParticipants` | `200 { participants: [{ id, isOwner }] }` |

- `ObjectiveTreeNode` : `{ id, title, description, why, dueDate | null, done, tasks: [{ id, title,
  importance, urgency, done }], subObjectives: ObjectiveTreeNode[] }`. Seuls les objectifs principaux
  sont à la racine ; les étapes sont emboîtées à toute profondeur.
- **`done` d'un objectif ou d'une étape est lu tel qu'il est en base, sans calcul.** Rien ne tient
  la colonne à jour pour l'instant : elle vaut `false` à la création et y reste, même quand tous les
  pas sont faits. C'est assumé ([ADR 0006](./adr/0006-commandes-et-bff.md)). Le `done` des pas est juste.
- Les étapes d'un objectif n'ont aucun ordre, les pas d'une étape non plus : ils sont indépendants,
  aucun n'en attend un autre. Les listes sont triées par création, puis par id, pour que l'affichage
  ne saute pas d'une lecture à l'autre : ce tri ne porte aucun sens.
- `getObjectiveParticipants` rend l'id de chaque personne qui participe à l'objectif (le même id que
  `GET /v2/auth/me`), et `isOwner` dit si elle en est propriétaire. Les
  autres sont ses collaborateurs. Tout participant peut la consulter. C'est OpenFGA qui décide de l'accès
  ([ADR 0015](./adr/0015-openfga-decide-de-l-acces.md)) ; une personne qu'il ne connaît pas comme
  participante reçoit `404 OBJECTIVE_NOT_FOUND`. C'est encore le cas pour les objectifs créés avant qu'il
  soit configuré, et pour une étape, qui n'a pas de participants à elle.

## Conversation et assistant

| Méthode et route | Capacité | Corps | Réponse |
|---|---|---|---|
| `GET /v2/objectives/{objectiveId}/conversation` | `GetConversationsQuery` | — | `200 { id, messages: [{ id, sender, content, createdAt }] }` |
| `GET /v2/objectives/{objectiveId}/assistant` | `startWorkFlow` + `getState` | — | `200 WorkflowState` |
| `GET /v2/objectives/{objectiveId}/assistant/events` | les événements de l'assistant en direct (SSE, voir plus bas) | — | `200 text/event-stream` |
| `POST /v2/objectives/{objectiveId}/assistant/messages` | `sendMessage` (rôles `standard`, `premium`, `admin`) | `{ message }` | `202 WorkflowState` |
| `POST /v2/objectives/{objectiveId}/assistant/permission` | `respondToPermission` | `{ granted, toolCallId? }` | `202 WorkflowState` |

Seul un objectif principal a une conversation (une étape, ou un objectif supprimé, répond
`404 CONVERSATION_NOT_FOUND`). L'envoi d'un message répond `403 FORBIDDEN` à un compte sans rôle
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
