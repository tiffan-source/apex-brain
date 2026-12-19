# collaboration-invitation

Le workflow « inviter un collaborateur »
([ADR 0012](../../docs/adr/0012-collaboration-sur-un-objectif.md)) : il compose `objective` et
`collaboration`, plus le compte d'une adresse et l'e-mail, sans connaître leur infrastructure.

Inviter n'est pas un cas d'usage de la collaboration. Le geste enchaîne ce que plusieurs domaines et
services savent faire, dans un ordre, avec quelque chose à défaire quand une étape échoue : c'est
un workflow. Les six autres gestes de la collaboration n'écrivent que dans son dépôt : ils restent
des cas d'usage (`libs/collaboration`).

Le workflow est une classe, `InviteCollaboratorWorkflow` (un `ApplicationWorkflow` de
`@org/workflow-runtime`), et tout ce qui le fait fonctionner s'y lit, avec sa machine
(`workflow/machine.ts`, qui ne sort pas de la lib) :

| Étape de la machine | Ce qu'elle fait | Par quel port |
|---|---|---|
| `FindingObjective` | l'objectif est-il à la personne, et principal ? Son titre | `ObjectiveRepository` (`@org/objective`) |
| `CheckingInvitee` | l'adresse n'est ni la sienne, ni déjà invitée, ni celle d'un collaborateur ; un compte la porte-t-il ? | `CollaborationRepository` (`@org/collaboration`), `AccountLookup` |
| `WritingEmail` | rédiger l'e-mail, pour l'adresse sans compte seulement | `InvitationEmailComposer` |
| `RecordingInvitation` | enregistrer l'invitation | `CollaborationRepository` |
| `SendingEmail` | envoyer l'e-mail rédigé | `EmailSender` |
| `WithdrawingInvitation` | l'e-mail n'est pas parti : défaire l'invitation | `CollaborationRepository` |

Elle finit dans `Invited` ou `NotInvited`. Une erreur d'une étape arrête l'invitation ; le workflow
en fait un `Result`. Un refus sort avec le code du domaine qui le dit : `OBJECTIVE_NOT_FOUND` vient
de l'objectif, `ALREADY_INVITED`, `ALREADY_COLLABORATOR` et `CANNOT_INVITE_YOURSELF` de la
collaboration. `NOT_A_MAIN_OBJECTIVE` est une erreur du workflow : lui seul voit que ce qui se
partage est un objectif, et qu'il doit être principal. Toute autre erreur est une panne
(`UNKNOWN_ERROR`).

- **Son geste** : `invite(input)` lance une instance, attend sa fin (`runtime.whenDone`) et rend
  l'invitation enregistrée. Le geste attend donc l'e-mail : s'il ne part pas, il échoue
  (`FAIL_TO_SEND_INVITATION`) et rien ne reste.
- **Une instance par invitation**, sous une clé à elle. Elle finit avec l'invitation, et le runtime
  efface alors son état : rien ne s'accumule, et deux invitations ne partagent rien.
- **Ses ports à lui** (`workflow/actors.protocols.ts`), implémentés par l'infrastructure :
  `AccountLookup` (Supabase), `InvitationEmailComposer` (le modèle dans Firestore) et `EmailSender`
  (Resend). L'objectif et la collaboration se lisent par les ports de leurs domaines.
- **En mémoire** : `InMemoryInvitationEmailComposer` (une rédaction fixe) et `InMemoryEmailSender`
  (une boîte d'envoi), pour le développement (`INVITATION_MAILER=memory`) et les tests ; la
  doublure du compte d'une adresse dans `@org/collaboration-invitation/testing`.
- **Aucun événement** pour l'instant : rien ne réagit encore à une invitation. Le jour où il le
  faudra, la machine annoncera ses faits (`emit`) et le workflow les publiera, comme l'assistant.

- Tests : `npx nx vite:test collaboration-invitation`
- Lint : `npx nx lint collaboration-invitation`
- Types : `npx nx typecheck collaboration-invitation`
