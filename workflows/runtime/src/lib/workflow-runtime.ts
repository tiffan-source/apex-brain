import type {
  Actor,
  ActorOptions,
  AnyMachineSnapshot,
  AnyStateMachine,
  ContextFrom,
  EmittedFrom,
  EventObject,
  InspectionEvent,
  Observer,
  Snapshot,
  SnapshotFrom,
  Subscription,
} from 'xstate';
import { createActor } from 'xstate';
import { StoredWorkflowState, WorkflowStateStore } from './protocols/workflow-state-store';
import { WorkflowDefinition } from './workflow-definition';

export interface WorkflowLogger {
  error(message: string, error?: unknown): void;
  warn(message: string): void;
}

export type WorkflowRuntimeOptions = {
  /** Après ce délai sans activité, une instance au repos quitte la mémoire (elle reste stockée). Défaut : 30 min. */
  idleTimeoutMs?: number;
  /** Observateur d'inspection XState (désactivé par défaut). */
  inspect?: Observer<InspectionEvent> | ((event: InspectionEvent) => void);
  logger?: WorkflowLogger;
};

/** Une instance en mémoire : sa clé, son acteur. */
export type WorkflowInstance<TMachine extends AnyStateMachine> = {
  readonly key: string;
  readonly actor: Actor<TMachine>;
};

/** Qui attend la fin d'une instance (`whenDone`). */
type Waiter<TMachine extends AnyStateMachine> = {
  resolve: (snapshot: SnapshotFrom<TMachine>) => void;
  reject: (reason: Error) => void;
};

type Tracked<TMachine extends AnyStateMachine> = {
  key: string;
  actor: Actor<TMachine>;
  lastActivity: number;
  /** Les sauvegardes partent l'une après l'autre : une ancienne n'écrase jamais une plus récente. */
  persisting: Promise<void>;
  subscription?: Subscription;
  /** Les faits annoncés pendant la transition en cours, remis au workflow après la sauvegarde de son état. */
  announced: Array<EmittedFrom<TMachine>>;
  /** Ceux qui attendent que la machine atteigne un état final. */
  waiting: Array<Waiter<TMachine>>;
};

const DEFAULT_IDLE_TIMEOUT_MS = 30 * 60 * 1000;

const consoleLogger: WorkflowLogger = {
  error: (message, error) => console.error(message, error),
  warn: (message) => console.warn(message),
};

/** Au repos par défaut : aucune étape en cours, c'est-à-dire aucun acteur invoqué. */
function hasNoRunningStep(snapshot: Snapshot<unknown>): boolean {
  return Object.keys((snapshot as AnyMachineSnapshot).children ?? {}).length === 0;
}

/**
 * Le runtime des workflows : il héberge les acteurs XState d'un workflow, un par clé, et garde leur état.
 *
 * Il crée l'instance d'une clé à la demande, ou la restaure depuis son état stocké (restaurer un snapshot
 * relance l'étape qui était en cours). Chaque transition est sauvegardée, dans l'ordre. Les instances au
 * repos quittent la mémoire après un délai d'inactivité ; à l'arrêt, les sauvegardes en cours se
 * terminent. Il ne sait rien du workflow au-delà de sa définition (`WorkflowDefinition`), ni à qui
 * appartient une instance : qui peut y accéder se décide avant de la lui demander.
 *
 * Il est le seul à écouter les acteurs : lui seul sait quand il en crée, en restaure ou en libère un. Les
 * faits que la machine annonce (`emit`), il les remet tels quels au workflow (`onAnnouncement` de la
 * définition), après avoir sauvegardé l'état qui les a produits. Il n'en fait rien d'autre : en faire les
 * événements de l'application et les publier, c'est l'affaire du workflow. Une erreur du workflow ne
 * remonte jamais dans la machine.
 *
 * Une machine peut ne jamais finir (une conversation, qui revient au repos entre deux tours) ou finir (un
 * geste mené jusqu'à son terme). Quand elle atteint un état final, l'instance a fini : ses derniers faits
 * sont remis au workflow, son état stocké est effacé, elle quitte la mémoire, et qui attendait sa fin
 * (`whenDone`) reçoit son dernier état. Sa clé est de nouveau libre.
 *
 * C'est le workflow qui bâtit son runtime, dès sa construction (`ApplicationWorkflow.buildRuntime`) :
 * l'application qui héberge le workflow n'en construit pas.
 */
