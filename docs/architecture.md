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
│   gardes : AuthGuard (qui est-ce ?), RolesGuard (@Roles), puis       │
│     AuthorizationGuard (@RequiresAccess : OpenFGA décide)            │
│   modules métier : assemblent cas d'usage et workflow sur les ports  │
│   handlers d'événements (@OnEvent) : ce qu'un workflow publie        │
│   ProductionAdaptersModule : branche chaque port sur son adaptateur  │
└──────────────────────────────────────────────────────────────────────┘
     │ connexion, rôles    │ cas d'usage, queries   │ workflow
     ▼                     ▼                        ▼
┌──────────────────┐  ┌──────────────────┐  ┌──────────────────────────┐
│ libs/user  auth  │  │ libs/objective   │◄─│ workflows/ai-assistant   │
│ (type:identity)  │  │ chat  ai         │  │ (type:workflow)          │
│ la personne,     │  │ (type:domain)    │  │ machine XState, outils,  │
│ ses rôles, la    │  │ ne voit que l'id │  │ acteurs ; hébergé par    │
│ connexion        │  │ du propriétaire  │  │ workflows/runtime        │
└──────────────────┘  └──────────────────┘  └──────────────────────────┘
     ▲                     ▲                        ▲ WorkflowStateStore,
     │ AuthProvider        │ ports du domaine       │ Authorization
┌──────────────────────────────────────────────────────────────────────┐
│ libs/supabase  libs/gemini  libs/firebase  libs/openfga (type:infra) │
└──────────────────────────────────────────────────────────────────────┘
          tout dépend de libs/chore (type:kernel) : Result, CoreError, IdGenerator
