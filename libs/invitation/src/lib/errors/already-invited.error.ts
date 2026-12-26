import { CoreError } from '@org/chore';
import { InvitedResource } from '../models/invitation';

/** L'adresse a déjà une invitation sur cette ressource. Le message, journalisé, ne dit pas laquelle. */
export class AlreadyInvitedError extends CoreError {
  constructor({ type, id }: InvitedResource) {
    super('ALREADY_INVITED', `This recipient already has an invitation to ${type} ${id}`);
  }
}
