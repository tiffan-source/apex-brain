import { assign, emit, fromPromise, setup } from 'xstate';
import { InMemoryWorkflowStateStore } from './memory/in-memory-workflow-state-store';
import { WorkflowAnnouncement, WorkflowDefinition } from './workflow-definition';
import {
  WorkflowInstanceFinishedError,
  WorkflowLogger,
  WorkflowRuntime,
  WorkflowRuntimeOptions,
} from './workflow-runtime';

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
  const machine = jobMachine(step);
  const store = new InMemoryWorkflowStateStore<JobContext>();
  /** Ce que le runtime a remis au workflow, dans l'ordre. */
  const announced: Array<WorkflowAnnouncement<JobMachine>> = [];
  const build = () =>
    new WorkflowRuntime<JobMachine>(
      {
        name: 'job',
        machine,
        onAnnouncement: (announcement) => void announced.push(announcement),
        ...definition,
      },
      store,
      { logger },
    );
  const runtime = build();

  /** Lancer l'instance de cette clé : elle reste dans son étape tant que le test ne la termine pas. */
  const start = async (key: string) => {
    const instance = await runtime.obtain(key, { create: true });
    instance?.actor.send({ type: 'start' });
    return instance;
  };

  /** Lancer l'instance de cette clé et la mener à son terme : elle a quitté la mémoire. */
  const finish = async (key: string) => {
    const instance = await start(key);
    step.finishAll();
    await vi.waitFor(() => expect(runtime.peek(key)).toBeUndefined());
    return instance;
  };

  /** `restart` : un autre processus sur le même stockage (un redémarrage du serveur). */
  return { runtime, restart: build, store, step, announced, start, finish };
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

  it("repart du dernier état stocké quand une erreur inattendue a arrêté l'acteur : il n'a pas fini pour autant", async () => {
    const { runtime, store } = createJobRuntime();
    const instance = await runtime.obtain('k', { create: true });
    await runtime.idle();

    instance?.actor.send({ type: 'crash' });
    expect(instance?.actor.getSnapshot().status).toBe('error');
    expect(logger.errors).toEqual([new Error('action en panne')]);

    // L'acteur arrêté n'est pas rendu, et rien n'a marqué son état comme final : l'instance reprend.
    const restored = await runtime.obtain('k', { create: false });
    expect(restored).not.toBe(instance);
    expect(restored?.actor.getSnapshot()).toMatchObject({ status: 'active', value: 'idle' });
    await runtime.shutdown();
    await expect(store.findById('k')).resolves.toMatchObject({
      value: 'idle',
      persistedSnapshot: { status: 'active' },
    });
  });

  describe('une machine qui atteint un état final', () => {
    it("sauvegarde son dernier snapshot, remet ses derniers faits, puis libère l'acteur : l'état final reste stocké", async () => {
      const { runtime, store, step, announced, start } = createJobRuntime();
      const instance = await start('k');
      await runtime.idle();
      // Tant qu'elle n'a pas fini, son état est gardé comme celui de toute instance.
      await expect(store.findById('k')).resolves.toMatchObject({
        value: 'working',
        persistedSnapshot: { status: 'active' },
      });

      step.finishAll();
      await vi.waitFor(() => expect(runtime.peek('k')).toBeUndefined());

      expect(announced.map(({ key, fact }) => ({ key, fact }))).toEqual([
        { key: 'k', fact: { type: 'finished', result: 42 } },
      ]);
      // La fin d'une instance n'efface pas sa trace : son état final, son contexte, son issue.
      await expect(store.findById('k')).resolves.toMatchObject({
        id: 'k',
        value: 'finished',
        context: { result: 42 },
        persistedSnapshot: { status: 'done', output: { result: 42 } },
      });
      expect(runtime.activeCount).toBe(0);
      expect(instance?.actor.getSnapshot().status).toBe('done');
      expect(logger.errors).toEqual([]);
    });

    it("finit dans l'ordre : les sauvegardes déjà parties, celle de l'état final, ses faits, puis la libération", async () => {
      const order: string[] = [];
      const { runtime, store, step, start } = createJobRuntime({
        onAnnouncement: async ({ key, fact }) => {
          // Qui relit l'état après le fait y trouve l'état final ; l'instance, elle, est encore là.
          const stored = await store.findById(key);
          order.push(
            `remise ${fact.type} (stocké : ${String(stored?.value)}, en mémoire : ${runtime.peek(key) !== undefined})`,
          );
        },
      });
      const save = store.save.bind(store);
      vi.spyOn(store, 'save').mockImplementation(async (state) => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        await save(state);
        order.push(`sauvegarde ${String(state.value)}`);
      });

      // La machine a fini avant même que sa première sauvegarde soit faite.
      await start('k');
      step.finishAll();
      await vi.waitFor(() => expect(runtime.peek('k')).toBeUndefined());

      expect(order).toEqual([
        'sauvegarde idle',
        'sauvegarde working',
        'sauvegarde finished',
        'remise finished (stocké : finished, en mémoire : true)',
      ]);
    });

    it("n'est jamais restaurée ni relancée, même après un redémarrage", async () => {
      const { runtime, restart, store, step, finish } = createJobRuntime();
      await finish('k');

      for (const host of [runtime, restart()]) {
        await expect(host.obtain('k', { create: false })).resolves.toBeNull();
        expect(host.activeCount).toBe(0);
      }

      // Sa dernière étape n'a tourné qu'une fois, et son état final n'a pas bougé.
      expect(step.started).toBe(1);
      await expect(store.findById('k')).resolves.toMatchObject({
        value: 'finished',
        context: { result: 42 },
      });
    });

    it('refuse de créer sous sa clé : ni nouvelle exécution, ni état final écrasé', async () => {
      const { runtime, restart, store, step, start, finish } = createJobRuntime();
      await finish('k');
      const saves = store.saves;

      for (const host of [runtime, restart()]) {
        await expect(host.obtain('k', { create: true })).rejects.toThrow(WorkflowInstanceFinishedError);
        await expect(host.obtain('k', { create: true })).rejects.toThrow(
          'Workflow job: the instance k has finished and is never started again',
        );
        expect(host.activeCount).toBe(0);
      }

      expect(step.started).toBe(1);
      expect(store.saves).toBe(saves);
      await expect(store.findById('k')).resolves.toMatchObject({
        value: 'finished',
        context: { result: 42 },
      });

      // Une nouvelle exécution est une nouvelle instance, sous sa propre clé.
      const next = await start('k-2');
      expect(next?.actor.getSnapshot().value).toBe('working');
      expect(step.started).toBe(2);
      await runtime.shutdown();
    });

    it("est tenue pour terminée dès qu'elle a fini, même si son état final est encore en route vers le stockage", async () => {
      const { runtime, store, step, start } = createJobRuntime();
      // Un stockage qui ne prend l'état final que quand le test le décide.
      let storeFinalState: (() => void) | undefined;
      const save = store.save.bind(store);
      vi.spyOn(store, 'save').mockImplementation(async (state) => {
        if (state.value === 'finished') await new Promise<void>((resolve) => (storeFinalState = resolve));
        return save(state);
      });

      const instance = await start('k');
      step.finishAll();
      await vi.waitFor(() => expect(storeFinalState).toBeDefined());

      // La machine a fini, mais le stockage tient encore l'état d'avant : celui qui relancerait l'étape.
      expect(instance?.actor.getSnapshot().status).toBe('done');
      await expect(store.findById('k')).resolves.toMatchObject({ value: 'working' });
      expect(runtime.peek('k')).toBeDefined();

      await expect(runtime.obtain('k', { create: false })).resolves.toBeNull();
      await expect(runtime.obtain('k', { create: true })).rejects.toThrow(WorkflowInstanceFinishedError);
      expect(step.started).toBe(1);

      storeFinalState?.();
      await vi.waitFor(() => expect(runtime.peek('k')).toBeUndefined());
      await expect(store.findById('k')).resolves.toMatchObject({ value: 'finished' });
      await expect(runtime.obtain('k', { create: false })).resolves.toBeNull();
      expect(step.started).toBe(1);
    });

    it("à l'arrêt du serveur, son état final en cours de sauvegarde est attendu, et ses derniers faits remis", async () => {
      const { runtime, store, step, announced, start } = createJobRuntime();
      // Un stockage qui ne répond que quand le test le décide.
      const waiting: Array<() => void> = [];
      const save = store.save.bind(store);
      vi.spyOn(store, 'save').mockImplementation(async (state) => {
        await new Promise<void>((resolve) => waiting.push(resolve));
        return save(state);
      });

      const instance = await start('k');
      step.finishAll();
      await vi.waitFor(() => expect(instance?.actor.getSnapshot().status).toBe('done'));

      // L'arrêt arrive alors que rien n'est encore stocké : il attend.
      let stopped = false;
      const stopping = runtime.shutdown().then(() => {
        stopped = true;
      });
      await new Promise((resolve) => setTimeout(resolve, 5));
      expect(stopped).toBe(false);
      await expect(store.findById('k')).resolves.toBeNull();

      while (!stopped) {
        waiting.splice(0).forEach((respond) => respond());
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
      await stopping;

      await expect(store.findById('k')).resolves.toMatchObject({
        value: 'finished',
        context: { result: 42 },
        persistedSnapshot: { status: 'done' },
      });
      expect(announced.map(({ fact }) => fact.type)).toEqual(['finished']);
      expect(runtime.activeCount).toBe(0);
      expect(logger.errors).toEqual([]);
    });

    it("reste en mémoire tant que son état final n'a pas pu être sauvegardé : rien ne restaure l'état d'avant, et la sauvegarde est retentée", async () => {
      const { runtime, store, step, announced, start } = createJobRuntime();
      // Le stockage refuse l'état final, et lui seul, tant que le test le décide.
      const failure = new Error('stockage injoignable');
      let down = true;
      const save = store.save.bind(store);
      vi.spyOn(store, 'save').mockImplementation(async (state) => {
        if (down && state.value === 'finished') throw failure;
        return save(state);
      });

      await start('k');
      step.finishAll();
      await vi.waitFor(() => expect(announced).toHaveLength(1));
      await runtime.idle();

      // Ses derniers faits sont remis quand même, comme après toute sauvegarde manquée.
      expect(announced.map(({ fact }) => fact.type)).toEqual(['finished']);
      expect(logger.errors).toEqual([failure]);
      // Le stockage tient encore l'état d'avant la fin. L'instance, terminée, reste en mémoire : tant
      // qu'elle y est, personne ne le restaure pour rejouer son étape.
      await expect(store.findById('k')).resolves.toMatchObject({ value: 'working' });
      expect(runtime.peek('k')).toBeDefined();
      await expect(runtime.obtain('k', { create: false })).resolves.toBeNull();
      await expect(runtime.obtain('k', { create: true })).rejects.toThrow(WorkflowInstanceFinishedError);
      expect(step.started).toBe(1);

      // Le stockage ne répond toujours pas : elle reste, quel que soit le délai d'inactivité.
      await expect(runtime.evictIdle(Date.now() + 24 * 60 * 60 * 1000)).resolves.toEqual([]);
      expect(runtime.peek('k')).toBeDefined();
      expect(logger.errors).toEqual([failure, failure]);

      // Il répond de nouveau : l'état final est sauvegardé, et l'instance quitte la mémoire.
      down = false;
      await expect(runtime.evictIdle()).resolves.toEqual(['k']);
      expect(runtime.peek('k')).toBeUndefined();
      await expect(store.findById('k')).resolves.toMatchObject({
        value: 'finished',
        context: { result: 42 },
        persistedSnapshot: { status: 'done' },
      });
      await expect(runtime.obtain('k', { create: false })).resolves.toBeNull();
      // Ni l'étape, ni la remise des faits n'ont été rejouées.
      expect(step.started).toBe(1);
      expect(announced).toHaveLength(1);
    });

    it("ne se libère pas au délai d'inactivité pendant qu'elle finit : l'éviction attend sa file, puis retente l'état final refusé", async () => {
      const { runtime, store, step, announced, start } = createJobRuntime();
      // Un stockage qui garde l'état final en suspens, puis le refuse, tant que le test le décide.
      const failure = new Error('stockage injoignable');
      let refuseFinalState: (() => void) | undefined;
      let down = true;
      const save = store.save.bind(store);
      vi.spyOn(store, 'save').mockImplementation(async (state) => {
        if (state.value !== 'finished' || !down) return save(state);
        if (refuseFinalState) throw failure;
        await new Promise<void>((_resolve, reject) => (refuseFinalState = () => reject(failure)));
      });

      await start('k');
      step.finishAll();
      await vi.waitFor(() => expect(refuseFinalState).toBeDefined());

      // L'éviction passe pendant la sauvegarde de l'état final, bien après le délai d'inactivité.
      let evicted: string[] | undefined;
      const evicting = runtime.evictIdle(Date.now() + 24 * 60 * 60 * 1000).then((keys) => (evicted = keys));
      await new Promise((resolve) => setTimeout(resolve, 5));
      expect(evicted).toBeUndefined();
      expect(runtime.peek('k')).toBeDefined();

      // Le stockage refuse l'état final : l'instance reste, et ses derniers faits sont remis quand même.
      refuseFinalState?.();
      await evicting;
      expect(evicted).toEqual([]);
      expect(runtime.peek('k')).toBeDefined();
      expect(announced.map(({ fact }) => fact.type)).toEqual(['finished']);
      await expect(store.findById('k')).resolves.toMatchObject({ value: 'working' });
      await expect(runtime.obtain('k', { create: false })).resolves.toBeNull();
      expect(step.started).toBe(1);

      down = false;
      await expect(runtime.evictIdle()).resolves.toEqual(['k']);
      await expect(store.findById('k')).resolves.toMatchObject({ value: 'finished' });
    });

    it("à l'arrêt du serveur, la sauvegarde d'un état final refusé est tentée une dernière fois", async () => {
      const { runtime, restart, store, step, announced, start } = createJobRuntime();
      const failure = new Error('stockage injoignable');
      let down = true;
      const save = store.save.bind(store);
      vi.spyOn(store, 'save').mockImplementation(async (state) => {
        if (down && state.value === 'finished') throw failure;
        return save(state);
      });

      await start('k');
      step.finishAll();
      await vi.waitFor(() => expect(announced).toHaveLength(1));
      await runtime.idle();
      await expect(store.findById('k')).resolves.toMatchObject({ value: 'working' });

      down = false;
      await runtime.shutdown();

      expect(runtime.activeCount).toBe(0);
      await expect(store.findById('k')).resolves.toMatchObject({ value: 'finished' });
      // Après le redémarrage, le stockage dit ce que la mémoire savait : rien n'est relancé.
      await expect(restart().obtain('k', { create: false })).resolves.toBeNull();
      expect(step.started).toBe(1);
      expect(logger.errors).toEqual([failure]);
    });

    it("s'oublie comme une autre, quand on le demande : son état final disparaît, et sa clé redevient libre", async () => {
      const { runtime, store, step, finish } = createJobRuntime();
      await finish('k');
      await expect(store.findById('k')).resolves.toMatchObject({ value: 'finished' });

      await runtime.forget('k');

      await expect(store.findById('k')).resolves.toBeNull();
      const again = await runtime.obtain('k', { create: true });
      expect(again?.actor.getSnapshot()).toMatchObject({ value: 'idle', context: { result: 0 } });
      expect(step.started).toBe(1);
      await runtime.shutdown();
    });

    it("s'oublie aussi pendant qu'elle finit : aucune écriture ne recrée son état après sa suppression", async () => {
      const { runtime, store, step, start } = createJobRuntime();
      let storeFinalState: (() => void) | undefined;
      const save = store.save.bind(store);
      vi.spyOn(store, 'save').mockImplementation(async (state) => {
        if (state.value === 'finished') await new Promise<void>((resolve) => (storeFinalState = resolve));
        return save(state);
      });

      await start('k');
      step.finishAll();
      await vi.waitFor(() => expect(storeFinalState).toBeDefined());

      const forgetting = runtime.forget('k');
      storeFinalState?.();
      await forgetting;

      expect(runtime.peek('k')).toBeUndefined();
      await expect(store.findById('k')).resolves.toBeNull();
      expect(logger.errors).toEqual([]);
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
