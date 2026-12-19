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

type JobContext = { result: number };

/** Une machine qui finit : au repos, une étape invoquée, puis un état final. */
function jobMachine(step: ReturnType<typeof slowStep>) {
  return setup({
    types: {
      context: {} as JobContext,
      events: {} as { type: 'start' } | { type: 'crash' },
      emitted: {} as { type: 'finished'; result: number },
    },
    actors: {
      work: fromPromise<void>(() => step.run()),
    },
  }).createMachine({
    id: 'job',
    initial: 'idle',
    context: { result: 0 },
    states: {
      idle: {
        on: {
          start: 'working',
          crash: {
            actions: () => {
              throw new Error('action en panne');
            },
          },
        },
      },
      working: {
        invoke: {
          src: 'work',
          onDone: {
            target: 'finished',
            actions: [
              assign({ result: 42 }),
              emit(({ context }) => ({ type: 'finished' as const, result: context.result })),
            ],
          },
        },
      },
      finished: { type: 'final' },
    },
    output: ({ context }) => ({ result: context.result }),
  });
}

type JobMachine = ReturnType<typeof jobMachine>;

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

function createJobRuntime(definition: Partial<WorkflowDefinition<JobMachine>> = {}) {
  const step = slowStep();
  const store = new InMemoryWorkflowStateStore<JobContext>();
  /** Ce que le runtime a remis au workflow, dans l'ordre. */
  const announced: Array<WorkflowAnnouncement<JobMachine>> = [];
  const runtime = new WorkflowRuntime<JobMachine>(
    {
      name: 'job',
      machine: jobMachine(step),
      onAnnouncement: (announcement) => void announced.push(announcement),
      ...definition,
    },
    store,
    { logger },
  );

  /** Lancer l'instance de cette clé : elle reste dans son étape tant que le test ne la termine pas. */
  const start = async (key: string) => {
    const instance = await runtime.obtain(key, { create: true });
    instance?.actor.send({ type: 'start' });
    return instance;
  };

  return { runtime, store, step, announced, start };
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

  describe('un workflow qui finit', () => {
    it('une instance dont la machine atteint un état final a fini : ses derniers faits sont remis, son état stocké est effacé, elle quitte la mémoire', async () => {
      const { runtime, store, step, announced, start } = createJobRuntime();
      await start('k');
      await runtime.idle();
      // Tant qu'elle n'a pas fini, son état est gardé comme celui de toute instance.
      await expect(store.findById('k')).resolves.toMatchObject({ value: 'working' });

      step.finishAll();
      await vi.waitFor(() => expect(runtime.peek('k')).toBeUndefined());

      expect(announced.map(({ key, fact }) => ({ key, fact }))).toEqual([
        { key: 'k', fact: { type: 'finished', result: 42 } },
      ]);
      await expect(store.findById('k')).resolves.toBeNull();
      expect(runtime.activeCount).toBe(0);
      expect(logger.errors).toEqual([]);
    });

    it('qui a lancé une instance peut attendre sa fin : il reçoit son dernier état, une fois ses faits remis et son état effacé', async () => {
      const order: string[] = [];
      const { runtime, store, step, start } = createJobRuntime({
        onAnnouncement: ({ fact }) => void order.push(`remise ${fact.type}`),
      });
      const remove = store.delete.bind(store);
      vi.spyOn(store, 'delete').mockImplementation(async (id) => {
        await remove(id);
        order.push('effacement');
      });

      await start('k');
      const done = runtime.whenDone('k').then((snapshot) => {
        order.push('fin');
        return snapshot;
      });
      step.finishAll();

      await expect(done).resolves.toMatchObject({
        status: 'done',
        value: 'finished',
        context: { result: 42 },
        output: { result: 42 },
      });
      expect(order).toEqual(['remise finished', 'effacement', 'fin']);
      expect(runtime.peek('k')).toBeUndefined();
    });

    it("plusieurs peuvent attendre la même fin, tant que le runtime n'a pas conclu", async () => {
      const { runtime, store, step, start } = createJobRuntime();
      // Un stockage qui n'efface que quand le test le décide.
      let erase: () => void = () => undefined;
      vi.spyOn(store, 'delete').mockImplementation(() => new Promise<void>((resolve) => (erase = resolve)));

      const instance = await start('k');
      const first = runtime.whenDone('k');
      step.finishAll();
      await vi.waitFor(() => expect(instance?.actor.getSnapshot().status).toBe('done'));
      // La machine a fini, l'effacement de son état est en cours : l'instance est encore là.
      const second = runtime.whenDone('k');
      erase();

      await expect(Promise.all([first, second])).resolves.toMatchObject([
        { output: { result: 42 } },
        { output: { result: 42 } },
      ]);
    });

    it("la clé d'une instance qui a fini repart de zéro : sa dernière étape n'est jamais rejouée", async () => {
      const { runtime, step, start } = createJobRuntime();
      await start('k');
      const done = runtime.whenDone('k');
      step.finishAll();
      await done;

      await expect(runtime.obtain('k', { create: false })).resolves.toBeNull();
      const again = await runtime.obtain('k', { create: true });

      expect(again?.actor.getSnapshot()).toMatchObject({ value: 'idle', context: { result: 0 } });
      expect(step.started).toBe(1);
      await runtime.shutdown();
    });

    it("l'attente échoue si l'instance s'arrête avant d'avoir fini : arrêt du serveur, oubli", async () => {
      const stopped = createJobRuntime();
      await stopped.start('k');
      const afterShutdown = expect(stopped.runtime.whenDone('k')).rejects.toThrow(
        'Workflow job: the instance k stopped before it finished',
      );
      await stopped.runtime.shutdown();
      await afterShutdown;

      const forgotten = createJobRuntime();
      await forgotten.start('k');
      const afterForget = expect(forgotten.runtime.whenDone('k')).rejects.toThrow(
        'Workflow job: the instance k stopped before it finished',
      );
      await forgotten.runtime.forget('k');
      await afterForget;
    });

    it("l'attente échoue avec l'erreur inattendue qui arrête l'acteur, et tout de suite si aucune instance n'est en mémoire", async () => {
      const { runtime } = createJobRuntime();

      await expect(runtime.whenDone('absente')).rejects.toThrow(
        'Workflow job: no instance absente in memory to wait for',
      );

      const instance = await runtime.obtain('k', { create: true });
      const crashed = expect(runtime.whenDone('k')).rejects.toThrow('action en panne');
      instance?.actor.send({ type: 'crash' });
      await crashed;

      expect(logger.errors).toEqual([new Error('action en panne')]);
      await runtime.shutdown();
    });

    it("une panne du stockage à l'effacement est journalisée : l'instance a fini quand même", async () => {
      const { runtime, store, step, start } = createJobRuntime();
      const failure = new Error('stockage injoignable');
      vi.spyOn(store, 'delete').mockRejectedValue(failure);

      await start('k');
      const done = runtime.whenDone('k');
      step.finishAll();

      await expect(done).resolves.toMatchObject({ output: { result: 42 } });
      expect(runtime.peek('k')).toBeUndefined();
      expect(logger.errors).toEqual([failure]);
    });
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
