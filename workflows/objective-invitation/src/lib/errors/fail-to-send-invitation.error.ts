import { CoreError } from '@org/chore';

/**
 * L'e-mail n'est pas parti, et l'invitation a été défaite : on peut inviter de nouveau. Le message, journalisé, dit
 * pourquoi, sans donner l'adresse.
 */
export class FailToSendInvitationError extends CoreError {
  constructor(objectiveId: string, reason: string) {
    super(
      'FAIL_TO_SEND_INVITATION',
      `The invitation to objective ${objectiveId} could not be sent: ${reason}`,
      {
        objectiveId,
      },
    );
  }
}
