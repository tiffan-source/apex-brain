import type { BusEvent } from '@org/event-bus';

/**
 * Les événements de l'invitation sur un objectif (docs/adr/0010, 0016) : l'issue d'une demande, que la
 * requête n'attend pas. `requestId` est celui que la route a rendu.
 */

/** Le nom du workflow : pour son runtime, et le préfixe du nom de ses événements. */
export const OBJECTIVE_INVITATION_WORKFLOW = 'objective-invitation';

export const OBJECTIVE_INVITATION_EVENTS = {
  succeeded: `${OBJECTIVE_INVITATION_WORKFLOW}.succeeded`,
  failed: `${OBJECTIVE_INVITATION_WORKFLOW}.failed`,
} as const;

/** La demande dont un événement donne l'issue. */
type InvitationRequest = {
  requestId: string;
  /** La personne qui invite. */
  userId: string;
  objectiveId: string;
};

/** L'invitation est enregistrée. */
export type ObjectiveInvitationSucceededEvent = BusEvent<
  typeof OBJECTIVE_INVITATION_EVENTS.succeeded,
  InvitationRequest & { invitationId: string }
>;

/** Aucune invitation n'a été faite : un refus du métier, ou une panne. */
export type ObjectiveInvitationFailedEvent = BusEvent<
  typeof OBJECTIVE_INVITATION_EVENTS.failed,
  InvitationRequest & {
    /** `CANNOT_INVITE_YOURSELF`, `ALREADY_INVITED`, `OBJECTIVE_NOT_FOUND`, ou `UNKNOWN_ERROR` pour une panne. */
    code: string;
    /** Le message technique : il ne sort pas du serveur. */
    message: string;
  }
>;

export type ObjectiveInvitationEvent = ObjectiveInvitationSucceededEvent | ObjectiveInvitationFailedEvent;
