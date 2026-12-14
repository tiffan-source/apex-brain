import type { MessageEvent } from '@nestjs/common';
import type { SendMessageToAIWorkflow } from '@org/ai-assistant';
import { failure, success } from '@org/chore';
import type { Observable } from 'rxjs';
import { DomainFailureException } from '../http/api-error';
import type { AssistantNotification } from './assistant-event-stream';
import { AssistantEventStream } from './assistant-event-stream';

/** Le workflow, réduit à ce que le flux lui demande : cet objectif est-il à cette personne ? */
const workflowWhere = (owners: Record<string, string>) =>
  ({
    getState: async (objectiveId: string, userId: string) =>
      owners[objectiveId] === userId
        ? success({ objectiveId })
        : failure('CONVERSATION_NOT_FOUND', `No conversation found for reference ${objectiveId}`),
  }) as unknown as SendMessageToAIWorkflow;

const replied = (id: string): AssistantNotification => ({
  type: 'turn.succeeded',
  id,
  data: { replyMessageId: `message-${id}` },
});

/** Suivre un flux comme le fait la route SSE : ce qu'il émet, et s'il s'est terminé. */
const follow = (stream: Observable<MessageEvent>) => {
  const received: MessageEvent[] = [];
  let completed = false;
  const subscription = stream.subscribe({
    next: (message) => void received.push(message),
    complete: () => (completed = true),
  });
  return {
    received,
    /** Les événements reçus, sans les commentaires (ouverture, battement). */
    events: () => received.filter((message) => message.comment === undefined),
    isCompleted: () => completed,
    leave: () => subscription.unsubscribe(),
  };
};

describe('AssistantEventStream', () => {
  let stream: AssistantEventStream;

  beforeEach(() => {
    stream = new AssistantEventStream(workflowWhere({ o1: 'alice', o2: 'alice', m1: 'mallory' }));
  });

  it("donne d'abord le délai de reconnexion, puis les notifications adressées à cette personne pour cet objectif", async () => {
    const client = follow(await stream.open('o1', 'alice'));

    stream.notify({ userId: 'alice', objectiveId: 'o1' }, replied('1'));
    stream.notify({ userId: 'alice', objectiveId: 'o1' }, replied('2'));

    expect(client.received).toEqual([
      { comment: 'open', retry: 3000 },
      { type: 'turn.succeeded', id: '1', data: { replyMessageId: 'message-1' } },
      { type: 'turn.succeeded', id: '2', data: { replyMessageId: 'message-2' } },
    ]);
    client.leave();
  });

  it("ne remet pas la notification d'une autre personne, même adressée pour le même objectif", async () => {
    const client = follow(await stream.open('o1', 'alice'));

    stream.notify({ userId: 'mallory', objectiveId: 'o1' }, replied('1'));

    expect(client.events()).toEqual([]);
    client.leave();
  });

  it("ne remet pas la notification d'un autre objectif, même adressée à la même personne", async () => {
    const client = follow(await stream.open('o1', 'alice'));

    stream.notify({ userId: 'alice', objectiveId: 'o2' }, replied('1'));

    expect(client.events()).toEqual([]);
    client.leave();
  });

  it('remet à chaque flux ouvert les siennes, et à tous ceux de la même personne sur le même objectif', async () => {
    const phone = follow(await stream.open('o1', 'alice'));
    const laptop = follow(await stream.open('o1', 'alice'));
    const other = follow(await stream.open('o2', 'alice'));
    const mallory = follow(await stream.open('m1', 'mallory'));

    stream.notify({ userId: 'alice', objectiveId: 'o1' }, replied('1'));
    stream.notify({ userId: 'mallory', objectiveId: 'm1' }, replied('2'));

    expect(phone.events().map(({ id }) => id)).toEqual(['1']);
    expect(laptop.events().map(({ id }) => id)).toEqual(['1']);
    expect(other.events()).toEqual([]);
    expect(mallory.events().map(({ id }) => id)).toEqual(['2']);
    for (const client of [phone, laptop, other, mallory]) client.leave();
  });

  it("ne transmet au client que le nom, l'id et les données de la notification", async () => {
    const client = follow(await stream.open('o1', 'alice'));

    stream.notify({ userId: 'alice', objectiveId: 'o1' }, replied('1'));

    const [message] = client.events();
    expect(Object.keys(message).sort()).toEqual(['data', 'id', 'type']);
    expect(JSON.stringify(message)).not.toContain('alice');
    client.leave();
  });

  it("refuse d'ouvrir le flux de l'objectif d'une autre personne, avant tout flux", async () => {
    await expect(stream.open('o1', 'mallory')).rejects.toBeInstanceOf(DomainFailureException);
    await expect(stream.open('o1', 'mallory')).rejects.toMatchObject({
      failure: { code: 'CONVERSATION_NOT_FOUND' },
    });
    expect(stream.hasOpenStreams).toBe(false);
  });

  it("ne garde rien d'un flux que son client a quitté", async () => {
    const client = follow(await stream.open('o1', 'alice'));
    expect(stream.hasOpenStreams).toBe(true);

    client.leave();

    expect(stream.hasOpenStreams).toBe(false);
  });

  it("termine les flux ouverts à l'arrêt du serveur, et ceux qu'on ouvrirait encore", async () => {
    const client = follow(await stream.open('o1', 'alice'));

    stream.beforeApplicationShutdown();

    expect(client.isCompleted()).toBe(true);
    expect(stream.hasOpenStreams).toBe(false);

    const late = follow(await stream.open('o1', 'alice'));
    expect(late.isCompleted()).toBe(true);
    expect(late.received).toEqual([]);
  });

  it('envoie un commentaire régulier, pour que la connexion reste ouverte', async () => {
    vi.useFakeTimers();
    try {
      const client = follow(await stream.open('o1', 'alice'));

      await vi.advanceTimersByTimeAsync(50_000);

      expect(client.received).toEqual([
        { comment: 'open', retry: 3000 },
        { comment: 'ping' },
        { comment: 'ping' },
      ]);
      client.leave();
    } finally {
      vi.useRealTimers();
    }
  });
});
