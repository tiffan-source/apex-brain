import { CoreError } from '@org/chore';
import { SharedResource } from '../models/collaboration';

/** La personne est propriétaire de la ressource : elle n'y collabore pas, elle n'a donc rien à quitter. */
export class OwnerCannotLeaveError extends CoreError {
  constructor(resource: SharedResource) {
    super('OWNER_CANNOT_LEAVE', `The owner cannot leave ${resource.type} ${resource.id}`, { resource });
  }
}
