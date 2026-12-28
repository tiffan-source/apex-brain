import { assign, emit, fromPromise, setup } from 'xstate';
import { InMemoryWorkflowStateStore } from './memory/in-memory-workflow-state-store';
import { WorkflowAnnouncement, WorkflowDefinition } from './workflow-definition';
import { WorkflowLogger, WorkflowRuntime, WorkflowRuntimeOptions } from './workflow-runtime';

type Context = { done: number };

/** Une étape lente, que le test termine quand il veut. */
function slowStep() {
  const pending: Array<() => void> = [];
  const step = {
    started: 0,
    run: () => {
      step.started += 1;
      return new Promise<void>((resolve) => pending.push(resolve));
    },
    finishAll: () => pending.splice(0).forEach((resolve) => resolve()),
  };
  return step;
}

/** Une machine minimale : au repos, puis une étape invoquée, puis de nouveau au repos. */
function counterMachine(step: ReturnType<typeof slowStep>) {
  return setup({
    types: {
      context: {} as Context,
      events: {} as { type: 'start' },
      emitted: {} as { type: 'counted'; done: number } | { type: 'audited'; secret: string },
    },
    actors: {
      work: fromPromise<void>(() => step.run()),
    },
  }).createMachine({
    id: 'counter',
    initial: 'idle',
    context: { done: 0 },
    states: {
      idle: {
        on: { start: 'working' },
      },
      working: {
        invoke: {
          src: 'work',
          onDone: {
            target: 'idle',
            actions: [
              assign({ done: ({ context }) => context.done + 1 }),
              emit(({ context }) => ({ type: 'counted' as const, done: context.done })),
              emit({ type: 'audited' as const, secret: 'détail technique' }),
            ],
          },
        },
      },
    },
  });
}

type CounterMachine = ReturnType<typeof counterMachine>;

const logger: WorkflowLogger & { errors: unknown[] } = {
  errors: [],
  error(_message, error) {
    this.errors.push(error);
  },
  warn() {
    /* rien */
  },
};

function createRuntime(definition: Partial<WorkflowDefinition<CounterMachine>> = {}) {
  const step = slowStep();
  const machine = counterMachine(step);
  const store = new InMemoryWorkflowStateStore<Context>();
  /** Ce que le runtime a remis au workflow, dans l'ordre. */
  const announced: Array<WorkflowAnnouncement<CounterMachine>> = [];
  const build = (options: WorkflowRuntimeOptions = {}) =>
    new WorkflowRuntime<CounterMachine>(
      {
        name: 'counter',
        machine,
        onAnnouncement: (announcement) => void announced.push(announcement),
        ...definition,
      },
      store,
      { logger, ...options },
    );

  return { runtime: build(), restart: build, store, step, machine, announced };
}

