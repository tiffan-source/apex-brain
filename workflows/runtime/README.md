# workflow-runtime

Le runtime des workflows ([ADR 0010](../../docs/adr/0010-runtime-des-workflows-et-bus-d-evenements.md)) :
il héberge les acteurs XState d'un workflow, une instance par clé, et garde leur état. Il ne sait
rien d'un workflow en particulier, ni du métier, ni de l'infrastructure (tag `type:runtime`). Il ne
sait pas non plus à qui appartient une instance, et ne connaît pas le bus d'événements.

## Écrire un workflow

Un workflow est une classe qui étend `ApplicationWorkflow`. Elle reçoit tout ce dont elle a besoin
dans son constructeur, bâtit son runtime dans `buildRuntime`, et expose ses gestes :

```ts
export class ReminderWorkflow extends ApplicationWorkflow<ReminderMachine> {
  private readonly machine: ReminderMachine;

  constructor(private readonly deps: ReminderWorkflowDependencies) {
    super();
    this.machine = createReminderMachine(deps);
  }

  protected buildRuntime(): WorkflowRuntime<ReminderMachine> {
    return new WorkflowRuntime({ name: 'reminder', machine: this.machine }, this.deps.workflowStates);
  }

  async snooze(reminderId: string): Promise<void> {
    const instance = await this.runtime.obtain(reminderId, { create: true });
    instance?.actor.send({ type: 'snooze' });
  }
}
```

- La classe mère impose `buildRuntime` et choisit le moment : une seule fois, au premier besoin,
  donc une fois la classe fille construite (ses champs sont là). On ne l'appelle jamais soi-même :
  les gestes passent par `this.runtime`.
- Elle porte aussi ce que tout workflow doit à qui l'héberge : `evictIdle`, `shutdown`, `idle`
  (tests), `activeInstanceCount`.
- Qui héberge le workflow (l'API) le construit avec ses dépendances, appelle `evictIdle` de temps
  en temps et `shutdown` à l'arrêt. Il ne bâtit ni machine, ni définition, ni runtime.

Deux exemples qui compilent : `CounterWorkflow`, le plus petit possible
(`src/lib/application-workflow.spec.ts`), et `SendMessageToAIWorkflow`, complet
(`workflows/ai-assistant`).

## Ce que contient la lib

- `ApplicationWorkflow` : la classe mère des workflows.
- `WorkflowRuntime` : `obtain` (en mémoire, restaurée ou créée), `forget`, `evictIdle`, `shutdown`.
  Restaurer un snapshot relance l'étape qui était en cours ; chaque transition est sauvegardée, dans
  l'ordre.
- `WorkflowDefinition` : ce qu'un workflow lui confie (nom, machine munie de ses ports, `recover`,
  `isResting`, `onAnnouncement`).
- `onAnnouncement({ key, fact, snapshot })` : seul à écouter les acteurs, le runtime remet au
  workflow les faits que sa machine annonce (`emit`), tels quels, un par un et dans l'ordre, après
  avoir sauvegardé l'état qui les a produits. En faire les événements de l'application et les
  publier, c'est l'affaire du workflow.
- Port `WorkflowStateStore`, version en mémoire `InMemoryWorkflowStateStore` (tests, développement) ;
  Firestore dans `@org/firebase`.

- Tests : `npx nx vite:test workflow-runtime`
- Lint : `npx nx lint workflow-runtime`
- Types : `npx nx typecheck workflow-runtime`
