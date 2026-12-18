# collaboration

Domaine collaboration sur un objectif ([ADR 0012](../../docs/adr/0012-collaboration-sur-un-objectif.md)) :
un propriétaire ouvre un objectif principal, avec tout son arbre, à des collaborateurs qui ont chacun
un droit, lecture (`read`) ou écriture (`write`). Les mots sont ceux du
[glossaire](../../GLOSSARY.md).

Un domaine (tag `type:domain`) qui ne connaît que le noyau : il désigne son objectif et ses
personnes par leur id, n'importe ni `objective` ni `user`, et ne voit jamais les rôles. Il ne tient
que ce qui est à lui : ses invitations, ses collaborations, et la place d'une personne sur un arbre.

- **Six gestes**, des cas d'usage (`usecases/`) : `CancelInvitation`, `ChangeCollaboratorRight`,
  `RemoveCollaborator` (le propriétaire), `AcceptInvitation`, `DeclineInvitation` (l'invité),
  `LeaveObjective` (le collaborateur). Chacun n'écrit que dans le dépôt de la collaboration.
- **Inviter n'est pas ici** : le septième geste enchaîne l'objectif, le compte de l'adresse et
  l'e-mail, avec une invitation à défaire quand l'e-mail ne part pas. C'est un workflow,
  `InviteCollaboratorWorkflow` (`workflows/collaboration-invitation`), qui se sert de ce domaine :
  son dépôt, ses modèles et ses erreurs (`CANNOT_INVITE_YOURSELF`, `ALREADY_INVITED`,
  `ALREADY_COLLABORATOR`, `NOT_A_MAIN_OBJECTIVE`).
- **Modèles** (`models/`) : `Invitation` et `Collaboration`, des classes comme celles du domaine
  objectif. Une invitation tient son adresse sous sa forme normale (`normalizeEmail`), dit si elle
  vise une adresse (`isSentTo`) et, acceptée, devient la collaboration de la personne avec le droit
  proposé (`accept`) ; une collaboration change de droit (`changeRight`).
- **`TreePlaces`** : la place d'une personne sur l'arbre d'un objectif, d'une étape ou d'un pas
  (`owner`, `write`, `read` ou `none`), rendue comme une valeur. Un service, sans `Result` : l'API
  s'en sert à son entrée pour vérifier le droit d'un collaborateur (`TreeAccessGuard`).
- **Ports** (`protocols/`) : `CollaborationRepository` (les invitations et les collaborations ;
  chaque chemin filtre sur le propriétaire, le collaborateur ou l'adresse du compte de l'invité) et
  `TreeLocator` (ce qu'il faut savoir d'un objectif pour dire la place d'une personne : l'objectif
  principal de l'arbre d'un élément, son titre, son propriétaire). L'adresse de la personne
  connectée arrive dans l'entrée des cas d'usage. Le compte d'une adresse et l'e-mail ne sont pas
  des ports de ce domaine : ils appartiennent au workflow d'invitation.
- **Lectures BFF** (`@org/collaboration/bff`) : les objectifs partagés avec une personne, les
  participants d'un objectif, les invitations faites à son adresse.
- **En mémoire** : les doublures des ports dans `@org/collaboration/testing`. Elles lisent les
  tables des objectifs et les comptes qu'on leur donne : dans l'application de test, ceux des
  doublures d'`objective` et d'`auth`.

- Tests : `npx nx vite:test collaboration`
- Lint : `npx nx lint collaboration`
- Types : `npx nx typecheck collaboration`
