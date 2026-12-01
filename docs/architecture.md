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
│   gardes : AuthGuard (qui est-ce ?), puis RolesGuard (@Roles)        │
│   modules métier : assemblent cas d'usage et workflow sur les ports  │
│   abonnés du bus : réagissent aux événements publiés par un workflow │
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
     ▲                     ▲                        ▲ WorkflowStateStore
     │ AuthProvider        │ ports du domaine       │
┌──────────────────────────────────────────────────────────────────────┐
│ libs/supabase   libs/gemini   libs/firebase   libs/redis (type:infra)│
└──────────────────────────────────────────────────────────────────────┘
          tout dépend de libs/chore (type:kernel) : Result, CoreError, IdGenerator
```

## La règle de dépendance, vérifiée par le lint

`eslint.config.mjs` configure `@nx/enforce-module-boundaries` d'après les tags des projets :

| Tag | Projets | Peut dépendre de | Ne peut pas importer |
|---|---|---|---|
| `type:kernel` | `chore` | rien | SDK d'infrastructure, NestJS |
| `type:domain` | `objective`, `chat`, `ai` | `type:kernel` | un autre domaine, l'identité, l'infrastructure, NestJS |
| `type:identity` | `user`, `auth`, `akari-access` | `type:identity`, `type:kernel` | le métier, l'infrastructure, NestJS |
| `type:runtime` | `workflow-runtime`, `event-bus` | `type:runtime`, `type:kernel` | le métier, l'identité, l'infrastructure, NestJS |
| `type:workflow` | `ai-assistant` | `type:domain`, `type:runtime`, `type:kernel` | l'identité, l'infrastructure, NestJS |
| `type:infra` | `supabase`, `gemini`, `firebase`, `redis` | `type:domain`, `type:identity`, `type:workflow`, `type:runtime`, `type:kernel` | — |
| `type:app` | `api` | tout | — |

Le métier ne voit jamais la personne ni ses rôles : il ne reçoit que l'id du propriétaire
([ADR 0002](./adr/0002-acces-aux-donnees.md)), et les rôles sont vérifiés à l'entrée de l'API
([ADR 0008](./adr/0008-roles.md)). `auth` dépend de `user`, jamais l'inverse ; `akari-access`
(les droits Akari de chaque rôle) aussi.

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
- **Lectures BFF** : `libs/<domaine>/src/lib/bff/*.query.ts`, exportées par `src/bff.ts`
  (`@org/<domaine>/bff`). Des ports pour les clients web et mobile, sans cas d'usage ni logique
  métier, implémentés directement par l'infrastructure et exposés sous `/v2/bff` (tag `bff`).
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
  `AkariQuotaGuard`, sur l'envoi d'un message ; `AkariAccess.record` compte un tour, abonné du bus à
  `ai-assistant.turn.succeeded` (`AssistantSubscribers`). Le workflow ne connaît ni rôles ni quotas.
- **Adaptateurs** : `libs/supabase`, `libs/gemini`, `libs/firebase`, `libs/redis` (le bus entre
  plusieurs instances).
- **Workflow de l'assistant** : `workflows/ai-assistant` ([ADR 0004](./adr/0004-orchestrateur.md),
  [PRD](./features/send-message-to-ai-prd.md)) : `SendMessageToAIWorkflow`, un workflow applicatif
  (voir [Écrire un workflow](#écrire-un-workflow-de-bout-en-bout)). Tout ce qui le fait fonctionner
  se lit dans cette classe : ses dépendances, reçues à la construction (les acteurs de sa machine,
  où garder l'état, où publier) ; sa machine et son runtime, qu'il bâtit lui-même (`buildRuntime`) ;
  ses gestes et leurs règles, dont l'appartenance : à chaque requête, la conversation de l'objectif
  doit être celle de la personne ; ses événements : il fait des faits que sa machine annonce les
  événements de l'assistant, et les publie lui-même dans le bus (leur catalogue :
  `events/assistant-events.ts`).
- **Runtime des workflows** : `workflows/runtime` ([ADR 0010](./adr/0010-runtime-des-workflows-et-bus-d-evenements.md)).
  Il héberge les instances d'un workflow, une par clé (l'objectif) : création ou restauration,
  sauvegarde ordonnée de chaque transition par le port `WorkflowStateStore` (Firestore,
  `libs/firebase`), éviction des instances au repos, arrêt, oubli. Il ne sait ni à qui appartient
  une instance, ni ce que deviennent les faits que la machine annonce (`emit`) : seul à écouter les
  acteurs, il les remet au workflow tels quels (`onAnnouncement`), après avoir sauvegardé l'état qui
  les a produits. Il ne connaît pas le bus. La lib porte aussi `ApplicationWorkflow`, la classe mère
  des workflows : chacun y bâtit son runtime (`buildRuntime`), l'API n'en construit jamais.
- **Bus d'événements** : `libs/event-bus`, le port `EventBus` et sa version en mémoire (une seule
  instance de l'API) ; `libs/redis`, sa version Redis (plusieurs instances, `EVENT_BUS=redis`). Les
  workflows y publient leurs événements. Un événement porte son type
  (`ai-assistant.turn.succeeded`), sa source, sa clé, son propriétaire, son `audience` (`public`,
  vers le client de la personne ; `internal`, jamais hors du serveur) et sa charge. Les réactions de
  l'API sont des abonnés livrés sur une seule instance, celle qui publie
  (`apps/api/src/assistant/assistant.subscribers.ts` : le comptage d'usage d'Akari, la
  journalisation des pannes de tour) ; le flux SSE des clients est un abonné livré sur chaque
  instance (`assistant-event-stream.ts`, `delivery: 'every-instance'` : les événements publics d'un
  objectif, pour sa propriétaire, quelle que soit l'instance où tourne le tour ; l'état n'y passe
  pas, il se lit par `GET …/assistant`). Au plus une fois : un événement peut se perdre si le
  serveur tombe entre la sauvegarde et la publication, ou, pour les autres instances, pendant une
  coupure de Redis.
- **Arrêt** : les flux SSE se terminent avant que le serveur HTTP ne ferme ses connexions
  (`beforeApplicationShutdown`), le runtime termine ses sauvegardes et la remise des faits (que le
  workflow publie), puis le bus se ferme en dernier (module global des adaptateurs), une fois ses
  abonnés servis.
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
   - Ses événements : `onAnnouncement` reçoit les faits de la machine ; le workflow en fait des
     `BusEvent` (son nom, sa clé, la personne, l'audience) et les publie. Leur catalogue va dans
     `events/`.
3. **Tests** : à côté du workflow, avec `InMemoryWorkflowStateStore`, `InMemoryEventBus` et les
   doublures des domaines (voir `workflow.harness.ts`).
4. **Composition** : un seul provider dans le module du contexte (`useFactory` →
   `new …Workflow({ … })`), qui lui doit son cycle de vie : `evictIdle()` régulièrement,
   `shutdown()` à l'arrêt (voir `AssistantModule`). Ni machine, ni définition, ni runtime ne se
   câblent dans l'API.
5. **Réactions** : ce que l'API fait des événements du workflow, en abonnée du bus
   (`assistant.subscribers.ts`), jamais par un rappel dans la machine.

Deux exemples : `CounterWorkflow`, le plus petit possible
(`workflows/runtime/src/lib/application-workflow.spec.ts`), et `SendMessageToAIWorkflow`.

## Les tests

| Niveau | Où | Ce qu'ils remplacent | Commande |
|---|---|---|---|
| Unitaires | `libs/*/src/**/*.spec.ts`, `workflows/*/src/**/*.spec.ts` | toute l'infrastructure (doublures en mémoire) | `npx nx run-many -t vite:test` |
| e2e HTTP | `apps/api/test/*.e2e.spec.ts` | Supabase, Gemini, Firestore, Redis | `npx nx vite:test api` |
| Intégration | `libs/supabase/src/integration/`, `apps/api/test/integration/` | Gemini (IA scriptée), Firestore (mémoire) | `npx nx run api:test-integration` et `SUPABASE_INTEGRATION=1 npx nx vite:test supabase`, après `supabase start` |
| Intégration | `libs/redis/src/integration/` | rien (deux instances du bus sur un vrai Redis) | `REDIS_INTEGRATION=1 REDIS_URL=redis://127.0.0.1:6379 npx nx vite:test redis` |

Les doublures en mémoire suivent les règles des vrais adaptateurs (filtre par propriétaire,
refus d'écraser la ligne d'un autre, un même id deux fois dans une écriture refusé comme par
Postgres, ordre de création) : un cas d'usage qui passe ses tests unitaires se comporte de la
même façon sur Supabase. Les tests d'intégration le vérifient. De même, `InMemoryEventBusCluster`
(`@org/event-bus/testing`) relie plusieurs instances de l'API dans un test comme Redis les relie :
`createTestApp({}, { infrastructure, bus })` en fait une instance parmi d'autres
(`assistant-instances.e2e.spec.ts`).
