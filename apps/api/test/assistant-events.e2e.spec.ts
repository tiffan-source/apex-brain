import { Logger } from '@nestjs/common';
import { AIProviderError } from '@org/ai';
import { SendMessageToAIWorkflow } from '@org/ai-assistant';
import { EventPublisher } from '@org/event-bus';
import { AssistantEventStream } from '../src/assistant/assistant-event-stream';
import { workflowStateResponseSchema } from '../src/assistant/assistant.schemas';
import type { EventStream } from './support/event-stream';
import { openEventStream } from './support/event-stream';
import type { TestApp } from './support/test-app';
import { createTestApp } from './support/test-app';

type Person = ReturnType<TestApp['signIn']>;
type State = ReturnType<typeof workflowStateResponseSchema.parse>;

describe("Flux SSE de l'assistant (e2e)", () => {
  let t: TestApp;
  let base: string;
  let alice: Person;
  let mallory: Person;
  let objectiveId: string;
  let streams: EventStream[];
  let closed: boolean;

  const createObjective = async (who: Person, title = 'Courir un marathon') => {
    const created = await t
      .http()
      .post('/v2/objectives')
      .set('Authorization', who.authorization)
      .send({ title });
    expect(created.status).toBe(201);
    return created.body.id as string;
  };

  beforeEach(async () => {
    t = await createTestApp();
    await t.app.listen(0, '127.0.0.1');
    base = await t.app.getUrl();
    streams = [];
    closed = false;
    alice = t.signIn('alice@apex.test');
    mallory = t.signIn('mallory@apex.test');
    objectiveId = await createObjective(alice);
  });

  afterEach(async () => {
    for (const stream of streams) await stream.close();
    if (!closed) await t.close();
  });

  const open = async (who?: Person, id = objectiveId) => {
    const stream = await openEventStream(`${base}/v2/objectives/${id}/assistant/events`, who?.authorization);
    streams.push(stream);
    return stream;
  };

  /** Le flux est ouvert et reçoit ses notifications : son premier commentaire est arrivé. */
  const opened = (stream: EventStream) => vi.waitFor(() => expect(stream.comments).toContain('open'));

  const send = (message: string, who = alice, id = objectiveId) =>
    t
      .http()
      .post(`/v2/objectives/${id}/assistant/messages`)
      .set('Authorization', who.authorization)
      .send({ message });

  const read = async (who: Person, id = objectiveId): Promise<State> => {
    const response = await t
      .http()
      .get(`/v2/objectives/${id}/assistant`)
      .set('Authorization', who.authorization);
    expect(response.status).toBe(200);
    return workflowStateResponseSchema.parse(response.body);
  };

  /** Interroger l'état, comme un client, jusqu'à ce que le tour soit revenu au repos. */
  const turnEnded = (who: Person, id = objectiveId) =>
    vi.waitFor(async () => {
      const state = await read(who, id);
      expect(state.status).toBe('ready');
      return state;
    });

  it("annonce en direct la réponse d'Akari, et ne porte pas l'état", async () => {
    const stream = await open(alice);
    expect(stream.status).toBe(200);
    expect(stream.contentType).toContain('text/event-stream');
    await opened(stream);
    // Dès l'ouverture, sans événement : le délai avant de se reconnecter.
    expect(stream.retries).toEqual([3000]);
    expect(stream.messages).toEqual([]);

    t.ai.willRespond(t.ai.text('Bonjour !'));
    expect((await send('Salut')).status).toBe(202);

    const succeeded = await stream.waitFor(({ event }) => event === 'turn.succeeded');
    await t.settle();

    // L'état se lit à part ; il n'est pas en retard sur l'événement : la réponse annoncée y est.
    const state = await read(alice);
    expect(state).toMatchObject({ status: 'ready', activity: null, lastError: null });
    expect(state.lastRegisteredMessage?.sender).toBe('AI');
    expect(succeeded.id).toEqual(expect.any(String));
    expect(succeeded.data).toEqual({ replyMessageId: state.lastRegisteredMessage?.id });
    // Ni l'état, ni les étapes du tour ne passent par le flux.
    expect(stream.messages).toEqual([succeeded]);
  });

  it('ne montre à chacun que les réponses données sur son objectif, jamais une panne', async () => {
    const logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const malloryObjective = await createObjective(mallory, 'Objectif de Mallory');
    const otherObjective = await createObjective(alice, 'Un autre objectif');
    const aliceStream = await open(alice);
    const malloryStream = await open(mallory, malloryObjective);
    await opened(aliceStream);
    await opened(malloryStream);

    // Le tour de Mallory, celui d'un autre objectif d'Alice, puis une panne sur l'objectif suivi…
    t.ai.willRespond(t.ai.text('Pour Mallory.'));
    await send('Salut', mallory, malloryObjective);
    const forMallory = await malloryStream.waitFor(({ event }) => event === 'turn.succeeded');

    t.ai.willRespond(t.ai.text('Pour son autre objectif.'));
    await send('Salut', alice, otherObjective);
    expect((await turnEnded(alice, otherObjective)).lastRegisteredMessage?.sender).toBe('AI');

    t.ai.willRespond(new AIProviderError('clé secrète refusée'));
    await send('Bonjour');
    expect((await turnEnded(alice)).lastError).toMatchObject({ code: 'AI_PROVIDER_FAILURE' });

    // … puis, sur chaque flux, un tour réussi : tout ce qui devait arriver avant lui est arrivé.
    t.ai.willRespond(t.ai.text('Me revoilà.'));
    await send('Encore');
    const forAlice = await aliceStream.waitFor(({ event }) => event === 'turn.succeeded');
    const aliceState = await turnEnded(alice);

    t.ai.willRespond(t.ai.text('Encore pour Mallory.'));
    await send('Encore', mallory, malloryObjective);
    await vi.waitFor(() => expect(malloryStream.messages).toHaveLength(2));
    await t.settle();
    logged.mockRestore();

    // Alice n'a reçu que la réponse à son objectif : ni les tours des autres, ni sa panne.
    expect(aliceStream.messages).toEqual([forAlice]);
    expect(forAlice.data).toEqual({ replyMessageId: aliceState.lastRegisteredMessage?.id });
    expect(JSON.stringify(aliceStream.messages)).not.toContain('clé secrète refusée');
    // Mallory n'a reçu que ses deux réponses.
    expect(malloryStream.messages.map(({ event }) => event)).toEqual(['turn.succeeded', 'turn.succeeded']);
    expect(malloryStream.messages[0]).toEqual(forMallory);
    expect(malloryStream.messages[1].data).toEqual({
      replyMessageId: (await read(mallory, malloryObjective)).lastRegisteredMessage?.id,
    });
  });

  it("refuse en JSON, avant tout flux : sans jeton (401), pour l'objectif d'une autre personne (404)", async () => {
    const anonymous = await open();
    expect(anonymous.status).toBe(401);
    expect(anonymous.body).toMatchObject({ error: { code: 'UNAUTHENTICATED' } });

    const intruder = await open(mallory);
    expect(intruder.status).toBe(404);
    expect(intruder.body).toMatchObject({ error: { code: 'CONVERSATION_NOT_FOUND' } });
  });

  it("ne transmet pas aveuglément les événements de l'application : seulement ce qu'un handler choisit d'en montrer", async () => {
    const logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const stream = await open(alice);
    await opened(stream);
    const publisher = t.app.get(EventPublisher);

    // Deux événements qui nomment pourtant Alice et son objectif : une panne, avec son message technique,
    // et un événement qu'aucun handler ne destine aux clients.
    await publisher.publish({
      id: 'event-panne',
      type: 'ai-assistant.turn.failed',
      payload: {
        userId: alice.id,
        objectiveId,
        code: 'AI_PROVIDER_FAILURE',
        step: 'SendingPromptToAI',
        message: 'clé secrète refusée',
        at: '2026-12-14T10:00:00.000Z',
      },
    });
    await publisher.publish({
      id: 'event-interne',
      type: 'billing.invoice.paid',
      payload: { userId: alice.id, objectiveId, amount: 42 },
    });

    // … puis un tour réussi : tout ce qui devait arriver avant lui est arrivé.
    t.ai.willRespond(t.ai.text('Bonjour !'));
    await send('Salut');
    const succeeded = await stream.waitFor(({ event }) => event === 'turn.succeeded');
    logged.mockRestore();

    expect(stream.messages).toEqual([succeeded]);
    // De la charge de l'événement, le client ne reçoit que l'id de la réponse.
    expect(Object.keys(succeeded.data as object)).toEqual(['replyMessageId']);
  });

  it("ne garde rien d'un flux quand le client s'en va", async () => {
    const assistantStream = t.app.get(AssistantEventStream);
    expect(assistantStream.hasOpenStreams).toBe(false);

    const stream = await open(alice);
    await opened(stream);
    expect(assistantStream.hasOpenStreams).toBe(true);

    await stream.close();

    await vi.waitFor(() => expect(assistantStream.hasOpenStreams).toBe(false));
  });

  it("se termine à l'arrêt du serveur, qui n'attend pas que le client s'en aille", async () => {
    const stream = await open(alice);
    await opened(stream);

    closed = true;
    const startedAt = Date.now();
    await Promise.all([t.close(), stream.ended]);

    expect(Date.now() - startedAt).toBeLessThan(1_000);
  });

  it("traite encore, à l'arrêt du serveur, l'événement d'un tour qui s'achève : il est compté", async () => {
    // Le stockage ne répond plus : Akari répond, mais ni l'état du tour ni son événement ne sont encore
    // partis.
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const save = t.workflowStates.save.bind(t.workflowStates);
    vi.spyOn(t.workflowStates, 'save').mockImplementation(async (state) => {
      await gate;
      return save(state);
    });
    t.ai.willRespond(t.ai.text('Bonjour !'));
    expect((await send('Salut')).status).toBe(202);
    await vi.waitFor(() => expect(t.chat.db.messages.size).toBe(2));
    expect(t.akariJournal.usages.size).toBe(0);

    // L'arrêt en est au workflow, qui attend ses sauvegardes : le stockage répond de nouveau.
    const shutdown = vi.spyOn(t.app.get(SendMessageToAIWorkflow), 'shutdown');
    closed = true;
    const closing = t.close();
    await vi.waitFor(() => expect(shutdown).toHaveBeenCalled());
    release();
    await closing;

    // L'événement a été publié pendant l'arrêt : ses handlers étaient encore là pour le recevoir.
    const reply = [...t.chat.db.messages.values()].find(({ sender }) => sender === 'AI');
    expect([...t.akariJournal.usages.keys()]).toEqual([reply?.id]);
  });

  it('est décrit dans le document OpenAPI', async () => {
    const document = (await t.http().get('/docs-json')).body;
    const route = document.paths['/v2/objectives/{objectiveId}/assistant/events'].get;

    expect(route.responses['200'].description).toContain('turn.succeeded');
    expect(route.responses['200'].description).not.toContain('state.changed');
    expect(Object.keys(route.responses)).toEqual(expect.arrayContaining(['200', '404']));
  });
});
