import { CoreError } from '@org/chore';

/**
 * L'invitation n'existe plus, est adressée à quelqu'un d'autre, porte sur un autre objectif, ou le sien a été
 * supprimé : une seule réponse, pour ne pas révéler laquelle.
 */
export class InvitationNotFoundError extends CoreError {
  constructor(invitationId: string) {
    super('INVITATION_NOT_FOUND', `Invitation with ID ${invitationId} not found`, { invitationId });
  }
}