export class WorkflowRuntime<TMachine extends AnyStateMachine> {
  private readonly instances = new Map<string, Tracked<TMachine>>();
  private readonly locks = new Map<string, Promise<void>>();
  private readonly logger: WorkflowLogger;
  private readonly idleTimeoutMs: number;

  constructor(
    private readonly definition: WorkflowDefinition<TMachine>,
    private readonly store: WorkflowStateStore<ContextFrom<TMachine>>,
    private readonly options: WorkflowRuntimeOptions = {},
  ) {
    // Un workflow bâtit son runtime dans le constructeur de sa classe mère, avant que ses propres champs
    // n'existent : une machine ou un stockage lus dans l'un d'eux arrivent ici `undefined`. Sans ce refus,
    // la panne n'apparaîtrait qu'à la première instance demandée, loin de sa cause.
    if (!definition?.machine || !store) {
      throw new Error(
        `Workflow ${definition?.name ?? '(unnamed)'}: its runtime was built without a machine or a state store. ` +
          'buildRuntime() runs in the base constructor, before the fields of the workflow class exist: ' +
          'build the machine there and read everything else from this.deps.',
      );
    }

    this.logger = options.logger ?? consoleLogger;
    this.idleTimeoutMs = options.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS;
  }

  /** Le nom du workflow hébergé. */
  get name(): string {
    return this.definition.name;
  }

  /** Le nombre d'instances en mémoire. */
  get activeCount(): number {
    return this.instances.size;
  }

  /** L'instance de cette clé si elle est en mémoire, sans rien charger ni créer. */
  peek(key: string): WorkflowInstance<TMachine> | undefined {
    return this.instances.get(key);
  }

  /**
   * L'instance de cette clé : en mémoire, sinon restaurée depuis son état stocké, sinon (si `create`)
   * créée. `null` quand rien n'existe et que `create` est faux.
   */
  obtain(key: string, { create }: { create: boolean }): Promise<WorkflowInstance<TMachine> | null> {
    return this.withLock(key, async () => {
      const tracked = this.instances.get(key);

      if (tracked && (tracked.actor.getSnapshot() as AnyMachineSnapshot).status === 'active') {
        tracked.lastActivity = Date.now();
        return tracked;
      }

      if (tracked) {
        // Acteur arrêté par une erreur inattendue : on repart de son dernier état stocké. Une machine
        // arrivée à son terme n'en a plus : sa clé repart de zéro.
        await this.release(key, tracked);
      }

      const state = await this.store.findById(key);

      if (state) return this.startRestored(key, state);

      return create ? this.track(key, this.createActor()) : null;
    });
  }

  /**
   * Attendre la fin de l'instance de cette clé : rend son dernier état une fois que sa machine a atteint un
   * état final, que ses derniers faits ont été remis au workflow et que son état stocké est effacé.
   *
   * À appeler dans la foulée de l'événement qui lance l'instance : une instance qui a fini n'est plus en
   * mémoire. Échoue si aucune instance de cette clé ne s'y trouve, ou si elle s'arrête avant d'avoir fini
   * (arrêt du serveur, oubli, erreur inattendue de son acteur).
   */
  whenDone(key: string): Promise<SnapshotFrom<TMachine>> {
    const tracked = this.instances.get(key);

    if (!tracked) {
      return Promise.reject(new Error(`Workflow ${this.name}: no instance ${key} in memory to wait for`));
    }

    return new Promise((resolve, reject) => tracked.waiting.push({ resolve, reject }));
  }

  /**
   * Oublier une instance : l'acteur s'arrête, même en pleine étape, et l'état stocké disparaît. Une panne du
   * stockage est journalisée sans remonter.
   */
  forget(key: string): Promise<void> {
    return this.withLock(key, async () => {
      const tracked = this.instances.get(key);

      if (tracked) {
        // Dans cet ordre : plus aucune transition n'est sauvegardée, puis on attend celles qui
        // sont parties. Aucune écriture ne peut ainsi recréer l'état après sa suppression.
        this.instances.delete(key);
        tracked.subscription?.unsubscribe();
        tracked.actor.stop();
        await tracked.persisting;
        this.abandon(tracked);
      }

      try {
        await this.store.delete(key);
      } catch (error) {
        this.logger.error(`Workflow ${key}: the persisted state could not be deleted`, error);
      }
    });
  }

