import type { BusEvent } from '@org/event-bus';

/**
 * Les événements de l'assistant (docs/adr/0010) : ce que le reste de l'application apprend d'un tour. Chacun
 * a son nom et sa charge, qui dit de qui et de quel objectif il parle. C'est `SendMessageToAIWorkflow` qui
 * les construit et les publie, d'après les faits que sa machine annonce ; qui les consomme lit ici ce qu'il
 * reçoit.
 *
 * Un événement ne dit pas s'il peut être montré à la personne : c'est à l'application qui le consomme d'en
 * décider, et de choisir ce qu'elle en montre.
 */

/** Le nom du workflow de l'assistant : pour son runtime, et le préfixe du nom de ses événements. */
export const AI_ASSISTANT_WORKFLOW = 'ai-assistant';

/** Le nom des événements de l'assistant : `<workflow>.<fait>`. */
export const AI_ASSISTANT_EVENTS = {
  turnSucceeded: `${AI_ASSISTANT_WORKFLOW}.turn.succeeded`,
  turnFailed: `${AI_ASSISTANT_WORKFLOW}.turn.failed`,
} as const;

/**
 * Akari a répondu, sa réponse est écrite. Un tour rejoué après un redémarrage est annoncé de nouveau, sous
 * un autre `id` mais avec le même `replyMessageId`.
 */
export type TurnSucceededEvent = BusEvent<
  typeof AI_ASSISTANT_EVENTS.turnSucceeded,
  {
    /** La personne du tour : celle qui a écrit à Akari. */
    userId: string;
    /** L'objectif de la conversation. */
    objectiveId: string;
    /** Le message d'Akari, dans la conversation. */
    replyMessageId: string;
  }
>;

/**
 * Une panne a arrêté le tour. Sa charge porte le message technique de la panne : elle ne sort pas du serveur.
 */
export type TurnFailedEvent = BusEvent<
  typeof AI_ASSISTANT_EVENTS.turnFailed,
  {
    /** La personne du tour : celle qui a écrit à Akari. */
    userId: string;
    /** L'objectif de la conversation. */
    objectiveId: string;
    /** Le code de la panne (`AI_PROVIDER_FAILURE`…). */
    code: string;
    /** L'étape du tour où elle a eu lieu. */
    step: string;
    /** Son message technique. */
    message: string;
    /** Quand elle a eu lieu (ISO 8601) : le `lastError.at` de l'état. */
    at: string;
  }
>;

export type AssistantEvent = TurnSucceededEvent | TurnFailedEvent;