describe('WorkflowRuntime', () => {
  beforeEach(() => {
    logger.errors.length = 0;
  });

  it("ne crée une instance que sur demande, et sauvegarde dès qu'elle existe", async () => {
    const { runtime, store } = createRuntime();

    await expect(runtime.obtain('k', { create: false })).resolves.toBeNull();
    expect(store.saves).toBe(0);

    const instance = await runtime.obtain('k', { create: true });
    expect(instance).toMatchObject({ key: 'k' });
    expect(runtime.activeCount).toBe(1);

    await runtime.shutdown();
    await expect(store.findById('k')).resolves.toMatchObject({ id: 'k', value: 'idle' });
    expect(runtime.activeCount).toBe(0);
  });

  it("relance après un redémarrage l'étape qui était en cours", async () => {
    const { runtime, restart, store, step } = createRuntime();
    const instance = await runtime.obtain('k', { create: true });

    instance?.actor.send({ type: 'start' });
    expect(step.started).toBe(1);
    await runtime.shutdown();
    await expect(store.findById('k')).resolves.toMatchObject({ value: 'working' });

    const restored = await restart().obtain('k', { create: false });
    expect(step.started).toBe(2);

    step.finishAll();
    await vi.waitFor(() => expect(restored?.actor.getSnapshot().value).toBe('idle'));
    expect(restored?.actor.getSnapshot().context.done).toBe(1);
  });

  it("rebâtit l'instance avec la définition quand l'état stocké n'a pas de snapshot XState", async () => {
    const withRecover = createRuntime({
      recover: (state) => withRecover.machine.resolveState({ value: 'idle', context: state.context }),
    });
    await withRecover.store.overwrite({ id: 'k', value: 'idle', context: { done: 7 } });

    const recovered = await withRecover.runtime.obtain('k', { create: false });
    expect(recovered?.actor.getSnapshot().context.done).toBe(7);

    // Sans `recover`, l'instance repart de l'état initial.
    const plain = createRuntime();
    await plain.store.overwrite({ id: 'k', value: 'idle', context: { done: 7 } });
    const fresh = await plain.runtime.obtain('k', { create: false });
    expect(fresh?.actor.getSnapshot().context.done).toBe(0);
  });

  it("rebâtit de même l'instance dont l'étape stockée n'existe plus dans la machine", async () => {
    const { machine, runtime, store } = createRuntime({
      recover: (state) => machine.resolveState({ value: 'idle', context: state.context }),
    });
    const persistedSnapshot = {
      ...(machine.resolveState({ value: 'idle', context: { done: 7 } }).toJSON() as object),
      value: 'disparue',
    };
    await store.overwrite({ id: 'k', value: 'disparue', context: { done: 7 }, persistedSnapshot });

    const recovered = await runtime.obtain('k', { create: false });

    expect(recovered?.actor.getSnapshot()).toMatchObject({ status: 'active', context: { done: 7 } });
  });

  it("libère la mémoire des instances au repos, jamais d'une instance en pleine étape", async () => {
    const { restart, step } = createRuntime();
    const runtime = restart({ idleTimeoutMs: 1000 });
    await runtime.obtain('resting', { create: true });
    const busy = await runtime.obtain('busy', { create: true });
    busy?.actor.send({ type: 'start' });

    await expect(runtime.evictIdle(Date.now())).resolves.toEqual([]);
    await expect(runtime.evictIdle(Date.now() + 5000)).resolves.toEqual(['resting']);
    expect(runtime.peek('busy')).toBeDefined();
    expect(runtime.peek('resting')).toBeUndefined();

    step.finishAll();
    await runtime.shutdown();
  });

  it("oublie une instance : plus d'acteur, plus d'état stocké", async () => {
    const { runtime, store } = createRuntime();
    await runtime.obtain('k', { create: true });

    await runtime.forget('k');

    expect(runtime.peek('k')).toBeUndefined();
    await expect(store.findById('k')).resolves.toBeNull();
  });

  it('remet au workflow les faits que la machine annonce, tels quels, avec leur état', async () => {
    const { runtime, step, announced } = createRuntime();
    const instance = await runtime.obtain('k', { create: true });

    instance?.actor.send({ type: 'start' });
    step.finishAll();
    await vi.waitFor(() => expect(instance?.actor.getSnapshot().value).toBe('idle'));
    await runtime.idle();

    // Ni enveloppe, ni nom de workflow : en faire des événements est l'affaire du workflow.
    expect(announced.map(({ key, fact }) => ({ key, fact }))).toEqual([
      { key: 'k', fact: { type: 'counted', done: 1 } },
      { key: 'k', fact: { type: 'audited', secret: 'détail technique' } },
    ]);
    // L'état qui les accompagne est celui que leur transition a produit.
    expect(announced.map(({ snapshot }) => [snapshot.value, snapshot.context])).toEqual([
      ['idle', { done: 1 }],
      ['idle', { done: 1 }],
    ]);
  });

  it("ne remet un fait qu'après avoir sauvegardé l'état qui l'a produit", async () => {
    const order: string[] = [];
    const { runtime, step, store } = createRuntime({
      onAnnouncement: ({ fact }) => void order.push(`remise ${fact.type}`),
    });
    const save = store.save.bind(store);
    vi.spyOn(store, 'save').mockImplementation(async (state) => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      await save(state);
      order.push(`sauvegarde ${String(state.value)} ${state.context.done}`);
    });

    const instance = await runtime.obtain('k', { create: true });
    instance?.actor.send({ type: 'start' });
    step.finishAll();
    await vi.waitFor(() => expect(instance?.actor.getSnapshot().value).toBe('idle'));
    await runtime.idle();

    expect(order).toEqual([
      'sauvegarde idle 0',
      'sauvegarde working 0',
      'sauvegarde idle 1',
      'remise counted',
      'remise audited',
    ]);
  });

  it("attend que le workflow ait traité un fait avant de lui remettre le suivant, et avant de s'arrêter", async () => {
    const order: string[] = [];
    const { runtime, step } = createRuntime({
      onAnnouncement: async ({ fact }) => {
        order.push(`début ${fact.type}`);
        await new Promise((resolve) => setTimeout(resolve, 5));
        order.push(`fin ${fact.type}`);
      },
    });

    const instance = await runtime.obtain('k', { create: true });
    instance?.actor.send({ type: 'start' });
    step.finishAll();
    await vi.waitFor(() => expect(instance?.actor.getSnapshot().value).toBe('idle'));
    await runtime.shutdown();

    expect(order).toEqual(['début counted', 'fin counted', 'début audited', 'fin audited']);
  });

  it('remet quand même les faits si la sauvegarde échoue, et ne laisse jamais une erreur du workflow atteindre la machine', async () => {
    const handled: string[] = [];
    const workflowFailure = new Error('bus injoignable');
    const { runtime, step, store } = createRuntime({
      onAnnouncement: async ({ fact }) => {
        handled.push(fact.type);
        throw workflowFailure;
      },
    });
    const saveFailure = new Error('stockage injoignable');
    vi.spyOn(store, 'save').mockRejectedValue(saveFailure);

    const instance = await runtime.obtain('k', { create: true });
    instance?.actor.send({ type: 'start' });
    step.finishAll();
    await vi.waitFor(() => expect(instance?.actor.getSnapshot().value).toBe('idle'));
    await runtime.idle();

    // Un fait dont la remise échoue n'empêche pas le suivant.
    expect(handled).toEqual(['counted', 'audited']);
    expect(instance?.actor.getSnapshot().status).toBe('active');
    expect(logger.errors).toEqual([saveFailure, saveFailure, saveFailure, workflowFailure, workflowFailure]);
  });

  it("attend aussi, à l'arrêt, la sauvegarde d'une transition arrivée pendant qu'il attendait", async () => {
    const { runtime, step, store, announced } = createRuntime();
    // Un stockage qui ne répond que quand le test le décide : rien ici ne dépend d'un délai.
    const waiting: Array<() => void> = [];
    const save = store.save.bind(store);
    vi.spyOn(store, 'save').mockImplementation(async (state) => {
      await new Promise<void>((resolve) => waiting.push(resolve));
      return save(state);
    });

    const instance = await runtime.obtain('k', { create: true });
    instance?.actor.send({ type: 'start' });

    // L'arrêt attend les sauvegardes parties ; l'étape s'achève pendant cette attente.
    let stopped = false;
    const stopping = runtime.shutdown().then(() => {
      stopped = true;
    });
    step.finishAll();
    await vi.waitFor(() => expect(instance?.actor.getSnapshot().value).toBe('idle'));

    // Le stockage répond, une sauvegarde après l'autre, tant que l'arrêt n'a pas rendu la main.
    while (!stopped) {
      waiting.splice(0).forEach((respond) => respond());
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    await stopping;

    await expect(store.findById('k')).resolves.toMatchObject({ value: 'idle', context: { done: 1 } });
    expect(announced.map(({ fact }) => fact.type)).toEqual(['counted', 'audited']);
  });

  it("laisse sans suite les faits d'un workflow qui n'en fait rien", async () => {
    const { runtime, step, store } = createRuntime({ onAnnouncement: undefined });
    const instance = await runtime.obtain('k', { create: true });

    instance?.actor.send({ type: 'start' });
    step.finishAll();
    await vi.waitFor(() => expect(instance?.actor.getSnapshot().value).toBe('idle'));
    await runtime.shutdown();

    await expect(store.findById('k')).resolves.toMatchObject({ value: 'idle', context: { done: 1 } });
    expect(logger.errors).toEqual([]);
  });
});

