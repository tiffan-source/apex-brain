# collaboration

Domaine collaboration sur un objectif ([ADR 0012](../../docs/adr/0012-collaboration-sur-un-objectif.md)) :
un propriétaire ouvre un objectif principal, avec tout son arbre, à des collaborateurs qui ont chacun
un droit, lecture (`read`) ou écriture (`write`). Les mots sont ceux du
[glossaire](../../GLOSSARY.md).

Un domaine (tag `type:domain`) indépendant
([ADR 0015](../../docs/adr/0015-librairies-metier-independantes.md)) : il n'importe ni `objective`
ni `user`, ne voit jamais les rôles, et ne déclare rien qui décrive un autre domaine. De l'objectif
et des personnes, il ne tient que l'id, comme `chat` sa référence externe. Il ne porte que ce qui
est à lui : ses invitations et ses collaborations.

- **Six gestes**, des cas d'usage (`usecases/`) : `CancelInvitation`, `ChangeCollaboratorRight`,
  `RemoveCollaborator` (le propriétaire), `AcceptInvitation`, `DeclineInvitation` (l'invité),
  `LeaveObjective` (le collaborateur). Chacun ne dépend que du dépôt de la collaboration, et répond
  avec ses erreurs à elle (`INVITATION_NOT_FOUND`, `COLLABORATOR_NOT_FOUND`).
- **Inviter n'est pas ici** : le septième geste enchaîne l'objectif, le compte de l'adresse et
  l'e-mail, avec une invitation à défaire quand l'e-mail ne part pas. C'est un workflow,
  `InviteCollaboratorWorkflow` (`workflows/collaboration-invitation`), qui se sert de ce domaine :
  son dépôt, ses modèles et ses erreurs (`CANNOT_INVITE_YOURSELF`, `ALREADY_INVITED`,
  `ALREADY_COLLABORATOR`).
- **La place d'une personne sur un arbre n'est pas ici non plus** : elle demande de savoir à qui
  est un arbre, ce que la collaboration ignore. C'est un mécanisme d'accès, `libs/tree-access`.
- **Modèles** (`models/`) : `Invitation` et `Collaboration`, des classes comme celles du domaine
  objectif. Une invitation tient son adresse sous sa forme normale (`normalizeEmail`), dit si elle
  vise une adresse (`isSentTo`) et, acceptée, devient la collaboration de la personne avec le droit
  proposé (`accept`) ; une collaboration change de droit (`changeRight`).
- **Un seul port** (`protocols/`) : `CollaborationRepository`, les invitations et les
  collaborations. Chaque chemin filtre sur une personne : le propriétaire, le collaborateur, ou
  l'adresse du compte de l'invité. Il ne rend rien de l'objectif. L'adresse de la personne connectée
  arrive dans l'entrée des cas d'usage. Le compte d'une adresse et l'e-mail ne sont pas des ports de
  ce domaine : ils appartiennent au workflow d'invitation.
- **Lectures BFF** (`@org/collaboration/bff`) : les objectifs partagés avec une personne, les
  participants d'un objectif, les invitations faites à son adresse. Des ports pour les clients, sans
  règle métier. Ce sont elles qui croisent encore la collaboration avec les objectifs et les
  comptes : leur place reste à trancher (ADR 0015).
- **En mémoire** : les doublures des ports dans `@org/collaboration/testing`. Comme l'adaptateur
  Supabase, celle du dépôt retrouve le propriétaire par l'objectif, pour filtrer ; celles des
  lectures BFF lisent les tables des objectifs et les comptes qu'on leur donne (dans l'application
  de test, ceux des doublures d'`objective` et d'`auth`).

- Tests : `npx nx vite:test collaboration`
- Lint : `npx nx lint collaboration`
- Types : `npx nx typecheck collaboration`