  /**
   * Libérer la mémoire des instances au repos depuis plus que le délai d'inactivité. Elles restent stockées
   * et seront restaurées au prochain accès. Rend les clés libérées.
   */
  async evictIdle(now = Date.now()): Promise<string[]> {
    const evicted: string[] = [];

    for (const key of [...this.instances.keys()]) {
      await this.withLock(key, async () => {
        const tracked = this.instances.get(key);
        if (!tracked) return;

        if (!this.isResting(tracked.actor.getSnapshot()) || now - tracked.lastActivity < this.idleTimeoutMs)
          return;

        await this.release(key, tracked);
        evicted.push(key);
      });
    }

    return evicted;
  }

  /** Attendre les sauvegardes en cours puis arrêter toutes les instances (arrêt du serveur). */
  async shutdown(): Promise<void> {
    for (const [key, tracked] of [...this.instances]) {
      await this.withLock(key, () => this.release(key, tracked));
    }
  }

  /** Attendre que les sauvegardes parties soient faites, et leurs faits remis au workflow (tests). */
  async idle(): Promise<void> {
    for (;;) {
      const chains = [...this.instances.values()].map((tracked) => tracked.persisting);
      await Promise.all(chains);
      const current = [...this.instances.values()].map((tracked) => tracked.persisting);
      if (current.every((chain) => chains.includes(chain))) return;
    }
  }

  private startRestored(key: string, state: StoredWorkflowState<ContextFrom<TMachine>>): Tracked<TMachine> {
    const persisted = state.persistedSnapshot as Snapshot<unknown> | undefined;

    if (persisted && persisted.status === 'active') {
      try {
        return this.track(key, this.createActor(persisted));
      } catch (error) {
        this.logger.error(`Workflow ${key}: the persisted snapshot could not be restored`, error);
      }
    }

    // Un ancien format, ou un snapshot inutilisable : la définition sait le rebâtir ; sinon, on repart de zéro.
    return this.track(key, this.createActor(this.definition.recover?.(state)));
  }

  private track(key: string, actor: Actor<TMachine>): Tracked<TMachine> {
    const tracked: Tracked<TMachine> = {
      key,
      actor,
      lastActivity: Date.now(),
      persisting: Promise.resolve(),
      announced: [],
      waiting: [],
    };

    // XState remet les faits d'une transition avant de notifier ses observateurs : ils attendent ici la
    // sauvegarde de l'état qu'ils accompagnent.
    if (this.definition.onAnnouncement) {
      actor.on('*', (fact) => void tracked.announced.push(fact as EmittedFrom<TMachine>));
    }

    tracked.subscription = actor.subscribe({
      next: (snapshot) => {
        tracked.lastActivity = Date.now();
        this.schedulePersist(tracked, snapshot);
      },
      error: (error) => {
        this.logger.error(`Workflow ${key} stopped on an unexpected error`, error);
        this.abandon(tracked, error);
      },
    });

    actor.start();
    this.instances.set(key, tracked);
    return tracked;
  }

  private schedulePersist(tracked: Tracked<TMachine>, snapshot: SnapshotFrom<TMachine>): void {
    const machineSnapshot = snapshot as AnyMachineSnapshot;
    const facts = tracked.announced.splice(0);

    if (machineSnapshot.status !== 'active') {
      // La machine a atteint un état final : ses derniers faits, puis la fin de l'instance.
      tracked.persisting = tracked.persisting
        .then(() => this.announce(tracked.key, facts, snapshot))
        .then(() => this.conclude(tracked, snapshot));
      return;
    }

    // Copie figée au moment de la transition (les dates deviennent des chaînes, comme en base).
    const state = JSON.parse(
      JSON.stringify({
        id: tracked.key,
        value: machineSnapshot.value,
        context: machineSnapshot.context,
        persistedSnapshot: tracked.actor.getPersistedSnapshot(),
        updatedAt: new Date().toISOString(),
      }),
    ) as StoredWorkflowState<ContextFrom<TMachine>>;

    // Sauvegarder, puis remettre les faits : qui relit l'état après un fait ne le trouve pas en retard sur lui.
    tracked.persisting = tracked.persisting
      .then(() => this.store.save(state))
      .catch((error) => this.logger.error(`Failed to persist workflow ${tracked.key}`, error))
      .then(() => this.announce(tracked.key, facts, snapshot));
  }