/** Une machine qui finit : une étape, puis un état final. */
function errandMachine(step: ReturnType<typeof slowStep>) {
  return setup({
    types: { context: {} as Context, emitted: {} as { type: 'arrived' } },
    actors: { work: fromPromise<void>(() => step.run()) },
  }).createMachine({
    id: 'errand',
    initial: 'working',
    context: { done: 0 },
    states: {
      working: {
        invoke: {
          src: 'work',
          onDone: { target: 'arrived', actions: assign({ done: ({ context }) => context.done + 1 }) },
        },
      },
      arrived: { type: 'final', entry: emit({ type: 'arrived' as const }) },
    },
  });
}

describe('WorkflowRuntime : une machine qui atteint un état final', () => {
  const start = async () => {
    const step = slowStep();
    const store = new InMemoryWorkflowStateStore<Context>();
    /** L'état stocké au moment où chaque fait est remis. */
    const announced: Array<{ fact: string; stored: unknown }> = [];
    const build = () =>
      new WorkflowRuntime(
        {
          name: 'errand',
          machine: errandMachine(step),
          onAnnouncement: async ({ key, fact }) =>
            void announced.push({ fact: fact.type, stored: (await store.findById(key))?.value }),
        },
        store,
        { logger },
      );
    const runtime = build();
    await runtime.obtain('k', { create: true });
    return { runtime, build, step, store, announced };
  };

  it('sauvegarde son état final, remet ses faits, puis libère sa mémoire', async () => {
    const { runtime, step, store, announced } = await start();

    step.finishAll();
    await vi.waitFor(() => expect(runtime.activeCount).toBe(0));

    expect(announced).toEqual([{ fact: 'arrived', stored: 'arrived' }]);
    await expect(store.findById('k')).resolves.toMatchObject({ value: 'arrived', context: { done: 1 } });
  });

  it('ne la rend ni ne la relance, même après un redémarrage, jusqu’à ce qu’on l’oublie', async () => {
    const { runtime, build, step } = await start();
    step.finishAll();
    await vi.waitFor(() => expect(runtime.activeCount).toBe(0));

    for (const host of [runtime, build()]) {
      await expect(host.obtain('k', { create: false })).resolves.toBeNull();
      await expect(host.obtain('k', { create: true })).rejects.toThrow('has finished');
    }
    expect(step.started).toBe(1);

    await runtime.forget('k');
    await expect(runtime.obtain('k', { create: true })).resolves.toMatchObject({ key: 'k' });
    expect(step.started).toBe(2);
  });

  it('la tient pour finie pendant que son état final part vers le stockage', async () => {
    const { runtime, step, store } = await start();
    await runtime.idle();
    let respond: () => void = () => undefined;
    const save = store.save.bind(store);
    vi.spyOn(store, 'save').mockImplementation(async (state) => {
      await new Promise<void>((resolve) => (respond = resolve));
      return save(state);
    });

    step.finishAll();
    await vi.waitFor(() => expect(store.save).toHaveBeenCalled());

    await expect(runtime.obtain('k', { create: false })).resolves.toBeNull();
    expect(step.started).toBe(1);
    respond();
    await vi.waitFor(() => expect(runtime.activeCount).toBe(0));
  });
});
