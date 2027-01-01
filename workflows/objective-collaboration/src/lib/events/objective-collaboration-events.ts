import type { BusEvent } from '@org/event-bus';
import type { CollaboratorRight } from '../workflow/actors.protocols';

/**
 * Les événements de la collaboration à un objectif (docs/adr/0010, 0017) : l'issue d'une demande, que la requête
 * n'attend pas. `requestId` est celui que la route a rendu.
 */

/** Le nom du workflow : pour son runtime, et le préfixe du nom de ses événements. */
export const OBJECTIVE_COLLABORATION_WORKFLOW = 'objective-collaboration';

export const OBJECTIVE_COLLABORATION_EVENTS = {
  removeSucceeded: `${OBJECTIVE_COLLABORATION_WORKFLOW}.remove.succeeded`,
  removeFailed: `${OBJECTIVE_COLLABORATION_WORKFLOW}.remove.failed`,
  leaveSucceeded: `${OBJECTIVE_COLLABORATION_WORKFLOW}.leave.succeeded`,
  leaveFailed: `${OBJECTIVE_COLLABORATION_WORKFLOW}.leave.failed`,
  changeRightSucceeded: `${OBJECTIVE_COLLABORATION_WORKFLOW}.change-right.succeeded`,
  changeRightFailed: `${OBJECTIVE_COLLABORATION_WORKFLOW}.change-right.failed`,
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

/** La demande de départ dont un événement donne l'issue. */
type LeaveRequest = {
  requestId: string;
  /** La personne qui quitte. */
  userId: string;
  objectiveId: string;
};

/** La demande de changement de droit dont un événement donne l'issue. */
type RightChangeRequest = {
  requestId: string;
  /** La personne qui change le droit. */
  userId: string;
  objectiveId: string;
  collaboratorId: string;
  /** Le droit demandé. */
  right: CollaboratorRight;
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

/** La personne a quitté l'objectif : elle y est une étrangère. */
export type ObjectiveCollaborationLeaveSucceededEvent = BusEvent<
  typeof OBJECTIVE_COLLABORATION_EVENTS.leaveSucceeded,
  LeaveRequest
>;

/**
 * La personne n'a pas quitté l'objectif : `OWNER_CANNOT_LEAVE` (il est à elle), `COLLABORATOR_NOT_FOUND` (elle n'y
 * collabore plus), ou une panne, après laquelle elle peut quitter de nouveau.
 */
export type ObjectiveCollaborationLeaveFailedEvent = BusEvent<
  typeof OBJECTIVE_COLLABORATION_EVENTS.leaveFailed,
  LeaveRequest & FailureReason
>;

/** Le collaborateur a ce droit, qu'il vienne de le recevoir ou qu'il l'ait déjà eu. */
export type ObjectiveCollaborationChangeRightSucceededEvent = BusEvent<
  typeof OBJECTIVE_COLLABORATION_EVENTS.changeRightSucceeded,
  RightChangeRequest
>;

/** Le droit n'a pas changé : `COLLABORATOR_NOT_FOUND`, ou une panne, après laquelle on peut recommencer. */
export type ObjectiveCollaborationChangeRightFailedEvent = BusEvent<
  typeof OBJECTIVE_COLLABORATION_EVENTS.changeRightFailed,
  RightChangeRequest & FailureReason
>;

export type ObjectiveCollaborationEvent =
  | ObjectiveCollaborationRemoveSucceededEvent
  | ObjectiveCollaborationRemoveFailedEvent
  | ObjectiveCollaborationLeaveSucceededEvent
  | ObjectiveCollaborationLeaveFailedEvent
  | ObjectiveCollaborationChangeRightSucceededEvent
  | ObjectiveCollaborationChangeRightFailedEvent;
