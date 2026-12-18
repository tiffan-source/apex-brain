# ADR 0012 — Collaboration sur un objectif : le droit à l'entrée de l'API, le métier intact

- Statut : accepté
- Date : 2026-12-16 (révisée le 2026-12-19 : inviter est un workflow, les six autres gestes restent
  des cas d'usage)

## Contexte

Un objectif n'a aujourd'hui qu'une personne : son propriétaire. Tout le serveur repose là-dessus :
chaque port reçoit `ownerId` et chaque adaptateur filtre sur `user_id`
([ADR 0002](./0002-acces-aux-donnees.md)).

On veut qu'un propriétaire ouvre un objectif à d'autres personnes, qui le lisent ou y travaillent
selon un droit. La première version distingue la lecture de l'écriture ; l'effacement, ou la
modification de certains aspects seulement, pourront venir ensuite. Les mots sont ceux du
[glossaire](../../GLOSSARY.md).

Deux faits pèsent sur la décision :

- Akari écrit après la fin de la requête, sans jeton : un droit ne peut se vérifier qu'à l'entrée,
  quand la personne lance ou approuve un tour ([ADR 0008](./0008-roles.md)).
- Le serveur n'a aucun moyen d'envoyer un e-mail, ni de retrouver un compte par son adresse.

Cet ADR suppose les écritures ciblées et le pas confiné à son arbre
([ADR 0011](./0011-ecritures-ciblees-et-pas-dans-son-arbre.md)). Akari et le temps réel ont les
leurs ([ADR 0013](./0013-akari-par-participant.md),
[ADR 0014](./0014-temps-reel-un-flux-par-personne.md)).

## Options

Où vérifier le droit d'un collaborateur :

- **Dans le domaine objectif** : chaque commande reçoit la personne qui fait le geste, demande sa
  place sur l'arbre et refuse si elle ne suffit pas. Un seul endroit vaut pour les gestes d'une
  personne et pour ceux d'Akari. Mais la gestion des objectifs dépend alors de la politique des
  personnes, et chaque cas d'usage change pour une raison qui n'est pas la sienne : c'est ce que
  l'[ADR 0008](./0008-roles.md) a écarté pour les rôles.
- **Dans les adaptateurs SQL** : le filtre devient « propriétaire ou collaborateur ». La règle est
  cachée dans l'infrastructure, et l'[ADR 0002](./0002-acces-aux-donnees.md) est à réécrire.
- **À l'entrée de l'API** : l'application traduit la personne en propriétaire de l'arbre quand son
  droit le permet. Le domaine ne change pas.

## Décision

La collaboration est un domaine à part, le droit se vérifie à l'entrée de l'API, et le domaine
objectif reste intact : il ne sait pas qu'un objectif se partage.

### Le modèle

- **Ce qui se partage** : un objectif principal, avec tout son arbre. Jamais une étape ni un pas
  seuls.
- **Le propriétaire** est la personne qui a créé l'objectif. Il n'y en a qu'un et il ne change pas
  (pas de transfert). Tout ce que l'arbre contient lui appartient, quel que soit le participant qui
  l'a ajouté : ni auteur, ni attribution d'un pas à quelqu'un.
- **Un collaborateur** a un seul droit, valable sur tout l'arbre : `read` ou `write`. Deux
  collaborateurs peuvent en avoir un différent.
  - **Lecture** : voir tout l'arbre (titres, descriptions, « pourquoi », échéances, importance,
    urgence, fait).
  - **Écriture** : en plus, créer et changer (ajouter une étape ou un pas, renommer, préciser,
    dater, reprioriser, cocher, décocher, déplacer un pas dans l'arbre). Jamais effacer.
- **Au propriétaire seul** : effacer (un pas, une étape, l'objectif), inviter, annuler une
  invitation, changer un droit, retirer un collaborateur.
- **Aucun plafond** au nombre de collaborateurs ou d'invitations.

### L'invitation

- **Sept gestes**, donc sept commandes ([ADR 0006](./0006-commandes-et-bff.md)). Le propriétaire
  invite, annule, change le droit, retire ; l'invité accepte ou refuse ; le collaborateur quitte.
  Six sont des cas d'usage de la collaboration ; inviter est un workflow
  ([plus bas](#inviter-est-un-workflow)).
- **Elle vise une adresse e-mail, pas un compte.** Le compte dont l'adresse est
  celle-là, aujourd'hui ou après son inscription, la voit dans l'application et peut l'accepter :
  la collaboration est alors liée à ce compte. Le propriétaire reçoit la même réponse que
  l'adresse ait un compte ou non : rien ne révèle qui a un compte.
- **Le consentement** : personne ne devient collaborateur sans avoir accepté. Avant de répondre,
  l'invité voit qui l'invite (nom, adresse), le titre de l'objectif et le droit proposé. Rien de
  l'arbre.
- **Sa vie** : elle attend sans expirer. Acceptée, elle devient une collaboration ; refusée ou
  annulée, elle disparaît, et le propriétaire peut inviter de nouveau. Le droit d'une invitation
  en attente ne se change pas : on l'annule et on réinvite.
- **L'e-mail** part seulement quand aucun compte n'a l'adresse : il invite à rejoindre
  Apex. Un compte existant n'est prévenu que dans l'application. Deux ports, ceux du workflow
  d'invitation : la rédaction et l'envoi. Le texte de l'e-mail change souvent : il vit hors du code, dans un modèle Firestore
  (`email-templates/collaboration-invitation`, sujet, texte et HTML, lien vers le client web
  compris), réglé à la main dans la console et relu à chaque invitation, comme les règles d'Akari
  ([ADR 0009](./0009-droits-akari.md)). L'adaptateur de la rédaction remplit ses variables en une
  passe et neutralise ce que les personnes ont écrit (une ligne, HTML échappé) ; un modèle absent ou
  mal saisi est une erreur, jamais un e-mail deviné. L'envoi passe par un service d'e-mail
  transactionnel (Resend), qui n'envoie que ce qu'on lui donne, avec l'expéditeur de la
  configuration. L'e-mail est rédigé avant d'enregistrer l'invitation et envoyé dans le geste : s'il
  ne part pas, le geste échoue et l'invitation est défaite. Écarté : l'invitation de
  Supabase Auth (`inviteUserByEmail`), qui crée le compte avant tout consentement.
- **Les rôles** : seul le geste d'inviter est réservé à `premium` et `admin` (`@Roles`,
  [ADR 0008](./0008-roles.md)). Tout compte peut être invité, accepter et collaborer. Un
  propriétaire qui perd son rôle garde ses collaborateurs et ses invitations, et peut toujours
  changer un droit, retirer ou annuler : réduire un accès reste possible.
- **Ce que le serveur refuse** : sa propre adresse (`409 CANNOT_INVITE_YOURSELF`), une adresse
  déjà invitée sur cet objectif (`409 ALREADY_INVITED`), l'adresse d'un collaborateur
  (`409 ALREADY_COLLABORATOR`), une étape au lieu d'un objectif principal
  (`409 NOT_A_MAIN_OBJECTIVE`). Une invitation annulée, ou dont l'objectif a été effacé, répond
  `404 INVITATION_NOT_FOUND`.

### Inviter est un workflow

Écrit comme un cas d'usage, inviter était devenu un orchestrateur. Il lisait l'objectif, cherchait
le compte de l'adresse, rédigeait l'e-mail, enregistrait l'invitation, envoyait l'e-mail, et
défaisait l'invitation quand il ne partait pas. Trois de ses ports (le compte d'une adresse, la
rédaction, l'envoi) n'avaient rien de la collaboration : le domaine ne restait « pur » qu'en
déclarant chez lui ce qui appartient à d'autres.

La règle retenue : **un geste est un cas d'usage tant qu'il n'écrit que dans le dépôt de son
domaine. Il devient un workflow quand il enchaîne plusieurs domaines ou services dans un ordre, avec
quelque chose à défaire si une étape échoue.**

- **Inviter** est donc un workflow, écrit comme celui de l'assistant
  ([ADR 0010](./0010-runtime-des-workflows-et-bus-d-evenements.md)) : `InviteCollaboratorWorkflow`
  (`workflows/collaboration-invitation`), un `ApplicationWorkflow` et sa machine XState. Une étape
  par appel, dans l'ordre : l'objectif, l'adresse, la rédaction, l'enregistrement, l'envoi ; et une
  étape qui défait l'invitation quand l'e-mail ne part pas.
- **Il compose deux domaines** par leurs ports, `ObjectiveRepository` (l'objectif à partager : à
  qui il est, s'il est principal, son titre) et `CollaborationRepository` (qui est déjà invité,
  qui collabore déjà ; enregistrer, défaire). Il déclare lui-même les trois ports qui ne sont à
  aucun domaine : le compte d'une adresse, la rédaction de l'e-mail, son envoi. Les refus gardent
  les erreurs de la collaboration, avec leurs codes.
- **Le geste attend la fin de l'invitation**, e-mail compris, et rend le même résultat qu'avant :
  le contrat ne change pas. Une instance par invitation, qui finit avec elle ; son état reste en
  mémoire, puisqu'elle ne vit que le temps de la requête qui l'attend.
- **Les six autres gestes restent des cas d'usage.** Accepter et refuser ne dépendent que du dépôt.
  Annuler, changer le droit, retirer et quitter lisent d'abord à qui est l'arbre (`TreeLocator`,
  le port qui sert aussi à dire la place d'une personne), puis font une seule écriture : il n'y a
  rien à enchaîner ni à défaire.

Écarté :

- **garder le cas d'usage et ses ports** : la bibliothèque du domaine continuait de porter des
  dépendances qui ne sont pas les siennes, et chaque nouveau besoin de l'invitation (une variable
  de l'e-mail, un autre canal) en ajoutait une ;
- **un service d'application sans machine**, qui appellerait les mêmes ports l'un après l'autre :
  une seconde façon d'orchestrer à côté des workflows, sans leurs étapes nommées ;
- **envoyer l'e-mail après avoir répondu** : le propriétaire n'apprendrait plus que l'e-mail n'est
  pas parti, et il faudrait garder l'état d'une invitation pour la reprendre après un redémarrage.
  Le workflow rend ce choix possible plus tard, sans toucher au domaine.

### Le droit, à l'entrée de l'API

Chaque route qui vise un arbre, par un objectif ou par un pas, dit ce qu'elle exige : lecture,
écriture ou propriétaire. Avant la commande, l'application cherche la place de la personne sur cet
arbre :

- **collaborateur dont le droit suffit** : la commande est appelée avec l'id du propriétaire de
  l'arbre, le `ownerId` que le domaine attend déjà ;
- **collaborateur dont le droit ne suffit pas** : `403 WRITE_RIGHT_REQUIRED` (un lecteur tente de
  changer) ou `403 OWNER_ONLY` (un geste du propriétaire) ;
- **propriétaire, ou personne étrangère à l'arbre** : rien ne change. La commande reçoit son id,
  et le domaine répond `404` à l'étranger, comme aujourd'hui.

Le domaine objectif garde `ownerId` et ses filtres ([ADR 0002](./0002-acces-aux-donnees.md)). Une
route sans cette déclaration reste fermée aux collaborateurs : un oubli ne peut pas ouvrir un
accès. Une garde et un décorateur, à la manière de `@Roles`, sont l'idée de départ ; tout
mécanisme qui laisse le domaine intact convient.

### `libs/collaboration`

- **Un domaine** : la collaboration fait partie du modèle métier, comme l'objectif. La
  bibliothèque est `type:domain`. Elle dépend de l'objectif et de la personne ; l'inverse est
  interdit : `objective`, `chat` et `user` ne savent rien d'elle.
- **Elle en dépend par les ids**, comme `chat` désigne aujourd'hui son objectif : une
  collaboration désigne son objectif et sa personne par leur id, et la base porte les clés
  étrangères. Elle n'importe ni `objective` ni `user` : la règle de lint « un domaine ne connaît
  que le noyau » tient sans exception, et elle ne voit jamais les rôles
  ([ADR 0008](./0008-roles.md)). Elle déclare son propre port pour ce qu'elle doit savoir d'un
  objectif afin de dire la place d'une personne (son propriétaire, son titre, son objectif
  principal). Écarté : de vrais imports, qui demandaient d'ouvrir la règle pour elle seule, pour
  ne réutiliser que deux types. Ce qu'il faut savoir d'une personne (la retrouver par son adresse)
  ne sert qu'à inviter : ce port-là est au workflow.
- **Ce qu'elle porte** : six gestes, comme cas d'usage ; la place d'une personne sur un arbre
  (propriétaire, écriture, lecture, ou aucune), rendue comme une valeur par un service, à la
  manière d'`AkariAccess.check` ; ses ports (invitations et collaborations, l'arbre d'un
  élément) ; ses lectures. Du septième geste, elle porte les modèles, le dépôt et les erreurs.
- **Accès aux données** : chaque chemin filtre sur une personne (le propriétaire, le
  collaborateur, ou l'adresse du compte de l'invité) et a son test d'isolation
  ([ADR 0002](./0002-acces-aux-donnees.md)).

### Le contrat

| Geste | `operationId` | Route |
|---|---|---|
| inviter | `inviteCollaborator` | `POST /v2/objectives/{objectiveId}/invitations` avec `{ email, right }` |
| annuler | `cancelInvitation` | `DELETE /v2/objectives/{objectiveId}/invitations/{invitationId}` |
| changer le droit | `changeCollaboratorRight` | `PATCH /v2/objectives/{objectiveId}/collaborators/{collaboratorId}/change-right` avec `{ right }` |
| retirer | `removeCollaborator` | `DELETE /v2/objectives/{objectiveId}/collaborators/{collaboratorId}` |
| quitter | `leaveObjective` | `POST /v2/objectives/{objectiveId}/leave` |
| accepter | `acceptInvitation` | `POST /v2/invitations/{invitationId}/accept` |
| refuser | `declineInvitation` | `POST /v2/invitations/{invitationId}/decline` |

Trois lectures nouvelles ; `GET /v2/bff/objective-tree` ne change pas :

- `GET /v2/bff/shared-objective-tree` : les objectifs où la personne est collaboratrice, avec les
  mêmes nœuds que les siens, plus pour chaque objectif principal son droit et le propriétaire
  (nom, adresse) ;
- `GET /v2/bff/objectives/{objectiveId}/participants` : le propriétaire et les collaborateurs
  (nom, adresse, droit), visibles de tous les participants ; les invitations en attente, pour le
  propriétaire seul ;
- `GET /v2/bff/invitations` : les invitations faites à l'adresse de la personne (qui invite, titre
  de l'objectif, droit).

## Conséquences

- **Deux prérequis hors du code** : la confirmation d'e-mail activée sur le projet hébergé (elle
  est désactivée dans la configuration locale), sans quoi n'importe qui accepterait l'invitation
  d'une adresse qu'il ne possède pas : la collaboration ne vérifie pas elle-même qu'une adresse est
  confirmée, elle s'en remet à Supabase Auth, qui refuse la connexion d'un compte non confirmé ;
  un domaine d'envoi vérifié chez le service d'e-mail.
- **Une faute de frappe dans l'adresse** montre le titre de l'objectif à un inconnu, qui peut
  créer un compte et accepter. Le propriétaire le voit parmi les participants et peut le retirer.
- **Un échec d'envoi** révèle au propriétaire que l'adresse n'a pas de compte, seulement quand le
  service d'e-mail est en panne. Sans plafond, annuler puis réinviter renvoie un e-mail à chaque
  fois, freiné par la seule limite de débit de l'API.
- **Un invité qui a déjà un compte** n'apprend l'invitation qu'en ouvrant l'application : aucun
  client n'a de notification push.
- **Les participants voient les adresses les uns des autres** : le nom affiché vaut l'adresse
  quand la personne n'en a pas donné.
- **La RLS** reste celle du propriétaire sur les objectifs et les pas : la collaboration n'existe
  qu'à travers l'API. Les nouvelles tables ont la RLS activée, sans politique pour
  `authenticated`.
- **Retrouver un compte par son adresse** n'existe pas dans l'API d'administration de Supabase :
  une fonction SQL réservée à `service_role`. Les adresses se comparent sans tenir compte de la
  casse.
- **Deux bibliothèques lisent les tables des objectifs**, chacune par son adaptateur : `objective`
  pour l'arbre de son propriétaire, `collaboration` pour la place d'une personne et pour les
  objectifs partagés avec elle. Cette dernière lecture déclare son propre type de nœud, de même
  forme que celui d'`objective-tree`.
- **Inviter lit l'objectif par le domaine objectif**, dont le port charge tout l'arbre (deux
  requêtes) alors que le geste n'en lit que le titre et s'il est principal. C'est accepté sur un
  geste rare ; une lecture plus légère du domaine objectif l'éviterait.
- **Une invitation interrompue par un arrêt du serveur n'est pas reprise** : son état ne vit qu'en
  mémoire. Enregistrée sans que son e-mail soit parti, elle reste en attente, et le propriétaire
  peut l'annuler et réinviter. C'était déjà le cas avec le cas d'usage.
- **Rien ne dit au propriétaire**, dans sa liste, lesquels de ses objectifs sont partagés : il le
  voit en ouvrant l'objectif. Une lecture légère pourra s'ajouter sans toucher à `objective-tree`.
- **Tant qu'Akari n'est pas livré par participant** ([ADR 0013](./0013-akari-par-participant.md)),
  un collaborateur n'a pas Akari sur un objectif partagé : `404 CONVERSATION_NOT_FOUND`.
- **Les écrans** se font dans les dépôts des clients web et mobile, à partir de `docs/api.md`.
- **Laissé pour plus tard** : le focus du jour, qui reste calculé sur les objectifs dont on est
  propriétaire et sera repensé ; le transfert de propriété ; des droits plus fins ; un plafond.
