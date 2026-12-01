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

type CounterDependencies = {
  store: InMemoryWorkflowStateStore<Context>;
  /** Appelée chaque fois que le workflow bâtit son runtime. */
  onBuild?: () => void;
};

/** Un workflow écrit comme tous les autres : ses dépendances, son runtime, un geste. Ni constructeur ni champ. */
class CounterWorkflow extends ApplicationWorkflow<CounterMachine, CounterDependencies> {
  protected buildRuntime(): WorkflowRuntime<CounterMachine> {
    this.deps.onBuild?.();
    return new WorkflowRuntime({ name: 'counter', machine: counterMachine() }, this.deps.store, {
      idleTimeoutMs: 1000,
    });
  }

  async increment(key: string): Promise<number | undefined> {
    const instance = await this.runtime.obtain(key, { create: true });
    instance?.actor.send({ type: 'increment' });
    return instance?.actor.getSnapshot().context.count;
  }
}

/**
 * L'erreur à ne pas faire : bâtir le runtime avec un champ de la classe fille. Le constructeur de la classe
 * mère appelle `buildRuntime` avant que ce champ ne soit créé.
 */
class MachineInFieldWorkflow extends ApplicationWorkflow<CounterMachine, CounterDependencies> {
  private readonly machine = counterMachine();

  protected buildRuntime(): WorkflowRuntime<CounterMachine> {
    return new WorkflowRuntime({ name: 'machine-in-field', machine: this.machine }, this.deps.store);
  }
}

class StoreInFieldWorkflow extends ApplicationWorkflow<CounterMachine, CounterDependencies> {
  private readonly store = new InMemoryWorkflowStateStore<Context>();

  protected buildRuntime(): WorkflowRuntime<CounterMachine> {
    return new WorkflowRuntime({ name: 'store-in-field', machine: counterMachine() }, this.store);
  }
}

function createWorkflow() {
  const store = new InMemoryWorkflowStateStore<Context>();
  const onBuild = vi.fn();
  return { store, onBuild, workflow: new CounterWorkflow({ store, onBuild }) };
}

describe('ApplicationWorkflow', () => {
  it('bâtit son runtime dès sa construction, une seule fois', async () => {
    const { workflow, onBuild } = createWorkflow();
    expect(onBuild).toHaveBeenCalledTimes(1);

    await workflow.increment('k');
    await workflow.increment('k');
    await workflow.increment('autre');

    expect(onBuild).toHaveBeenCalledTimes(1);
    expect(workflow.activeInstanceCount).toBe(2);
  });

  it("dispose de son runtime avant tout geste : il n'a encore rien à libérer, à attendre ni à arrêter", async () => {
    const { workflow } = createWorkflow();

    expect(workflow.activeInstanceCount).toBe(0);
    await expect(workflow.evictIdle(Date.now() + 5000)).resolves.toEqual([]);
    await expect(workflow.idle()).resolves.toBeUndefined();
    await expect(workflow.shutdown()).resolves.toBeUndefined();
  });

  it('bâtit son runtime avec ses dépendances, et ses gestes passent par lui', async () => {
    const { workflow, store } = createWorkflow();

    await expect(workflow.increment('k')).resolves.toBe(1);
    await expect(workflow.increment('k')).resolves.toBe(2);

    await workflow.idle();
    await expect(store.findById('k')).resolves.toMatchObject({ context: { count: 2 } });
  });

  it("refuse dès la construction un runtime bâti avec un champ de la classe fille : il n'existe pas encore", () => {
    const store = new InMemoryWorkflowStateStore<Context>();

    // Sans ce refus, la panne n'apparaîtrait qu'à la première instance demandée.
    expect(() => new MachineInFieldWorkflow({ store })).toThrow(
      /Workflow machine-in-field: .*buildRuntime\(\)/,
    );
    expect(() => new StoreInFieldWorkflow({ store })).toThrow(/Workflow store-in-field: .*buildRuntime\(\)/);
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
