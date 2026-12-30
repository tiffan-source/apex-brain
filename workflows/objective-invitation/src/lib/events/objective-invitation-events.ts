import type { BusEvent } from '@org/event-bus';

/**
 * Les événements de l'invitation sur un objectif (docs/adr/0010, 0016) : l'issue d'une demande (inviter,
 * accepter, refuser, annuler), que la requête n'attend pas. `requestId` est celui que la route a rendu.
 */

/** Le nom du workflow : pour son runtime, et le préfixe du nom de ses événements. */
export const OBJECTIVE_INVITATION_WORKFLOW = 'objective-invitation';

export const OBJECTIVE_INVITATION_EVENTS = {
  succeeded: `${OBJECTIVE_INVITATION_WORKFLOW}.succeeded`,
  failed: `${OBJECTIVE_INVITATION_WORKFLOW}.failed`,
  acceptSucceeded: `${OBJECTIVE_INVITATION_WORKFLOW}.accept.succeeded`,
  acceptFailed: `${OBJECTIVE_INVITATION_WORKFLOW}.accept.failed`,
  declineSucceeded: `${OBJECTIVE_INVITATION_WORKFLOW}.decline.succeeded`,
  declineFailed: `${OBJECTIVE_INVITATION_WORKFLOW}.decline.failed`,
  cancelSucceeded: `${OBJECTIVE_INVITATION_WORKFLOW}.cancel.succeeded`,
  cancelFailed: `${OBJECTIVE_INVITATION_WORKFLOW}.cancel.failed`,
} as const;

/** La demande d'inviter dont un événement donne l'issue. */
type InvitationRequest = {
  requestId: string;
  /** La personne qui invite. */
  userId: string;
  objectiveId: string;
};

/** La réponse à une invitation dont un événement donne l'issue. */
type InvitationAnswer = {
  requestId: string;
  /** La personne qui répond, ou qui annule. */
  userId: string;
  invitationId: string;
};

type FailureReason = {
  /** Le code d'un refus du métier, ou `UNKNOWN_ERROR` pour une panne. */
  code: string;
  /** Le message technique : il ne sort pas du serveur. */
  message: string;
};

/** L'invitation est enregistrée. */
export type ObjectiveInvitationSucceededEvent = BusEvent<
  typeof OBJECTIVE_INVITATION_EVENTS.succeeded,
  InvitationRequest & { invitationId: string }
>;

/**
 * Aucune invitation n'a été annoncée : `CANNOT_INVITE_YOURSELF`, `ALREADY_COLLABORATOR`, `ALREADY_INVITED`,
 * `OBJECTIVE_NOT_FOUND`, `FAIL_TO_SEND_INVITATION` (l'e-mail n'est pas parti, l'invitation est défaite), ou une panne.
 */
export type ObjectiveInvitationFailedEvent = BusEvent<
  typeof OBJECTIVE_INVITATION_EVENTS.failed,
  InvitationRequest & FailureReason
>;

/** La personne est collaboratrice de l'objectif, et l'invitation n'existe plus. */
export type ObjectiveInvitationAcceptSucceededEvent = BusEvent<
  typeof OBJECTIVE_INVITATION_EVENTS.acceptSucceeded,
  InvitationAnswer & { objectiveId: string }
>;

/** L'acceptation n'a pas abouti : `INVITATION_NOT_FOUND`, ou une panne, après laquelle on peut répondre de nouveau. */
export type ObjectiveInvitationAcceptFailedEvent = BusEvent<
  typeof OBJECTIVE_INVITATION_EVENTS.acceptFailed,
  InvitationAnswer & FailureReason
>;

/** L'invitation n'existe plus, et la personne n'a rien obtenu sur l'objectif. */
export type ObjectiveInvitationDeclineSucceededEvent = BusEvent<
  typeof OBJECTIVE_INVITATION_EVENTS.declineSucceeded,
  InvitationAnswer & { objectiveId: string }
>;

/** Le refus n'a pas abouti : `INVITATION_NOT_FOUND`, ou une panne, après laquelle on peut répondre de nouveau. */
export type ObjectiveInvitationDeclineFailedEvent = BusEvent<
  typeof OBJECTIVE_INVITATION_EVENTS.declineFailed,
  InvitationAnswer & FailureReason
>;

/** Le propriétaire a annulé l'invitation : elle n'existe plus, et l'invité n'a rien obtenu sur l'objectif. */
export type ObjectiveInvitationCancelSucceededEvent = BusEvent<
  typeof OBJECTIVE_INVITATION_EVENTS.cancelSucceeded,
  InvitationAnswer & { objectiveId: string }
>;

/**
 * L'annulation n'a pas abouti : `INVITATION_NOT_FOUND` (aucune invitation en attente sur cet objectif, ou l'invité a
 * répondu avant), ou une panne, après laquelle on peut annuler de nouveau.
 */
export type ObjectiveInvitationCancelFailedEvent = BusEvent<
  typeof OBJECTIVE_INVITATION_EVENTS.cancelFailed,
  InvitationAnswer & FailureReason
>;

export type ObjectiveInvitationEvent =
  | ObjectiveInvitationSucceededEvent
  | ObjectiveInvitationFailedEvent
  | ObjectiveInvitationAcceptSucceededEvent
  | ObjectiveInvitationAcceptFailedEvent
  | ObjectiveInvitationDeclineSucceededEvent
  | ObjectiveInvitationDeclineFailedEvent
  | ObjectiveInvitationCancelSucceededEvent
  | ObjectiveInvitationCancelFailedEvent;
