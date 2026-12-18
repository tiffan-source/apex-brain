# workflow-runtime

Le runtime des workflows ([ADR 0010](../../docs/adr/0010-runtime-des-workflows-et-bus-d-evenements.md)) :
il héberge les acteurs XState d'un workflow, une instance par clé, et garde leur état. Il ne sait
rien d'un workflow en particulier, ni du métier, ni de l'infrastructure (tag `type:runtime`). Il ne
sait pas non plus à qui appartient une instance, et ne publie aucun événement.

## Écrire un workflow

Un workflow est une classe qui étend `ApplicationWorkflow`. Elle décrit tout ce dont elle a besoin
(ses dépendances), bâtit son runtime dans `buildRuntime`, et expose ses gestes :

```ts
export class ReminderWorkflow extends ApplicationWorkflow<ReminderMachine, ReminderWorkflowDependencies> {
  protected buildRuntime(): WorkflowRuntime<ReminderMachine> {
    const machine = createReminderMachine(this.deps);
    return new WorkflowRuntime({ name: 'reminder', machine }, this.deps.workflowStates);
  }

  async snooze(reminderId: string): Promise<void> {
    const instance = await this.runtime.obtain(reminderId, { create: true });
    instance?.actor.send({ type: 'snooze' });
  }
}

new ReminderWorkflow({ workflowStates, … }); // le runtime existe aussitôt
```

- Le constructeur de la classe mère reçoit les dépendances, les garde dans `this.deps`, puis appelle
  `buildRuntime` : le runtime existe dès que le workflow est construit, et une machine mal définie
  arrête le démarrage.
- `buildRuntime` s'exécute donc **avant** le constructeur de la classe fille, dont les champs
  n'existent pas encore. Elle ne lit que `this.deps`, et garde ce qu'elle bâtit en chemin (la
  machine) dans ses variables locales. Une classe de workflow n'a besoin ni de constructeur ni de
  champs à elle. Un runtime bâti sans machine ou sans stockage est refusé à la construction.
- La classe mère porte aussi ce que tout workflow doit à qui l'héberge : `evictIdle`, `shutdown`,
  `idle` (tests), `activeInstanceCount`.
- Qui héberge le workflow (l'API) le construit avec ses dépendances, appelle `evictIdle` de temps
  en temps et `shutdown` à l'arrêt. Il ne bâtit ni machine, ni définition, ni runtime.

Trois exemples qui compilent : `CounterWorkflow`, le plus petit possible
(`src/lib/application-workflow.spec.ts`) ; `SendMessageToAIWorkflow`, dont une instance ne finit
jamais (`workflows/ai-assistant`) ; `InviteCollaboratorWorkflow`, dont chaque instance mène un
geste à son terme (`workflows/collaboration-invitation`).

## Ce que contient la lib

- `ApplicationWorkflow` : la classe mère des workflows.
- `WorkflowRuntime` : `obtain` (en mémoire, restaurée ou créée), `forget`, `evictIdle`, `shutdown`.
  Restaurer un snapshot relance l'étape qui était en cours ; chaque transition est sauvegardée, dans
  l'ordre.
- Une machine peut ne jamais finir (l'assistant, qui revient au repos entre deux tours) ou finir (un
  geste mené jusqu'à son terme). Quand elle atteint un état final, l'instance a fini : ses derniers
  faits sont remis au workflow, son état stocké est effacé, elle quitte la mémoire et sa clé est de
  nouveau libre. `whenDone(clé)` attend cette fin et rend le dernier état (dont la sortie de la
  machine) : le geste d'un workflow qui doit répondre à qui l'appelle s'en sert, sans écouter
  lui-même l'acteur. L'attente échoue si l'instance s'arrête avant d'avoir fini.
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
