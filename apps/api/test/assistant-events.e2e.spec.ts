import { Logger } from '@nestjs/common';
import { AIProviderError } from '@org/ai';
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

  /** Le flux est ouvert et abonné au bus : son premier commentaire est arrivé. */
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

  it('ne montre à chacun que les événements publics de son objectif, jamais une panne', async () => {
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

    // Alice n'a reçu que la réponse à son objectif : ni les tours des autres, ni sa panne (interne).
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

  it("se désabonne du bus quand le client s'en va", async () => {
    const before = t.bus.subscriberCount;
    const stream = await open(alice);
    await opened(stream);
    expect(t.bus.subscriberCount).toBe(before + 1);

    await stream.close();

    await vi.waitFor(() => expect(t.bus.subscriberCount).toBe(before));
  });

  it("se termine à l'arrêt du serveur, qui n'attend pas que le client s'en aille", async () => {
    const stream = await open(alice);
    await opened(stream);

    closed = true;
    const startedAt = Date.now();
    await Promise.all([t.close(), stream.ended]);

    expect(Date.now() - startedAt).toBeLessThan(1_000);
  });

  it('est décrit dans le document OpenAPI', async () => {
    const document = (await t.http().get('/docs-json')).body;
    const route = document.paths['/v2/objectives/{objectiveId}/assistant/events'].get;

    expect(route.responses['200'].description).toContain('turn.succeeded');
    expect(route.responses['200'].description).not.toContain('state.changed');
    expect(Object.keys(route.responses)).toEqual(expect.arrayContaining(['200', '404']));
  });
});
