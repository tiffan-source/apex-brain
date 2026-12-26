import { CoreError } from '@org/chore';

/** Le compte de l'adresse invitée est celui de la personne qui invite. */
export class CannotInviteYourselfError extends CoreError {
  constructor() {
    super('CANNOT_INVITE_YOURSELF', 'The recipient is the person who invites');
  }
}
