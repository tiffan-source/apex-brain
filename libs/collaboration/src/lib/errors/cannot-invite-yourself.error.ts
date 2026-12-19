import { CoreError } from '@org/chore';

/** Le propriétaire a invité sa propre adresse. */
export class CannotInviteYourselfError extends CoreError {
  constructor() {
    super('CANNOT_INVITE_YOURSELF', 'The owner of an objective cannot be invited to it');
  }
}
