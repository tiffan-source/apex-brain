import { CoreError } from '@org/chore';

/**
 * L'invitation n'existe pas ou plus (annulée, refusée, déjà acceptée, objectif effacé), ou n'est pas
 * faite à l'adresse confirmée de la personne : on ne distingue pas ces cas.
 */
export class InvitationNotFoundError extends CoreError {
  constructor(invitationId: string) {
    super('INVITATION_NOT_FOUND', `Invitation with ID ${invitationId} not found`, { invitationId });
  }
}
