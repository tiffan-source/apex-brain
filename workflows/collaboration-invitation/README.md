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

Elle finit dans `Invited` ou `NotInvited`. Une erreur d'une étape arrête l'invitation, et laisse
dans le contexte ce qui l'a arrêtée (`failure` : un code, l'étape, un message). Un refus garde le
code du domaine qui le dit : `OBJECTIVE_NOT_FOUND` vient de l'objectif, `ALREADY_INVITED`,
`ALREADY_COLLABORATOR` et `CANNOT_INVITE_YOURSELF` de la collaboration. `NOT_A_MAIN_OBJECTIVE` et
`FAIL_TO_SEND_INVITATION` sont des erreurs du workflow : lui seul voit que ce qui se partage est un
objectif principal, et que l'e-mail n'est pas parti. Toute autre erreur est une panne
(`UNKNOWN_ERROR`), quel que soit le code qu'elle porte.

Le geste déclenche, la machine avance sans lui, et l'issue est un événement
([ADR 0010](../../docs/adr/0010-runtime-des-workflows-et-bus-d-evenements.md)) :

```text
invite(demande)
  ├─ une clé neuve : l'id de la demande
  ├─ l'instance de cette clé
  ├─ l'événement qui la lance
  └─ retour à l'appelant : { requestId }

          la machine, sans l'appelant
                    │
          ┌─────────┴─────────┐
      Invited             NotInvited
          │ emit              │ emit
          └─────────┬─────────┘
       InviteCollaboratorWorkflow
                    │ publish
                    ▼
             EventPublisher
```

- **Son geste** : `invite(input)` crée l'instance de la demande, lui remet la demande et rend
  `{ requestId }`. Il n'attend pas la fin de l'invitation, pas même sa première étape. Un échec
  rendu par le geste veut dire que la demande n'a pas été prise en compte (le stockage des états ne
  répond pas) : un refus ou une panne de l'invitation n'est jamais sa réponse.
- **Ses événements** (`events/invitation-events.ts`), publiés par `EventPublisher` comme ceux de
  l'assistant. En entrant dans son état final, la machine annonce son issue ; le workflow en fait :

  | Événement | Quand | Charge |
  |---|---|---|
  | `collaboration-invitation.invitation.succeeded` | l'invitation est enregistrée, son e-mail parti s'il en fallait un | `{ requestId, userId, objectiveId, invitationId }` |
  | `collaboration-invitation.invitation.failed` | un refus, ou une panne | `{ requestId, userId, objectiveId, code, step, message }` |

  `requestId` est la clé de l'instance, `userId` la personne qui a demandé, `objectiveId` l'objectif
  visé. Rien d'autre du contexte de la machine n'en sort : ni l'adresse invitée, ni l'e-mail rédigé.
  `message` est technique pour une panne : c'est à l'application qui consomme l'événement de
  choisir ce qu'elle en montre. Si l'e-mail ne part pas, l'invitation est défaite et l'issue est
  `FAIL_TO_SEND_INVITATION` ; si elle n'a pas pu être défaite, `UNKNOWN_ERROR` à l'étape
  `WithdrawingInvitation`, et l'invitation reste.
- **Une instance par demande**, sous une clé à elle : deux invitations ne partagent rien. Elle finit
  avec l'invitation et quitte la mémoire ; son état final reste dans le stockage. C'est la trace de
  la demande : la valeur (`Invited`, `NotInvited`), le contexte (l'invitation enregistrée, ou
  `failure`). Une clé terminée ne sert pas deux fois : le runtime refuse de la relancer.
- **Où vit cette trace** dépend du stockage qu'on lui donne (`workflowStates`). L'API lui donne une
  collection Firestore à lui (`FirebaseInvitationStateStore`), ou la mémoire quand
  `WORKFLOW_STATE_STORE=memory` : elle s'arrête alors au redémarrage. Rien ne purge ces états.
- **Une invitation interrompue par l'arrêt du serveur n'est pas reprise** : son état stocké dit où
  elle s'est arrêtée, aucun événement n'en dit l'issue. Enregistrée sans que son e-mail soit parti,
  elle reste en attente : le propriétaire peut l'annuler et réinviter.
- **Ses ports à lui** (`workflow/actors.protocols.ts`), implémentés par l'infrastructure :
  `AccountLookup` (Supabase), `InvitationEmailComposer` (le modèle dans Firestore) et `EmailSender`
  (Resend). L'objectif et la collaboration se lisent par les ports de leurs domaines.
- **En mémoire** : `InMemoryInvitationEmailComposer` (une rédaction fixe) et `InMemoryEmailSender`
  (une boîte d'envoi), pour le développement (`INVITATION_MAILER=memory`) et les tests ; la
  doublure du compte d'une adresse dans `@org/collaboration-invitation/testing`.

- Tests : `npx nx vite:test collaboration-invitation`
- Lint : `npx nx lint collaboration-invitation`
- Types : `npx nx typecheck collaboration-invitation`