```

## La règle de dépendance, vérifiée par le lint

`eslint.config.mjs` configure `@nx/enforce-module-boundaries` d'après les tags des projets :

| Tag | Projets | Peut dépendre de | Ne peut pas importer |
|---|---|---|---|
| `type:kernel` | `chore` | rien | SDK d'infrastructure, NestJS |
| `type:domain` | `objective`, `invitation`, `collaboration`, `chat`, `ai` | `type:kernel` | un autre domaine, l'identité, l'infrastructure, NestJS |
| `type:identity` | `user`, `auth`, `akari-access` | `type:identity`, `type:kernel` | le métier, l'infrastructure, NestJS |
| `type:runtime` | `workflow-runtime`, `event-bus`, `authorization` | `type:runtime`, `type:kernel` | le métier, l'identité, l'infrastructure, NestJS |
| `type:workflow` | `ai-assistant`, `objective-invitation` | `type:domain`, `user`, `type:runtime`, `type:kernel` | le reste de l'identité, l'infrastructure, NestJS |
| `type:infra` | `supabase`, `gemini`, `firebase`, `openfga` | `type:domain`, `type:identity`, `type:workflow`, `type:runtime`, `type:kernel` | — |
| `type:app` | `api` | tout | — |

Le métier ne voit jamais la personne ni ses rôles : il ne reçoit que l'id du propriétaire
([ADR 0002](./adr/0002-acces-aux-donnees.md)), et les rôles sont vérifiés à l'entrée de l'API
([ADR 0008](./adr/0008-roles.md)). `auth` dépend de `user`, jamais l'inverse ; `akari-access`
(les droits Akari de chaque rôle) aussi. L'accès à une ressource se vérifie lui aussi à l'entrée de
l'API, auprès d'OpenFGA ([ADR 0015](./adr/0015-openfga-decide-de-l-acces.md)) : une seule route le
demande pour l'instant, les autres filtrent encore sur l'id du propriétaire.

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
  **Un geste est un cas d'usage ou un workflow**, rien d'autre : un workflow quand il traverse
  plusieurs domaines, attend quelqu'un ou doit ordonner des demandes
  ([Écrire un workflow](#écrire-un-workflow-de-bout-en-bout)), un cas d'usage sinon. Une route confie
  toujours le geste à l'un des deux : elle ne porte aucune règle, et n'appelle jamais elle-même le
  service d'un acteur de workflow.
- **Lectures BFF** : `libs/<domaine>/src/lib/bff/*.query.ts`, exportées par `src/bff.ts`
  (`@org/<domaine>/bff`). Des ports pour les clients web et mobile, sans cas d'usage ni logique
  métier, implémentés directement par l'infrastructure et exposés sous `/v2/bff` (tag `bff`). Les
  participants d'un objectif sont une lecture BFF aussi, mais n'ont pas de domaine : ils se lisent dans
  les relations d'OpenFGA, par `Authorization.listUsers`.
- **Queries** : `libs/<domaine>/src/lib/queries/*.query.ts`, des ports sans logique métier (voir
  [`technical/queries.md`](./technical/queries.md)).
- **Ports** : `protocols/*.ts` (repositories, fournisseurs). Chaque port reçoit le propriétaire
  ([ADR 0002](./adr/0002-acces-aux-donnees.md)).
- **Rôles** : `Role`, `parseRoles` et `hasAnyRole` dans `libs/user` ; lus par l'adaptateur
  Supabase dans `app_metadata.roles` ; vérifiés par `RolesGuard` sur les routes marquées
  `@Roles([...])` ([ADR 0008](./adr/0008-roles.md)).
- **Autorisation** ([ADR 0015](./adr/0015-openfga-decide-de-l-acces.md)) : le port `Authorization`
  (`libs/authorization`) demande si une personne a une relation avec une ressource, sans connaître aucune
  ressource ; OpenFGA l'implémente (`libs/openfga`, dont `model.fga` porte les règles).
  - *Protéger une route* : `@RequiresAccess({ resource: 'objective', relation: 'can_view_participants',
    idParam: 'objectiveId' })`. `AuthorizationGuard` (`apps/api/src/authorization/`) pose la question pour
    la personne du jeton et l'id de l'URL. Un refus répond `404`, sous le code de la ressource
    (`OBJECTIVE_NOT_FOUND`).
  - *Enregistrer une relation* : `Authorization.writeRelationship`, avant de créer la ressource. La
    création d'un objectif le fait (`ObjectivesV2Controller.create`) ; le métier n'en sait rien.
  - *Effacer une relation* : `Authorization.deleteRelationship`. Le dépôt des collaborations le fait
    quand quelqu'un quitte un objectif (`OpenFgaCollaborationRepository`).
  - *Un nouveau geste* : une permission `can_…` de plus dans le modèle. *Une nouvelle ressource* : un type
    de plus dans le modèle, et son code `<TYPE>_NOT_FOUND` dans `apps/api/src/http/api-error.ts`. Ni la
    garde, ni le port, ni l'adaptateur ne changent.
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
- **Adaptateurs** : `libs/supabase`, `libs/gemini`, `libs/firebase`, `libs/openfga`.
- **Workflow de l'assistant** : `workflows/ai-assistant` ([ADR 0004](./adr/0004-orchestrateur.md),
  [PRD](./features/send-message-to-ai-prd.md)) : `SendMessageToAIWorkflow`, un workflow applicatif
  (voir [Écrire un workflow](#écrire-un-workflow-de-bout-en-bout)). Tout ce qui le fait fonctionner
  se lit dans cette classe : ses dépendances, reçues à la construction (les acteurs de sa machine,
  où garder l'état, où publier) ; sa machine et son runtime, qu'il bâtit lui-même (`buildRuntime`) ;
  ses gestes et leurs règles, dont l'appartenance : à chaque requête, la conversation de l'objectif
  doit être celle de la personne ; ses événements : il fait des faits que sa machine annonce les
  événements de l'assistant, typés, et les publie lui-même par `EventPublisher` (ils sont déclarés
  dans `events/assistant-events.ts`).
- **Invitation** ([ADR 0016](./adr/0016-invitation-generique-workflow-par-ressource.md)) :
  `libs/invitation` est générique (un type et un id de ressource) et ne connaît pas les objectifs ;
  `workflows/objective-invitation` relie objectif, personne et invitation, et porte les règles qui les
  traversent (ne pas s'inviter soi-même, ni inviter un collaborateur). La route prend la demande (`202`), l'issue est un
  événement. `ObjectiveInvitationWorkflow` porte toute la vie de l'invitation : une instance par invitation, qui
  attend la réponse de l'invité et finit quand il accepte ou refuse, ou quand le propriétaire annule. La table fait foi : chaque réponse y relit
  l'invitation, et une instance sans état stocké se rebâtit. Le workflow vérifie que l'invitation est adressée à la
  personne ; accepter enregistre la collaboration (une relation d'OpenFGA, par `Authorization`) avant d'effacer.
- **Collaboration** ([ADR 0016](./adr/0016-invitation-generique-workflow-par-ressource.md), « Quitter ») :
  `libs/collaboration` est le domaine du lien entre un collaborateur et une ressource partagée, générique lui aussi
  (un type et un id). Il porte `Collaboration`, ses cas d'usage et leur port, `CollaborationRepository`, qui ne
  reçoit pas de propriétaire : qui peut demander le geste se décide avant, par la garde. Les collaborations n'ont
  pas de table : `OpenFgaCollaborationRepository` (`libs/openfga`) les lit et les efface dans les relations
  d'OpenFGA, par `Authorization`. Quitter est le cas d'usage `LeaveSharedResourceUsecase`, sans workflow ni
  événement : la route (`leaveObjective`) exige `can_leave`, que tout participant a, et le cas d'usage refuse au
  propriétaire de partir (`OWNER_CANNOT_LEAVE`) avant d'effacer la collaboration de la personne, et elle seule.
- **Runtime des workflows** : `workflows/runtime` ([ADR 0010](./adr/0010-runtime-des-workflows-et-bus-d-evenements.md)).
  Il héberge les instances d'un workflow, une par clé (l'objectif) : création ou restauration,
  sauvegarde ordonnée de chaque transition par le port `WorkflowStateStore` (Firestore,
  `libs/firebase`), éviction des instances au repos, arrêt, oubli. Il ne sait ni à qui appartient
  une instance, ni ce que deviennent les faits que la machine annonce (`emit`) : seul à écouter les
  acteurs, il les remet au workflow tels quels (`onAnnouncement`), après avoir sauvegardé l'état qui
  les a produits. Il ne publie rien. La lib porte aussi `ApplicationWorkflow`, la classe mère des
  workflows : chacun y bâtit son runtime (`buildRuntime`), l'API n'en construit jamais.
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
    notification du client, la journalisation des pannes de tour). NestJS les branche au
    démarrage ; un handler confie le travail à un service, et son erreur est journalisée sans
    atteindre le workflow.
  - *Prévenir les clients* : le flux SSE (`assistant-event-stream.ts`) est un autre mécanisme. Les
    clients s'y abonnent, objectif par objectif ; il leur porte les notifications que l'application
    lui adresse, filtrées par personne et par objectif (RxJS). Un handler décide de ce qu'un
    événement donne à voir : pour un tour réussi, l'id de la réponse ; pour une panne, rien.
    L'état n'y passe pas, il se lit par `GET …/assistant`.
  - Au plus une fois, et dans un seul processus : un événement se perd si le serveur tombe entre la
    sauvegarde et la publication, et une autre instance de l'API ne le recevrait pas.
- **Arrêt** : les flux SSE se terminent avant que le serveur HTTP ne ferme ses connexions
  (`beforeApplicationShutdown`), le runtime termine ses sauvegardes et la remise des faits (que le
  workflow publie), puis NestJS retire les handlers, en dernier.
- **Racine de composition** : `apps/api/src/adapters/production-adapters.module.ts` (ports →
  adaptateurs) et `apps/api/src/<contexte>/<contexte>.module.ts` (cas d'usage ← ports ; pour un
  workflow, un seul provider : `new SendMessageToAIWorkflow({ … })`).
- **Contrat HTTP** : `apps/api/src/<contexte>/*.schemas.ts` (zod) ; les mêmes schémas valident
  les requêtes, documentent l'API (OpenAPI) et vérifient les réponses dans les tests e2e.

## Ajouter un cas d'usage, de bout en bout

1. **Domaine** : écrire le cas d'usage dans `libs/<domaine>/src/lib/usecases/`, ses erreurs dans
   `errors/`, l'exporter dans `src/index.ts`. S'il lui faut un nouveau port, l'ajouter dans
   `protocols/` avec l'`ownerId` dans sa signature.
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
6. **Test e2e** : `apps/api/test/<contexte>.e2e.spec.ts`, y compris l'isolation entre deux personnes.
7. **Contrat** : mettre à jour [`api.md`](./api.md).

## Écrire un workflow, de bout en bout

Un workflow est une classe qui étend `ApplicationWorkflow` (`@org/workflow-runtime`,
[ADR 0010](./adr/0010-runtime-des-workflows-et-bus-d-evenements.md)). Tout ce qui le fait
fonctionner se lit dans cette classe ; l'API ne fait que la construire.

1. **Machine** : la machine XState dans `workflows/<nom>/src/lib/workflow/machine.ts` (lib taguée
   `type:workflow`), munie de ses ports, des classes abstraites (`actors.protocols.ts`). Elle
   annonce ses faits avec `emit`, sans savoir qui écoute.
   - **Ni la machine ni le workflow ne dépendent d'un cas d'usage ou d'un dépôt.** Leurs protocoles
     disent ce dont ils ont besoin, avec leurs propres types (`IChatActor`, `IObjectiveActor`…).
   - Des services de la même lib les implémentent (`ChatService`, `ObjectiveService`…), sur les queries
     (`*.query.ts`) et les commandes (`*.command.ts`) des domaines, jamais sur un cas d'usage.
     Une règle qui traverse des domaines est une étape de la machine, et son erreur vit dans la lib du
     workflow (`errors/`). L'API construit ces services et les donne au workflow.
2. **Workflow** : une classe `…Workflow extends ApplicationWorkflow<SaMachine>`.
   - Ses dépendances tiennent dans un type (`…WorkflowDependencies`) : les ports de sa machine, où
     garder l'état (`WorkflowStateStore`), où publier (`EventPublisher`), les options de son
     runtime. Le constructeur de la classe mère les reçoit et les garde dans `this.deps` : la
     classe du workflow n'a ni constructeur ni champs à elle.
   - `buildRuntime()`, imposée par la classe mère, bâtit sa machine et rend son `WorkflowRuntime` :
     sa définition (son nom, sa machine, `isResting`, `recover`, `onAnnouncement`), son stockage,
     ses options. Le constructeur de la classe mère l'appelle : le runtime existe dès que le
     workflow est construit. Elle ne lit donc que `this.deps`, et garde la machine dans une
     variable locale.
   - Ses gestes (`sendMessage`…) demandent leur instance à `this.runtime`
     (`obtain(clé, { create })`), lui envoient un événement, et rendent un `Result`. Ils vérifient
     d'abord à qui est l'instance : le runtime ne le sait pas.
   - Ses événements : `onAnnouncement` reçoit les faits de la machine ; le workflow en fait ses
     événements, typés (`BusEvent<'<workflow>.<fait>', { … }>`, avec dans la charge ce qu'il faut
     pour les comprendre : la personne, l'objectif), et les publie par `EventPublisher`. Ils sont
     déclarés dans `events/`.
3. **Tests** : à côté du workflow, avec `InMemoryWorkflowStateStore`, un `EventPublisher` qui garde
   ce qu'il reçoit, et les doublures des domaines (voir `workflow.harness.ts`).
4. **Composition** : un seul provider dans le module du contexte (`useFactory` →
   `new …Workflow({ … })`), qui lui doit son cycle de vie : `evictIdle()` régulièrement,
   `shutdown()` à l'arrêt (voir `AssistantModule`). Ni machine, ni définition, ni runtime ne se
   câblent dans l'API.
5. **Réactions** : ce que l'API fait des événements du workflow, dans des handlers `@OnEvent` qui
   confient le travail à un service (`assistant.event-handlers.ts`), jamais par un rappel dans la
   machine. Ce qu'un client doit en apprendre, un handler le décide et l'adresse au flux SSE.

Deux exemples : `CounterWorkflow`, le plus petit possible
(`workflows/runtime/src/lib/application-workflow.spec.ts`), et `SendMessageToAIWorkflow`.

## Les tests

| Niveau | Où | Ce qu'ils remplacent | Commande |
|---|---|---|---|
| Unitaires | `libs/*/src/**/*.spec.ts`, `workflows/*/src/**/*.spec.ts` | toute l'infrastructure (doublures en mémoire) | `npx nx run-many -t vite:test` |
| e2e HTTP | `apps/api/test/*.e2e.spec.ts` | Supabase, Gemini, Firestore, OpenFGA | `npx nx vite:test api` |
| Intégration | `libs/supabase/src/integration/`, `apps/api/test/integration/` | Gemini (IA scriptée), Firestore (mémoire) | `npx nx run api:test-integration` et `SUPABASE_INTEGRATION=1 npx nx vite:test supabase`, après `supabase start` |
| Intégration, OpenFGA | `apps/api/test/integration/` (`authorization…`, `objective-participants…`, `objective-invitation…`, `objective-collaboration…`) | Supabase, Gemini, Firestore (mémoire) | `FGA_TEST_URL=http://localhost:8080 npx nx vite:test api`, un serveur lancé ([`libs/openfga`](../libs/openfga/README.md)) |

Les doublures en mémoire suivent les règles des vrais adaptateurs (filtre par propriétaire,
écriture par champ, élément absent introuvable, un même id inséré deux fois refusé comme par
Postgres, ordre de création) : un cas d'usage qui passe ses tests unitaires se comporte de la
même façon sur Supabase. Les tests d'intégration le vérifient. Les événements, eux, ne sont pas
doublés : les tests e2e passent par l'émetteur de NestJS et les vrais handlers, et attendent l'effet
qu'ils vérifient (`vi.waitFor`), puisque la publication n'attend pas ses consommateurs.
