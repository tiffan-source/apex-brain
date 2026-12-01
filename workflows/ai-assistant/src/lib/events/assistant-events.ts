import type { BusAudience, BusEvent, EventBus } from '@org/event-bus';
import type { WorkflowAnnouncement } from '@org/workflow-runtime';
import type { AssistantAnnouncement, ConversationMachine } from '../workflow/machine';

/** Le nom du workflow de l'assistant : pour le runtime, et la source de ses événements dans le bus. */
export const AI_ASSISTANT_WORKFLOW = 'ai-assistant';

/** Les événements de l'assistant dans le bus : ce que le reste de l'application apprend d'un tour. */
export const AI_ASSISTANT_EVENTS = {
  /** Akari a répondu, sa réponse est écrite. Public : `{ replyMessageId }`. */
  turnSucceeded: `${AI_ASSISTANT_WORKFLOW}.turn.succeeded`,
  /** Une panne a arrêté le tour. Interne : il porte le message technique, `{ code, step, message, at }`. */
  turnFailed: `${AI_ASSISTANT_WORKFLOW}.turn.failed`,
} as const;

/** La charge d'un événement de l'assistant, d'après le fait que sa machine annonce. */
export type AssistantEventPayload<TType extends AssistantAnnouncement['type']> = Omit<
  Extract<AssistantAnnouncement, { type: TType }>,
  'type'
>;

/**
 * À qui chaque événement peut être montré : `public`, au client de la personne ; `internal`, au serveur
 * seul (une panne porte un message technique). Un fait ajouté à la machine doit choisir ici.
 */
const AUDIENCES: Record<AssistantAnnouncement['type'], BusAudience> = {
  'turn.succeeded': 'public',
  'turn.failed': 'internal',
};

export type AssistantEventsDependencies = {
  /** Le bus où l'assistant publie ses événements. */
  bus: EventBus;
  /** L'id d'un événement. Défaut : un UUID. */
  newEventId?: () => string;
  /** L'horloge des événements, remplaçable dans les tests. */
  now?: () => Date;
};

/**
 * Les événements applicatifs de l'assistant (docs/adr/0010).
 *
 * La machine annonce des faits (`emit`) sans savoir qui écoute, et le runtime les remet au workflow tels
 * quels, une fois leur état sauvegardé. C'est ici que le workflow en fait les événements de l'application :
 * il leur donne leur nom, la personne à qui appartient le tour (elle est dans le contexte de sa machine),
 * leur audience, et les publie dans le bus. Ni la machine ni le runtime ne connaissent le bus.
 */
export class AssistantEventPublisher {
  private readonly bus: EventBus;
  private readonly newEventId: () => string;
  private readonly now: () => Date;

  constructor(deps: AssistantEventsDependencies) {
    this.bus = deps.bus;
    this.newEventId = deps.newEventId ?? (() => crypto.randomUUID());
    this.now = deps.now ?? (() => new Date());
  }

  /** Publier l'événement d'un fait que la machine vient d'annoncer. */
  publish(announcement: WorkflowAnnouncement<ConversationMachine>): Promise<void> {
    return this.bus.publish(this.toEvent(announcement));
  }

  /** Le fait d'une instance, traduit en événement du bus. */
  toEvent({ key, fact, snapshot }: WorkflowAnnouncement<ConversationMachine>): BusEvent {
    const { type, ...payload } = fact;

    return {
      id: this.newEventId(),
      type: `${AI_ASSISTANT_WORKFLOW}.${type}`,
      source: AI_ASSISTANT_WORKFLOW,
      key,
      ownerId: snapshot.context.userId,
      audience: AUDIENCES[type],
      occurredAt: this.now().toISOString(),
      payload,
    };
  }
}
