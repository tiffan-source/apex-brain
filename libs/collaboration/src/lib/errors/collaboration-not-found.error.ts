import { CoreError } from '@org/chore';
import { SharedResource } from '../models/collaboration';

/** La personne ne collabore pas à cette ressource, ou n'y collabore plus. */
export class CollaborationNotFoundError extends CoreError {
  constructor(userId: string, resource: SharedResource) {
    super('COLLABORATION_NOT_FOUND', `No collaboration of ${userId} on ${resource.type} ${resource.id}`, {
      userId,
      resource,
    });
  }
}
