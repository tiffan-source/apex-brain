# collaboration

Domaine collaboration sur un objectif ([ADR 0012](../../docs/adr/0012-collaboration-sur-un-objectif.md)) :
un propriétaire ouvre un objectif principal, avec tout son arbre, à des collaborateurs qui ont chacun
un droit, lecture (`read`) ou écriture (`write`). Les mots sont ceux du
[glossaire](../../GLOSSARY.md).

Un domaine (tag `type:domain`) qui ne connaît que le noyau : il désigne son objectif et ses
personnes par leur id, n'importe ni `objective` ni `user`, et ne voit jamais les rôles.

- **Sept gestes**, des cas d'usage (`usecases/`) : `InviteCollaborator`, `CancelInvitation`,
  `ChangeCollaboratorRight`, `RemoveCollaborator` (le propriétaire), `AcceptInvitation`,
  `DeclineInvitation` (l'invité), `LeaveObjective` (le collaborateur).
- **Modèles** (`models/`) : `Invitation` et `Collaboration`, des classes comme celles du domaine
  objectif. Une invitation tient son adresse sous sa forme normale (`normalizeEmail`), dit si elle
  vise une adresse (`isSentTo`) et, acceptée, devient la collaboration de la personne avec le droit
  proposé (`accept`) ; une collaboration change de droit (`changeRight`). `InviteCollaborator`
  rend l'invitation en `InvitationOutput` (`mappers/`), jamais la classe.
- **`TreePlaces`** : la place d'une personne sur l'arbre d'un objectif, d'une étape ou d'un pas
  (`owner`, `write`, `read` ou `none`), rendue comme une valeur. Un service, sans `Result` : l'API
  s'en sert à son entrée pour vérifier le droit d'un collaborateur (`TreeAccessGuard`).
- **Ports** (`protocols/`) : `CollaborationRepository` (les invitations et les collaborations ;
  chaque chemin filtre sur le propriétaire, le collaborateur ou l'adresse du compte de l'invité),
  `TreeLocator` (ce qu'il faut savoir d'un objectif : l'objectif principal de l'arbre d'un élément,
  son titre, son propriétaire), `AccountLookup` (l'id du compte d'une adresse, s'il y en a
  un), `InvitationEmailComposer` (l'e-mail d'invitation, rédigé d'après un modèle réglé hors du
  code) et `EmailSender` (l'envoi d'un e-mail déjà rédigé). L'adresse et le nom de la personne connectée
  arrivent dans l'entrée des cas d'usage.
- **Lectures BFF** (`@org/collaboration/bff`) : les objectifs partagés avec une personne, les
  participants d'un objectif, les invitations faites à son adresse.
- **En mémoire** : `InMemoryInvitationEmailComposer` (une rédaction fixe) et `InMemoryEmailSender`
  (une boîte d'envoi), pour le développement
  (`INVITATION_MAILER=memory`) et les tests ; les doublures des ports dans
  `@org/collaboration/testing`. Elles lisent les tables des objectifs et les comptes qu'on leur
  donne : dans l'application de test, ceux des doublures d'`objective` et d'`auth`.

- Tests : `npx nx vite:test collaboration`
- Lint : `npx nx lint collaboration`
- Types : `npx nx typecheck collaboration`
