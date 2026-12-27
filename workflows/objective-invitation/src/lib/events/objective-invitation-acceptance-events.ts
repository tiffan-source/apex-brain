import type { BusEvent } from '@org/event-bus';

/**
 * Les événements de l'acceptation d'une invitation sur un objectif (docs/adr/0010, 0016) : l'issue d'une
 * demande, que la requête n'attend pas. `requestId` est celui que la route a rendu.
 */

/** Le nom du workflow : pour son runtime, et le préfixe du nom de ses événements. */
export const OBJECTIVE_INVITATION_ACCEPTANCE_WORKFLOW = 'objective-invitation-acceptance';

export const OBJECTIVE_INVITATION_ACCEPTANCE_EVENTS = {
  succeeded: `${OBJECTIVE_INVITATION_ACCEPTANCE_WORKFLOW}.succeeded`,
  failed: `${OBJECTIVE_INVITATION_ACCEPTANCE_WORKFLOW}.failed`,
} as const;

/** La demande dont un événement donne l'issue. */
type AcceptanceRequest = {
  requestId: string;
  /** La personne qui accepte. */
  userId: string;
  invitationId: string;
};

/** La personne est collaboratrice de l'objectif, et l'invitation n'existe plus. */
export type ObjectiveInvitationAcceptanceSucceededEvent = BusEvent<
  typeof OBJECTIVE_INVITATION_ACCEPTANCE_EVENTS.succeeded,
  AcceptanceRequest & { objectiveId: string }
>;

/** L'acceptation n'a pas abouti : un refus du métier, ou une panne. Après une panne, on peut accepter de nouveau. */
export type ObjectiveInvitationAcceptanceFailedEvent = BusEvent<
  typeof OBJECTIVE_INVITATION_ACCEPTANCE_EVENTS.failed,
  AcceptanceRequest & {
    /** `INVITATION_NOT_FOUND`, ou `UNKNOWN_ERROR` pour une panne. */
    code: string;
    /** Le message technique : il ne sort pas du serveur. */
    message: string;
  }
>;

export type ObjectiveInvitationAcceptanceEvent =
  ObjectiveInvitationAcceptanceSucceededEvent | ObjectiveInvitationAcceptanceFailedEvent;
