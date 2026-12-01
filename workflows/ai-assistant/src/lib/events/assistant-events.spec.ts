import { BusEvent, EventBusClosedError, InMemoryEventBus } from '@org/event-bus';
import type { WorkflowAnnouncement } from '@org/workflow-runtime';
import { WORKFLOW_READY_FOR_NEW_MESSAGE } from '../model/workflow.model';
import { createWorkflowHarness } from '../testing/workflow.harness';
import {
  AssistantAnnouncement,
  ConversationMachine,
  getMachine,
  initialWorkflowContext,
} from '../workflow/machine';
import { AssistantEventPublisher } from './assistant-events';

/** Un fait tel que le runtime le remet au workflow : la clé de l'instance, le fait, l'état de sa transition. */
function announce(fact: AssistantAnnouncement, userId = 'alice'): WorkflowAnnouncement<ConversationMachine> {
  const snapshot = getMachine(createWorkflowHarness().deps).resolveState({
    value: WORKFLOW_READY_FOR_NEW_MESSAGE,
    context: { ...initialWorkflowContext(), userId, objectiveId: 'o1' },
  });

  return { key: 'o1', fact, snapshot };
}

function createPublisher() {
  const bus = new InMemoryEventBus();
  const published: BusEvent[] = [];
  bus.subscribe('*', (event) => void published.push(event));
  let ids = 0;
  const publisher = new AssistantEventPublisher({
    bus,
    newEventId: () => `event-${++ids}`,
    now: () => new Date('2026-12-01T10:00:00.000Z'),
  });

  return { bus, published, publisher };
}

describe('AssistantEventPublisher', () => {
  it("fait d'un tour réussi un événement public, au nom de la personne du tour", async () => {
    const { bus, published, publisher } = createPublisher();

    await publisher.publish(announce({ type: 'turn.succeeded', replyMessageId: 'message-2' }));
    await bus.idle();

    expect(published).toEqual([
      {
        id: 'event-1',
        type: 'ai-assistant.turn.succeeded',
        source: 'ai-assistant',
        key: 'o1',
        ownerId: 'alice',
        audience: 'public',
        occurredAt: '2026-12-01T10:00:00.000Z',
        payload: { replyMessageId: 'message-2' },
      },
    ]);
  });

  it("fait d'une panne un événement interne : son message technique ne sort pas du serveur", async () => {
    const { bus, published, publisher } = createPublisher();
    const failure = {
      code: 'AI_PROVIDER_FAILURE',
      step: 'SendingPromptToAI',
      message: 'clé secrète refusée',
      at: '2026-12-01T09:59:59.000Z',
    };

    await publisher.publish(announce({ type: 'turn.failed', ...failure }, 'mallory'));
    await bus.idle();

    expect(published).toEqual([
      {
        id: 'event-1',
        type: 'ai-assistant.turn.failed',
        source: 'ai-assistant',
        key: 'o1',
        ownerId: 'mallory',
        audience: 'internal',
        occurredAt: '2026-12-01T10:00:00.000Z',
        payload: failure,
      },
    ]);
  });

  it('laisse remonter une panne du bus à qui lui remet le fait (le runtime, qui la journalise)', async () => {
    const { bus, publisher } = createPublisher();
    await bus.close();

    await expect(
      publisher.publish(announce({ type: 'turn.succeeded', replyMessageId: 'message-2' })),
    ).rejects.toBeInstanceOf(EventBusClosedError);
  });
});
