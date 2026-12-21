# workflow-runtime

Le runtime des workflows ([ADR 0010](../../docs/adr/0010-runtime-des-workflows-et-bus-d-evenements.md)) :
il héberge les acteurs XState d'un workflow, une instance par clé, et garde leur état. Il ne sait
rien d'un workflow en particulier, ni du métier, ni de l'infrastructure (tag `type:runtime`). Il ne
sait pas non plus à qui appartient une instance, et ne publie aucun événement.

## Un workflow se déclenche, il ne s'attend pas

Un workflow enchaîne plusieurs opérations et peut durer. Ce qui le déclenche n'attend pas qu'il ait
fini : au plus que sa demande soit prise en compte.

```text
Application ── déclenche ──► Workflow ──► WorkflowRuntime ──► machine XState
                                                                  │ emit(fait)
                             Workflow ◄── onAnnouncement ── WorkflowRuntime
                                │ publish(événement)
                                ▼
                          EventPublisher ──► handlers (@OnEvent)
```

1. **Déclencher un workflow et le voir finir sont deux choses.** Un geste obtient son instance, lui
   envoie un événement et rend la main. Le runtime n'offre aucun moyen d'attendre la fin d'une
   instance.
2. **Les événements permettent au système de réagir.** La machine annonce des faits (`emit`), le
   workflow en fait des événements de l'application et les publie, le reste du système y réagit.
3. **Une machine peut atteindre un état final.** Le runtime héberge de la même façon une machine qui
   ne finit jamais (l'assistant) et une machine qui finit (l'invitation) : aucun type, aucune
   classe ne les distingue.
4. **Le snapshot final est gardé.** La dernière transition est sauvegardée comme les autres : l'état
   final d'une instance reste dans le stockage. Seul `forget` l'efface.
5. **L'acteur d'une instance terminée est libéré de la mémoire**, une fois son état final sauvegardé
   et ses derniers faits remis.
6. **Une instance terminée n'est jamais restaurée ni relancée.** Sa clé ne redevient pas libre :
   une nouvelle exécution est une nouvelle instance, sous sa propre clé.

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
- Un geste déclenche : il demande son instance à `this.runtime`, lui envoie un événement et rend la
  main. Ce que la machine en fait, elle l'annonce (`emit`) ; la définition du runtime
  (`onAnnouncement`) le remet au workflow, qui en fait ses événements et les publie.
- La classe mère porte aussi ce que tout workflow doit à qui l'héberge : `evictIdle`, `shutdown`,
  `idle` (tests), `activeInstanceCount`.
- Qui héberge le workflow (l'API) le construit avec ses dépendances, appelle `evictIdle` de temps
  en temps et `shutdown` à l'arrêt, que ses instances finissent ou non. Il ne bâtit ni machine, ni
  définition, ni runtime.

Trois exemples qui compilent : `CounterWorkflow`, le plus petit possible
(`src/lib/application-workflow.spec.ts`) ; `SendMessageToAIWorkflow`, dont une instance ne finit
jamais (`workflows/ai-assistant`) ; `InviteCollaboratorWorkflow`, dont chaque instance mène un
geste à son terme et publie son issue (`workflows/collaboration-invitation`).

## Ce que contient la lib

- `ApplicationWorkflow` : la classe mère des workflows.
- `WorkflowRuntime` : `obtain` (en mémoire, restaurée ou créée), `forget`, `evictIdle`, `shutdown`.
  Restaurer un snapshot relance l'étape qui était en cours ; chaque transition est sauvegardée, dans
  l'ordre, celle qui mène à un état final comprise.
- Le cycle de vie d'une instance :

  ```text
  obtain(clé, { create: true })      l'acteur démarre, son premier état est sauvegardé
      │ chaque transition            sauvegarde, puis remise de ses faits au workflow
      ├─ au repos trop longtemps     evictIdle : l'acteur quitte la mémoire, l'état reste (actif) ;
      │                              il sera restauré à la prochaine demande de sa clé
      ├─ arrêt du serveur            shutdown : les sauvegardes parties se terminent, l'état reste
      │                              (actif) ; l'étape en cours reprendra si la clé est redemandée
      └─ état final                  sauvegarde du snapshot final, remise des derniers faits,
                                     l'acteur quitte la mémoire ; l'état final reste, pour de bon
  forget(clé)                        à tout moment : l'acteur s'arrête, l'état stocké disparaît
  ```

- `obtain` devant une instance terminée (en mémoire, où elle peut finir de sauvegarder son état
  final, ou dans le stockage) : `null` si `create` est faux, comme pour une clé sans instance
  vivante ; un refus, `WorkflowInstanceFinishedError`, si `create` est vrai. Elle n'est jamais
  restaurée, relancée ni écrasée. Qui a besoin de son état final le lit dans le stockage.
- Si le stockage refuse l'état final, l'instance terminée reste en mémoire jusqu'à ce qu'il soit
  sauvegardé : `evictIdle` retente à chaque passage, `shutdown` une dernière fois. Tant qu'elle y
  est, rien ne restaure l'état d'avant la fin, qui rejouerait sa dernière étape.
- Garder l'état final est l'affaire du runtime ; le faire durer, celle du stockage que chaque
  workflow lui donne. En mémoire, tout s'arrête au redémarrage.
- `WorkflowDefinition` : ce qu'un workflow lui confie (nom, machine munie de ses ports, `recover`,
  `isResting`, `onAnnouncement`).
- `onAnnouncement({ key, fact, snapshot })` : seul à écouter les acteurs, le runtime remet au
  workflow les faits que sa machine annonce (`emit`), tels quels, un par un et dans l'ordre, après
  avoir sauvegardé l'état qui les a produits. En faire les événements de l'application et les
  publier, c'est l'affaire du workflow.
- Port `WorkflowStateStore`, version en mémoire `InMemoryWorkflowStateStore` (tests, développement) ;
  Firestore dans `@org/firebase`, un adaptateur par workflow (`FirebaseWorkflowStateStore` pour
  l'assistant, `FirebaseInvitationStateStore` pour l'invitation).

- Tests : `npx nx vite:test workflow-runtime`
- Lint : `npx nx lint workflow-runtime`
- Types : `npx nx typecheck workflow-runtime`
