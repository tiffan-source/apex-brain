import { assign, setup } from 'xstate';
import { ApplicationWorkflow } from './application-workflow';
import { InMemoryWorkflowStateStore } from './memory/in-memory-workflow-state-store';
import { WorkflowRuntime } from './workflow-runtime';

type Context = { count: number };

/** Une machine minimale : elle compte, et n'a jamais d'étape en cours. */
function counterMachine() {
  return setup({
    types: { context: {} as Context, events: {} as { type: 'increment' } },
  }).createMachine({
    id: 'counter',
    initial: 'counting',
    context: { count: 0 },
    states: {
      counting: {
        on: { increment: { actions: assign({ count: ({ context }) => context.count + 1 }) } },
      },
    },
  });
}

type CounterMachine = ReturnType<typeof counterMachine>;

/** Un workflow écrit comme tous les autres : ses dépendances, son runtime, un geste. */
class CounterWorkflow extends ApplicationWorkflow<CounterMachine> {
  /** Combien de fois la classe mère a demandé le runtime. */
  builds = 0;

  // Un champ de la classe fille : il n'existe qu'une fois son constructeur passé.
  private readonly machine = counterMachine();

  constructor(private readonly store: InMemoryWorkflowStateStore<Context>) {
    super();
  }

  protected buildRuntime(): WorkflowRuntime<CounterMachine> {
    this.builds += 1;
    return new WorkflowRuntime({ name: 'counter', machine: this.machine }, this.store, {
      idleTimeoutMs: 1000,
    });
  }

  async increment(key: string): Promise<number | undefined> {
    const instance = await this.runtime.obtain(key, { create: true });
    instance?.actor.send({ type: 'increment' });
    return instance?.actor.getSnapshot().context.count;
  }
}

function createWorkflow() {
  const store = new InMemoryWorkflowStateStore<Context>();
  return { store, workflow: new CounterWorkflow(store) };
}

describe('ApplicationWorkflow', () => {
  it("ne bâtit son runtime qu'au premier besoin, et une seule fois", async () => {
    const { workflow } = createWorkflow();
    expect(workflow.builds).toBe(0);

    await workflow.increment('k');
    await workflow.increment('k');
    await workflow.increment('autre');

    expect(workflow.builds).toBe(1);
    expect(workflow.activeInstanceCount).toBe(2);
  });

  it('bâtit son runtime avec les champs de la classe fille : elle est entièrement construite', async () => {
    const { workflow } = createWorkflow();

    // `buildRuntime` lit `this.machine` et `this.store` : absents, l'instance ne pourrait pas compter.
    await expect(workflow.increment('k')).resolves.toBe(1);
    await expect(workflow.increment('k')).resolves.toBe(2);
  });

  it("n'a rien à libérer, à attendre ni à arrêter tant que rien ne lui a été demandé", async () => {
    const { workflow } = createWorkflow();

    expect(workflow.activeInstanceCount).toBe(0);
    await expect(workflow.evictIdle(Date.now() + 5000)).resolves.toEqual([]);
    await expect(workflow.idle()).resolves.toBeUndefined();
    await expect(workflow.shutdown()).resolves.toBeUndefined();

    // Le cycle de vie seul ne bâtit pas de runtime.
    expect(workflow.builds).toBe(0);
  });

  it('libère la mémoire de ses instances au repos, qui restent stockées', async () => {
    const { workflow, store } = createWorkflow();
    await workflow.increment('k');

    await expect(workflow.evictIdle(Date.now())).resolves.toEqual([]);
    await expect(workflow.evictIdle(Date.now() + 5000)).resolves.toEqual(['k']);

    expect(workflow.activeInstanceCount).toBe(0);
    await expect(store.findById('k')).resolves.toMatchObject({ context: { count: 1 } });
    // Le prochain geste la restaure.
    await expect(workflow.increment('k')).resolves.toBe(2);
  });

  it('attend ses sauvegardes : `idle` les laisse en mémoire, `shutdown` arrête tout', async () => {
    const { workflow, store } = createWorkflow();
    const save = store.save.bind(store);
    vi.spyOn(store, 'save').mockImplementation(async (state) => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      return save(state);
    });

    await workflow.increment('k');
    await expect(store.findById('k')).resolves.toBeNull();

    await workflow.idle();
    await expect(store.findById('k')).resolves.toMatchObject({ context: { count: 1 } });
    expect(workflow.activeInstanceCount).toBe(1);

    await workflow.increment('k');
    await workflow.shutdown();
    await expect(store.findById('k')).resolves.toMatchObject({ context: { count: 2 } });
    expect(workflow.activeInstanceCount).toBe(0);
  });
});
