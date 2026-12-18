import { CoreError } from '@org/chore';

/**
 * L'e-mail d'invitation n'est pas parti : l'invitation a été défaite, le propriétaire peut
 * recommencer. Le message ne dit rien de la panne du service d'e-mail, que son adaptateur journalise.
 */
export class FailToSendInvitationError extends CoreError {
  constructor() {
    super('FAIL_TO_SEND_INVITATION', 'Failed to send the invitation e-mail: the invitation was not created');
  }
}
