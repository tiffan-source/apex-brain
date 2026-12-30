import type { BusEvent } from '@org/event-bus';

/**
 * Les événements de la collaboration à un objectif (docs/adr/0010, 0017) : l'issue d'une demande, que la requête
 * n'attend pas. `requestId` est celui que la route a rendu.
 */

/** Le nom du workflow : pour son runtime, et le préfixe du nom de ses événements. */
export const OBJECTIVE_COLLABORATION_WORKFLOW = 'objective-collaboration';

export const OBJECTIVE_COLLABORATION_EVENTS = {
  removeSucceeded: `${OBJECTIVE_COLLABORATION_WORKFLOW}.remove.succeeded`,
  removeFailed: `${OBJECTIVE_COLLABORATION_WORKFLOW}.remove.failed`,
} as const;

/** La demande de retrait dont un événement donne l'issue. */
type RemovalRequest = {
  requestId: string;
  /** La personne qui retire. */
  userId: string;
  objectiveId: string;
  /** La personne à retirer. */
  collaboratorId: string;
};

type FailureReason = {
  /** Le code d'un refus du métier, ou `UNKNOWN_ERROR` pour une panne. */
  code: string;
  /** Le message technique : il ne sort pas du serveur. */
  message: string;
};

/** La personne ne collabore plus à l'objectif : elle y est une étrangère. */
export type ObjectiveCollaborationRemoveSucceededEvent = BusEvent<
  typeof OBJECTIVE_COLLABORATION_EVENTS.removeSucceeded,
  RemovalRequest
>;

/** Le retrait n'a pas abouti : `COLLABORATOR_NOT_FOUND`, ou une panne, après laquelle on peut retirer de nouveau. */
export type ObjectiveCollaborationRemoveFailedEvent = BusEvent<
  typeof OBJECTIVE_COLLABORATION_EVENTS.removeFailed,
  RemovalRequest & FailureReason
>;

export type ObjectiveCollaborationEvent =
  ObjectiveCollaborationRemoveSucceededEvent | ObjectiveCollaborationRemoveFailedEvent;
