# Architecture d'Apex Brain

Apex Brain garde l'architecture hexagonale d'Apex : le métier ne dépend que d'abstractions
(des classes abstraites qui servent de ports), l'infrastructure les implémente, et un seul endroit
assemble le tout. La différence : cet endroit n'est plus l'application Angular, c'est
l'application NestJS `apps/api`.

## Les couches

```text
                    Clients (web Angular, mobile React Native)
                                   │  HTTP + JSON, Bearer
                                   ▼
┌──────────────────────────────────────────────────────────────────────┐
│ apps/api  (type:app)                                                 │
│   contrôleurs ── schémas zod (contrat HTTP) ── gardes ── filtre      │
│   gardes : AuthGuard (qui est-ce ?), puis RolesGuard (@Roles),       │
│   puis TreeAccessGuard (@TreeAccess : le droit d'un collaborateur)   │
│   modules métier : assemblent cas d'usage et workflow sur les ports  │
│   handlers d'événements (@OnEvent) : ce qu'un workflow publie        │
│   ProductionAdaptersModule : branche chaque port sur son adaptateur  │
└──────────────────────────────────────────────────────────────────────┘
     │ connexion, accès    │ cas d'usage, queries   │ workflows
     ▼                     ▼                        ▼
┌──────────────────┐  ┌──────────────────┐  ┌──────────────────────────┐
│ libs/user  auth  │  │ libs/objective   │◄─│ workflows/ai-assistant   │
│ akari-access     │  │ chat  ai         │  │ collaboration-invitation │
│ tree-access      │  │ collaboration    │  │ (type:workflow)          │
│ (type:identity)  │  │ (type:domain)    │  │ une machine XState et    │
│ la personne, ses │  │ ne voient que    │  │ ses ports ; hébergés par │
│ rôles, ses accès │  │ des ids          │  │ workflows/runtime        │
└──────────────────┘  └──────────────────┘  └──────────────────────────┘
     ▲                     ▲                        ▲ WorkflowStateStore,
     │ AuthProvider        │ ports du domaine       │ ports des workflows
┌──────────────────────────────────────────────────────────────────────┐
│ libs/supabase   libs/gemini   libs/firebase   libs/resend            │
│ (type:infra)                                                         │
└──────────────────────────────────────────────────────────────────────┘
          tout dépend de libs/chore (type:kernel) : Result, CoreError, IdGenerator
```

## La règle de dépendance, vérifiée par le lint

`eslint.config.mjs` configure `@nx/enforce-module-boundaries` d'après les tags des projets :

| Tag | Projets | Peut dépendre de | Ne peut pas importer |
|---|---|---|---|
| `type:kernel` | `chore` | rien | SDK d'infrastructure, NestJS |
| `type:domain` | `objective`, `chat`, `ai`, `collaboration` | `type:kernel` | un autre domaine, l'identité, l'infrastructure, NestJS |
| `type:identity` | `user`, `auth`, `akari-access`, `tree-access` | `type:identity`, `type:kernel` | le métier, l'infrastructure, NestJS |
| `type:runtime` | `workflow-runtime`, `event-bus` | `type:runtime`, `type:kernel` | le métier, l'identité, l'infrastructure, NestJS |
| `type:workflow` | `ai-assistant`, `collaboration-invitation` | `type:domain`, `type:runtime`, `type:kernel` | l'identité, l'infrastructure, NestJS |
| `type:infra` | `supabase`, `gemini`, `firebase`, `resend` | `type:domain`, `type:identity`, `type:workflow`, `type:runtime`, `type:kernel` | — |
| `type:app` | `api` | tout | — |

Le métier ne voit jamais la personne ni ses rôles : il ne reçoit que l'id du propriétaire
([ADR 0002](./adr/0002-acces-aux-donnees.md)), et les rôles sont vérifiés à l'entrée de l'API
([ADR 0008](./adr/0008-roles.md)). `auth` dépend de `user`, jamais l'inverse ; `akari-access`
(les droits Akari de chaque rôle) aussi.