  /**
   * Remettre au workflow, dans l'ordre, les faits que sa machine a annoncés pendant une transition. Une
   * erreur du workflow est journalisée ; la machine n'en sait rien, et les faits suivants sont remis.
   */
  private async announce(
    key: string,
    facts: Array<EmittedFrom<TMachine>>,
    snapshot: SnapshotFrom<TMachine>,
  ): Promise<void> {
    const onAnnouncement = this.definition.onAnnouncement;
    if (!onAnnouncement) return;

    for (const fact of facts) {
      try {
        await onAnnouncement({ key, fact, snapshot });
      } catch (error) {
        this.logger.error(
          `Workflow ${key}: the announcement ${(fact as EventObject).type} could not be handled`,
          error,
        );
      }
    }
  }

  /**
   * Une instance dont la machine a atteint un état final a fini : plus rien ne la reprendra. Son état
   * stocké est effacé (le restaurer relancerait sa dernière étape), elle quitte la mémoire, et qui attendait
   * sa fin reçoit son dernier état. Une panne du stockage est journalisée sans remonter.
   */
  private async conclude(tracked: Tracked<TMachine>, snapshot: SnapshotFrom<TMachine>): Promise<void> {
    try {
      await this.store.delete(tracked.key);
    } catch (error) {
      this.logger.error(
        `Workflow ${tracked.key}: the state of the finished instance could not be deleted`,
        error,
      );
    }

    tracked.subscription?.unsubscribe();
    if (this.instances.get(tracked.key) === tracked) this.instances.delete(tracked.key);
    tracked.waiting.splice(0).forEach(({ resolve }) => resolve(snapshot));
  }

  /** L'instance s'arrête sans avoir fini : qui attendait sa fin l'apprend. */
  private abandon(tracked: Tracked<TMachine>, cause?: unknown): void {
    const waiting = tracked.waiting.splice(0);
    if (waiting.length === 0) return;

    const reason =
      cause instanceof Error
        ? cause
        : new Error(`Workflow ${this.name}: the instance ${tracked.key} stopped before it finished`);
    waiting.forEach(({ reject }) => reject(reason));
  }

  private isResting(snapshot: SnapshotFrom<TMachine>): boolean {
    return this.definition.isResting ? this.definition.isResting(snapshot) : hasNoRunningStep(snapshot);
  }

  private async release(key: string, tracked: Tracked<TMachine>): Promise<void> {
    // Une transition peut arriver pendant l'attente et allonger la file : on attend jusqu'à ce qu'elle n'ait
    // plus bougé, puis on arrête l'acteur sans rendre la main entre les deux.
    let chain: Promise<void>;
    do {
      chain = tracked.persisting;
      await chain;
    } while (chain !== tracked.persisting);
    tracked.subscription?.unsubscribe();
    tracked.actor.stop();
    if (this.instances.get(key) === tracked) this.instances.delete(key);
    this.abandon(tracked);
  }

  /** Un acteur de la machine, neuf ou repris d'un snapshot. */
  private createActor(snapshot?: Snapshot<unknown>): Actor<TMachine> {
    const options: ActorOptions<AnyStateMachine> = {
      ...(this.options.inspect ? { inspect: this.options.inspect } : {}),
      ...(snapshot ? { snapshot } : {}),
    };
    return createActor(this.definition.machine as AnyStateMachine, options) as Actor<TMachine>;
  }

  /** Une file par clé : chargement, création et libération ne se croisent jamais. */
  private withLock<T>(key: string, task: () => Promise<T>): Promise<T> {
    const previous = this.locks.get(key) ?? Promise.resolve();
    const run = previous.then(task, task);
    const settled = run.then(
      () => undefined,
      () => undefined,
    );

    this.locks.set(key, settled);
    void settled.then(() => {
      if (this.locks.get(key) === settled) this.locks.delete(key);
    });

    return run;
  }
}
