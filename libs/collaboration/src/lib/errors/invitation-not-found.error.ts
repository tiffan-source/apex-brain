import { CoreError } from '@org/chore';

/**
 * L'invitation n'existe pas ou plus (annulée, refusée, déjà acceptée, objectif effacé), n'est pas
 * faite à l'adresse du compte de la personne qui répond, ou n'est pas sur un objectif de la personne
 * qui l'annule : on ne distingue pas ces cas, pour ne rien révéler à qui elle ne regarde pas.
 */
export class InvitationNotFoundError extends CoreError {
  constructor(invitationId: string) {
    super('INVITATION_NOT_FOUND', `Invitation with ID ${invitationId} not found`, { invitationId });
  }
}