**Les librairies métier sont indépendantes**
([ADR 0015](./adr/0015-librairies-metier-independantes.md)). Le lint leur interdit de s'importer.
La règle va plus loin que lui : un domaine ne déclare rien non plus qui décrive un autre domaine,
ni port, ni type, ni erreur, ni service. `collaboration` désigne son objectif et ses personnes par
leur id, comme `chat` sa référence externe, sans rien savoir d'eux. Le test, pour un port : pour
l'implémenter, faut-il rendre quelque chose qui appartient à un autre domaine (son titre, sa
structure, son propriétaire) ? Si oui, ce port n'est pas à ce domaine.

Ce qu'un geste doit savoir d'un autre domaine passe par l'un de ces trois chemins :

- **une valeur dans son entrée**, quand l'appelant la connaît déjà (l'id du propriétaire, l'adresse
  de la personne connectée) ;
- **un workflow**, quand le geste enchaîne plusieurs domaines ou services : il les compose par
  leurs ports, et déclare lui-même les ports qui ne sont à aucun d'eux (pour l'invitation : le
  compte d'une adresse, l'e-mail) ;
- **un mécanisme d'accès**, quand il s'agit de vérifier un droit avant le geste : une lib à part
  (`akari-access`, `tree-access`), qui déclare ses propres ports et que l'entrée de l'API appelle.

Les doublures de test (`@org/<lib>/testing`) ne peuvent être importées que par des tests. Les
lectures BFF (`@org/<lib>/bff`) ne peuvent être importées que par l'infrastructure qui les
implémente et par l'app qui les expose (`allowBffImports` dans leur `eslint.config.mjs`) ; dans un
domaine, rien hors du dossier `bff/` ne les lit.

## Où vit quoi

- **Cas d'usage (commandes)** : `libs/<domaine>/src/lib/usecases/*.usecase.ts`. Un cas d'usage =
  un geste nommé (`RenameObjective`, `CompleteTask`…), jamais une modification générique ; il rend
  l'entité créée ou modifiée ([ADR 0006](./adr/0006-commandes-et-bff.md)). Ils rendent un
  `Result<T>` construit par `runWithResult` ; seules les erreurs du domaine listées deviennent
  des échecs structurés, le reste devient `UNKNOWN_ERROR`. Les cas d'usage sont **réservés au
  métier**, aux gestes des personnes qui utilisent Apex : un mécanisme du système qui contrôle ou
  compte ce qu'elles font (droits, quotas, journal d'usage) n'en a pas. Il expose un service et des
  ports, et rend ses refus comme des décisions, pas comme des erreurs (`libs/akari-access`).
