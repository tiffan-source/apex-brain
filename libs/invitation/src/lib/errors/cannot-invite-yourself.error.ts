import { CoreError } from '@org/chore';

export class CannotInviteYourselfError extends CoreError {
  constructor() {
    super('CANNOT_INVITE_YOURSELF', 'The recipient is the person who invites');
  }
}
