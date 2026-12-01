import type { BusAudience } from '@org/event-bus';
import type { AssistantAnnouncement } from '../workflow/machine';

/**
 * Le catalogue des événements de l'assistant (docs/adr/0010) : leur nom dans le bus, à qui ils peuvent être
 * montrés, ce qu'ils portent. C'est `SendMessageToAIWorkflow` qui les publie, d'après les faits que sa
 * machine annonce ; les abonnés (l'API) lisent ici ce qu'ils reçoivent.
 */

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
export const AI_ASSISTANT_EVENT_AUDIENCES: Record<AssistantAnnouncement['type'], BusAudience> = {
  'turn.succeeded': 'public',
  'turn.failed': 'internal',
};