- **Cas d'usage ou workflow ?** Un geste est un cas d'usage tant qu'il ne dépend que du dépôt de
  son domaine. Il devient un workflow dès qu'il lui faut un autre domaine, ou un service qui n'est à
  aucun : il les enchaîne alors dans un ordre, avec quelque chose à défaire si une étape échoue
  (inviter un collaborateur, envoyer un message à l'IA). Un cas d'usage à qui il faut un port vers
  ce qui n'est pas son domaine est le signe qu'il faut un workflow
  ([ADR 0012](./adr/0012-collaboration-sur-un-objectif.md#inviter-est-un-workflow)).
- **Lectures BFF** : `libs/<domaine>/src/lib/bff/*.query.ts`, exportées par `src/bff.ts`
  (`@org/<domaine>/bff`). Des ports pour les clients web et mobile, sans cas d'usage ni logique
  métier, implémentés directement par l'infrastructure et exposés sous `/v2/bff` (tag `bff`).
  Le dossier `bff/` ne tient que le port et ses types : la façon de produire le résultat (lire à plat
  puis emboîter, par exemple `buildObjectiveTree`) appartient à l'adaptateur qui l'a choisie et vit
  avec lui (`libs/supabase/src/lib/<domaine>/bff/`). Ce que le port promet est écrit une fois, dans
  une **suite de contrat** (`describe<Port>Contract`, exportée par `@org/<domaine>/testing`), que
  chaque implémentation lance : la doublure en mémoire dans ses tests unitaires, Supabase dans ses
  tests d'intégration.
- **Queries** : `libs/<domaine>/src/lib/queries/*.query.ts`, des ports sans logique métier (voir
  [`technical/queries.md`](./technical/queries.md)).
- **Ports** : `protocols/*.ts` (repositories, fournisseurs). Chaque port reçoit le propriétaire
  ([ADR 0002](./adr/0002-acces-aux-donnees.md)).
- **Rôles** : `Role`, `parseRoles` et `hasAnyRole` dans `libs/user` ; lus par l'adaptateur
  Supabase dans `app_metadata.roles` ; vérifiés par `RolesGuard` sur les routes marquées
  `@Roles([...])` ([ADR 0008](./adr/0008-roles.md)).
- **Quota d'Akari** : `libs/akari-access`, un service du système (`AkariAccess`) et ses ports
  (`AkariRuleSource` pour les règles des rôles, `AkariUsageJournal` pour le journal des tours
  réussis, `Clock`). Toute la logique tient dans `AkariAccess`, sans dossier `models/` ; chaque port
  porte dans son fichier les formes qu'il échange. `AkariAccess.check` décide dans
  `AkariQuotaGuard`, sur l'envoi d'un message ; `AkariAccess.record` compte un tour, appelé par le
  handler de `ai-assistant.turn.succeeded` (`AssistantEventHandlers`). Le workflow ne connaît ni
  rôles ni quotas. Les règles et le journal vivent dans Firestore (`FirebaseAkariRuleSource`,
  `FirebaseAkariUsageJournal`, `libs/firebase`) : les règles se règlent à la main dans la console,
  le journal demande un index composite déclaré dans `libs/firebase/firestore.indexes.json`
  ([ADR 0009](./adr/0009-droits-akari.md)). `AKARI_ACCESS_STORE=memory` les garde en mémoire.
- **Collaboration** : `libs/collaboration`, un domaine
  ([ADR 0012](./adr/0012-collaboration-sur-un-objectif.md)). Six de ses sept gestes sont des cas
  d'usage (`CancelInvitation`, `ChangeCollaboratorRight`, `RemoveCollaborator`, `LeaveObjective`,
  `AcceptInvitation`, `DeclineInvitation`), ses trois lectures des ports BFF
  (`@org/collaboration/bff`). Un seul port, `CollaborationRepository` (les invitations et les
  collaborations), dont les six gestes dépendent seuls. De l'objectif, elle ne connaît que l'id :
  elle ne lit ni son arbre, ni son titre, ni son propriétaire, et répond avec ses propres erreurs
  (`INVITATION_NOT_FOUND`, `COLLABORATOR_NOT_FOUND`). Ce qu'il faut savoir de la personne connectée
  (son adresse) vient de l'entrée de l'API, qui le passe au cas d'usage : la collaboration n'a pas
  de type pour une personne. Chaque chemin du repository filtre sur une personne : le
  propriétaire, le collaborateur, ou l'adresse du compte de l'invité. Le propriétaire n'est pas
  une colonne de ses tables : son adaptateur le retrouve par l'objectif pour filtrer, sans rien en
  rendre.
- **Inviter un collaborateur** : `workflows/collaboration-invitation`, un workflow
  ([ADR 0012](./adr/0012-collaboration-sur-un-objectif.md#inviter-est-un-workflow)).
  `InviteCollaboratorWorkflow` et sa machine enchaînent, une étape par appel : l'objectif (lu par
  `ObjectiveRepository` : à la personne, et principal), l'adresse (ni la sienne, ni déjà invitée, ni
  celle d'un collaborateur ; un compte la porte-t-il ?), la rédaction de l'e-mail, l'enregistrement
  de l'invitation (`CollaborationRepository`), l'envoi, et la défaite de l'invitation quand
  l'e-mail ne part pas. Ses ports à lui : `AccountLookup` (l'id du compte d'une adresse, s'il y en
  a un), `InvitationEmailComposer` (l'e-mail d'invitation, rédigé) et `EmailSender` (l'envoi d'un
  e-mail déjà rédigé). Son geste, `invite`, déclenche une instance et rend la main avec l'id de la
  demande (`requestId`) : il n'attend pas la fin de l'invitation. L'issue, la machine l'annonce en
  entrant dans son état final, et le workflow la publie
  (`collaboration-invitation.invitation.succeeded` ou `.failed`, déclarés dans
  `events/invitation-events.ts`) : un refus y garde le code du domaine qui le dit
  (`OBJECTIVE_NOT_FOUND`, `ALREADY_INVITED`…) ou le sien (`NOT_A_MAIN_OBJECTIVE`,
  `FAIL_TO_SEND_INVITATION`), toute autre erreur est une panne (`UNKNOWN_ERROR`). La route répond
  `202` ; l'API reçoit l'issue dans `collaboration.event-handlers.ts`. Le nom et l'adresse de la
  personne connectée, que l'e-mail montre, viennent de l'entrée de l'API. Une instance par demande,
  qui finit avec l'invitation : elle quitte la mémoire, et son état final reste dans son stockage
  (une collection Firestore à elle, ou la mémoire avec `WORKFLOW_STATE_STORE=memory`).
- **Le droit d'un collaborateur** se vérifie à l'entrée de l'API, jamais dans un domaine : celui
  des objectifs ne sait pas qu'un objectif se partage, celui de la collaboration ne sait pas ce
  qu'est un arbre. C'est un mécanisme d'accès, `libs/tree-access`
  ([ADR 0015](./adr/0015-librairies-metier-independantes.md)), comme `akari-access` : un service
  sans `Result`, et deux ports à lui. `TreePlaces.of(personne, élément)` rend la place de la
  personne sur l'arbre de l'élément, comme une valeur : `owner`, `write`, `read` ou `none`.
  `rightCovers(droit, exigence)` dit ce qu'un droit couvre. Ses ports : `TreeLocator` (à qui est
  l'arbre d'un élément ; le seul port du serveur sans filtre, puisqu'on lui demande justement à qui
  est l'arbre ; `SupabaseTreeLocator` le lit dans les tables des objectifs) et `TreeRights` (le
  droit qu'une personne a reçu sur un arbre ; `CollaborationTreeRights`, dans l'application, le lit
  dans le dépôt de la collaboration). `TreeAccessGuard` (`apps/api/src/tree-access/`), garde
  globale après celle des rôles, demande la place pour toute route qui déclare
  `@TreeAccess(exigence, paramètre)` et traduit la réponse en HTTP :
  - un collaborateur dont le droit suffit : la commande reçoit le propriétaire de l'arbre par
    `@OwnerId()`, l'`ownerId` que le domaine attend déjà ;
  - un collaborateur dont le droit ne suffit pas : `403 WRITE_RIGHT_REQUIRED` ou `403 OWNER_ONLY` ;
  - le propriétaire, ou une personne étrangère : `@OwnerId()` rend la personne connectée, et le
    domaine répond comme avant (`404` à l'étranger).

  Une route sans `@TreeAccess` reste fermée aux collaborateurs : un oubli ne peut pas ouvrir un
  accès. La déclaration se lit sur la route seulement, jamais sur son contrôleur.
- **Adaptateurs** : `libs/supabase`, `libs/gemini`, `libs/firebase` (dont l'état des workflows,
  une collection par workflow : `workflow-states` pour l'assistant, `collaboration-invitation-states`
  pour l'invitation ; et le modèle de l'e-mail
  d'invitation, `email-templates/collaboration-invitation`, réglé à la main dans la console et
  relu à chaque invitation : l'adaptateur le remplit et neutralise ce que les personnes ont écrit),
  `libs/resend` (l'envoi seul, par l'API HTTP de Resend, sans rien de la rédaction ;
  `INVITATION_MAILER=memory` remplace les deux par une rédaction fixe et une boîte d'envoi en
  mémoire). Ils implémentent les ports des domaines comme ceux qu'un workflow déclare lui-même.
- **Workflow de l'assistant** : `workflows/ai-assistant` ([ADR 0004](./adr/0004-orchestrateur.md),
  [PRD](./features/send-message-to-ai-prd.md)) : `SendMessageToAIWorkflow`, un workflow applicatif
  (voir [Écrire un workflow](#écrire-un-workflow-de-bout-en-bout)). Tout ce qui le fait fonctionner
  se lit dans cette classe : ses dépendances, reçues à la construction (les acteurs de sa machine,
  où garder l'état, où publier) ; sa machine et son runtime, qu'il bâtit lui-même (`buildRuntime`) ;
  ses gestes et leurs règles, dont l'appartenance : à chaque requête, la conversation de l'objectif
  doit être celle de la personne ; ses événements : il fait des faits que sa machine annonce les
  événements de l'assistant, typés, et les publie lui-même par `EventPublisher` (ils sont déclarés
  dans `events/assistant-events.ts`).
- **Runtime des workflows** : `workflows/runtime` ([ADR 0010](./adr/0010-runtime-des-workflows-et-bus-d-evenements.md)).
  Il héberge les instances d'un workflow, une par clé (l'objectif pour l'assistant, la demande pour
  l'invitation) : création ou restauration, sauvegarde ordonnée de chaque transition par le port
  `WorkflowStateStore` (Firestore, `libs/firebase`, un stockage par workflow), éviction des
  instances au repos, arrêt, oubli. Il ne sait ni à qui appartient une instance, ni ce que
  deviennent les faits que la machine annonce (`emit`) : seul à écouter les acteurs, il les remet au
  workflow tels quels (`onAnnouncement`), après avoir sauvegardé l'état qui les a produits. Il ne
  publie rien, et n'offre aucun moyen d'attendre la fin d'une instance. Une machine peut ne jamais
  finir (l'assistant) ou atteindre un état final (l'invitation) : il héberge les deux de la même
  façon. La transition vers un état final est sauvegardée comme les autres, ses derniers faits sont
  remis, puis l'acteur quitte la mémoire ; l'état final, lui, reste dans le stockage. Une instance
  terminée n'est plus jamais restaurée ni relancée, et sa clé ne redevient pas libre : `obtain`
  rend `null` à qui ne crée pas, et refuse à qui voulait créer (`WorkflowInstanceFinishedError`).
  La lib porte aussi `ApplicationWorkflow`, la classe mère des workflows : chacun y bâtit son
  runtime (`buildRuntime`), l'API n'en construit jamais.
- **Événements** ([ADR 0010](./adr/0010-runtime-des-workflows-et-bus-d-evenements.md)) :
  - *Publier* : `libs/event-bus` ne porte que le contrat, `EventPublisher.publish(event)`, et
    l'enveloppe `BusEvent`, trois champs (`id`, `type`, `payload`). Chaque workflow déclare ses
    événements avec leur nom (`ai-assistant.turn.succeeded`) et leur charge, qui dit de qui et de
    quoi ils parlent (`userId`, `objectiveId`). Qui publie ne sait ni qui consomme, ni comment
    l'événement est transporté.
  - *Transporter* : `apps/api/src/events/` branche `EventPublisher` sur l'émetteur d'événements
    de NestJS (`@nestjs/event-emitter`), dans le processus. C'est le seul endroit qui choisit le
    transport.
  - *Consommer* : l'API déclare ses handlers avec `@OnEvent`, comme un contrôleur déclare ses
    routes (`apps/api/src/assistant/assistant.event-handlers.ts` : le comptage d'usage d'Akari, la
    notification du client, la journalisation des pannes de tour ;
    `apps/api/src/collaboration/collaboration.event-handlers.ts` : la journalisation d'une
    invitation qui n'aboutit pas). NestJS les branche au démarrage ; un handler confie le travail à
    un service, et son erreur est journalisée sans atteindre le workflow.
  - *Prévenir les clients* : le flux SSE (`assistant-event-stream.ts`) est un autre mécanisme. Les
    clients s'y abonnent, objectif par objectif ; il leur porte les notifications que l'application
    lui adresse, filtrées par personne et par objectif (RxJS). Un handler décide de ce qu'un
    événement donne à voir : pour un tour réussi, l'id de la réponse ; pour une panne, rien.
    L'état n'y passe pas, il se lit par `GET …/assistant`. L'issue d'une invitation n'a pas encore
    de chemin vers un client : ce flux est celui d'Akari, par objectif, et elle reviendra au flux
    par personne ([ADR 0014](./adr/0014-temps-reel-un-flux-par-personne.md)).
  - Au plus une fois, et dans un seul processus : un événement se perd si le serveur tombe entre la
    sauvegarde et la publication, et une autre instance de l'API ne le recevrait pas.
- **Arrêt** : les flux SSE se terminent avant que le serveur HTTP ne ferme ses connexions
  (`beforeApplicationShutdown`), le runtime termine ses sauvegardes et la remise des faits (que le
  workflow publie), puis NestJS retire les handlers, en dernier. Une instance en train de finir est
  attendue comme les autres : son état final est sauvegardé, son issue publiée. Une machine encore
  en pleine étape s'arrête là, et son état stocké reste celui d'une instance à reprendre.
- **Racine de composition** : `apps/api/src/adapters/production-adapters.module.ts` (ports →
  adaptateurs) et `apps/api/src/<contexte>/<contexte>.module.ts` (cas d'usage ← ports ; pour un
  workflow, un seul provider : `new SendMessageToAIWorkflow({ … })`,
  `new InviteCollaboratorWorkflow({ … })`).
- **Contrat HTTP** : `apps/api/src/<contexte>/*.schemas.ts` (zod) ; les mêmes schémas valident
  les requêtes, documentent l'API (OpenAPI) et vérifient les réponses dans les tests e2e.

## Ajouter un cas d'usage, de bout en bout

1. **Domaine** : écrire le cas d'usage dans `libs/<domaine>/src/lib/usecases/`, ses erreurs dans
   `errors/`, l'exporter dans `src/index.ts`. S'il lui faut un nouveau port, l'ajouter dans
   `protocols/` avec l'`ownerId` dans sa signature. Un port ne rend que ce qui appartient à son
   domaine ([ADR 0015](./adr/0015-librairies-metier-independantes.md)) : ce que le geste doit savoir
   d'un autre arrive dans son entrée, ou fait de lui un workflow.
2. **Test unitaire** : à côté du cas d'usage, avec les doublures de `src/lib/testing/`
   (compléter la doublure si le port change).
3. **Adaptateur** : implémenter le port dans `libs/supabase` (filtre `user_id`, ordre stable) et
   l'éprouver dans `libs/supabase/src/integration/`.
4. **Composition** : brancher l'adaptateur dans `ProductionAdaptersModule` (et l'ajouter à
   `PORTS` s'il s'agit d'un nouveau port), puis construire le cas d'usage dans le module du
   contexte avec `useFactory`/`inject`.
5. **HTTP** : schémas zod de la requête et de la réponse dans `<contexte>.schemas.ts`, route dans
   le contrôleur v2 (`@Inject` explicite, `unwrap(await usecase.execute(...))`), nommée comme la
   commande : `@ApiOperation({ operationId: 'renameObjective' })` sur
   `PATCH /v2/objectives/{id}/rename` (`PATCH` pour une modification, `POST` pour une création,
   `DELETE` pour une suppression). Statut HTTP des nouveaux codes d'erreur dans
   `apps/api/src/http/api-error.ts`.
6. **Ce que la route exige sur l'arbre** : si elle vise un arbre (par un `objectiveId` ou un
   `taskId`) et doit s'ouvrir aux collaborateurs, le déclarer et recevoir le propriétaire par
   `@OwnerId()` à la place de `@CurrentUser()` :

   ```ts
   @Patch(':objectiveId/rename')
   @TreeAccess('write', 'objectiveId') // 'read', 'write' ou 'owner' ; le paramètre qui porte l'id
   async rename(@OwnerId() ownerId: string, @Param('objectiveId', …) objectiveId: string, …) {
     return unwrap(await this.renameObjective.execute({ objectiveId, title, ownerId }));
   }
   ```

   `read` pour voir, `write` pour créer ou changer, `owner` pour ce qui reste au propriétaire
   (effacer, régler la collaboration) : un collaborateur y reçoit `403 OWNER_ONLY`, la commande
   garde donc `@CurrentUser()`. Sans déclaration, la route reste fermée aux collaborateurs (`404`) :
   c'est le bon choix tant que le geste n'a pas été pensé pour eux. Documenter le `403`
   (`@ApiResponse`), et ajouter la route au tableau de
   `apps/api/test/v2/tree-access.v2.e2e.spec.ts`.
7. **Test e2e** : `apps/api/test/<contexte>.e2e.spec.ts`, y compris l'isolation entre deux personnes.
8. **Contrat** : mettre à jour [`api.md`](./api.md), avec ce que la route exige.

## Écrire un workflow, de bout en bout

Un workflow est une classe qui étend `ApplicationWorkflow` (`@org/workflow-runtime`,
[ADR 0010](./adr/0010-runtime-des-workflows-et-bus-d-evenements.md)). Tout ce qui le fait
fonctionner se lit dans cette classe ; l'API ne fait que la construire.

1. **Machine** : la machine XState dans `workflows/<nom>/src/lib/workflow/machine.ts` (lib taguée
   `type:workflow`), munie de ses ports, des classes abstraites (`actors.protocols.ts`). Elle
   annonce ses faits avec `emit`, sans savoir qui écoute.
2. **Workflow** : une classe `…Workflow extends ApplicationWorkflow<SaMachine>`.
   - Ses dépendances tiennent dans un type (`…WorkflowDependencies`) : les ports de sa machine, où
     garder l'état (`WorkflowStateStore`), où publier s'il a des événements (`EventPublisher`), les
     options de son runtime. Le constructeur de la classe mère les reçoit et les garde dans
     `this.deps` : la classe du workflow n'a ni constructeur ni champs à elle.
   - `buildRuntime()`, imposée par la classe mère, bâtit sa machine et rend son `WorkflowRuntime` :
     sa définition (son nom, sa machine, `isResting`, `recover`, `onAnnouncement`), son stockage,
     ses options. Le constructeur de la classe mère l'appelle : le runtime existe dès que le
     workflow est construit. Elle ne lit donc que `this.deps`, et garde la machine dans une
     variable locale.
   - Ses gestes (`sendMessage`, `invite`…) déclenchent : ils demandent leur instance à
     `this.runtime` (`obtain(clé, { create })`), lui envoient un événement, et rendent un `Result`
     sans attendre que la machine ait fini. Un échec du geste veut dire que la demande n'a pas été
     prise en compte ; ce que la machine en fait ensuite n'est jamais sa réponse. Quand l'instance
     appartient à quelqu'un, ils le vérifient d'abord : le runtime ne le sait pas.
   - Une instance peut durer (l'assistant : une par objectif, au repos entre deux tours) ou mener
     un geste à son terme (l'invitation : une par demande, sous une clé à elle, dont la machine
     atteint un état final). Rien ne change pour le workflow, ni dans ses types ni dans sa classe :
     dans les deux cas le geste rend la main, et la suite s'apprend par les événements. Une
     instance terminée quitte la mémoire, laisse son état final dans le stockage, et sa clé ne sert
     pas deux fois. Le workflow n'écoute jamais l'acteur lui-même, et n'attend jamais sa fin.
   - Ses événements : `onAnnouncement` reçoit les faits de la machine ; le workflow en fait ses
     événements, typés (`BusEvent<'<workflow>.<fait>', { … }>`, avec dans la charge ce qu'il faut
     pour les comprendre : la personne, l'objectif, la demande), et les publie par
     `EventPublisher`. Ils sont déclarés dans `events/`. Une machine qui finit annonce son issue,
     réussite comme échec : c'est la seule façon de l'apprendre.
3. **Tests** : à côté du workflow, avec `InMemoryWorkflowStateStore`, un `EventPublisher` qui garde
   ce qu'il reçoit, et les doublures des domaines (voir `workflow.harness.ts`). Un test apprend
   l'issue d'un geste comme le reste de l'application : par l'événement publié.
4. **Composition** : un seul provider dans le module du contexte (`useFactory` →
   `new …Workflow({ … })`), qui lui doit son cycle de vie, le même pour tous : `evictIdle()`
   régulièrement, `shutdown()` à l'arrêt (voir `AssistantModule`, `CollaborationModule`). Son
   stockage vient des adaptateurs, un par workflow (`WorkflowStateStore` pour l'assistant,
   `INVITATION_WORKFLOW_STATES` pour l'invitation) : c'est lui qui décide de ce que dure la trace
   des instances terminées. Ni machine, ni définition, ni runtime ne se câblent dans l'API.
5. **Route** : celle qui déclenche un workflow répond `202` avec de quoi reconnaître la demande
   (l'état de l'assistant, l'id de la demande d'invitation), et ne rapporte que les erreurs de sa
   prise en compte. Elle n'attend pas la suite, et le contrôleur ne refait pas le travail de la
   machine pour pouvoir répondre à sa place.
6. **Réactions** : ce que l'API fait des événements du workflow, dans des handlers `@OnEvent` qui
   confient le travail à un service (`assistant.event-handlers.ts`,
   `collaboration.event-handlers.ts`), jamais par un rappel dans la machine. Ce qu'un client doit
   en apprendre, un handler le décide et l'adresse au flux SSE.

Trois exemples : `CounterWorkflow`, le plus petit possible
(`workflows/runtime/src/lib/application-workflow.spec.ts`) ; `SendMessageToAIWorkflow`, dont une
instance dure et publie des événements ; `InviteCollaboratorWorkflow`, dont une instance mène un
geste à son terme et publie son issue.

## Les tests

| Niveau | Où | Ce qu'ils remplacent | Commande |
|---|---|---|---|
| Unitaires | `libs/*/src/**/*.spec.ts`, `workflows/*/src/**/*.spec.ts` | toute l'infrastructure (doublures en mémoire) | `npx nx run-many -t vite:test` |
| e2e HTTP | `apps/api/test/*.e2e.spec.ts` | Supabase, Gemini, Firestore, Resend | `npx nx vite:test api` |
| Intégration | `libs/supabase/src/integration/`, `apps/api/test/integration/` | Gemini (IA scriptée), Firestore (mémoire), Resend (boîte d'envoi en mémoire) | `npx nx run api:test-integration` et `SUPABASE_INTEGRATION=1 npx nx vite:test supabase`, après `supabase start` |

Les tests d'intégration ne se lancent que contre le Supabase **local** : ils créent des comptes et
des objectifs. Avant de les lancer, vérifier l'adresse visée : Nx charge `apps/api/.env`, dont le
`SUPABASE_URL` (qui peut désigner un projet hébergé) passe avant l'`API_URL` de
`supabase status -o env`. L'adaptateur de Resend se teste face à un faux serveur HTTP, comme le
client de Gemini : aucun test n'envoie d'e-mail.

Les doublures en mémoire suivent les règles des vrais adaptateurs (filtre par propriétaire,
écriture par champ, élément absent introuvable, un même id inséré deux fois refusé comme par
Postgres, ordre de création) : un cas d'usage qui passe ses tests unitaires se comporte de la
même façon sur Supabase. Les tests d'intégration le vérifient. Pour une lecture BFF, la doublure
construit son résultat à sa façon, sans le code de l'adaptateur : c'est la suite de contrat commune
qui garantit qu'elles rendent la même chose (`src/lib/testing/*.contract.ts`). Les événements, eux, ne sont pas
doublés : les tests e2e passent par l'émetteur de NestJS et les vrais handlers, et attendent l'effet
qu'ils vérifient (`vi.waitFor`), puisque la publication n'attend pas ses consommateurs. L'issue d'un
workflow déclenché par une route s'y lit comme l'application l'apprend, par l'événement publié
(`t.published` garde ce qui passe par l'émetteur), jamais par la réponse HTTP.
