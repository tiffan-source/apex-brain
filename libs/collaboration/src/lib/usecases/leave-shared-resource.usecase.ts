import { Result, runWithResult } from '@org/chore';
import { CollaborationNotFoundError } from '../errors/collaboration-not-found.error';
import { OwnerCannotLeaveError } from '../errors/owner-cannot-leave.error';
import { SharedResource } from '../models/collaboration';
import { CollaborationRepository } from '../protocols/collaboration.repository';

export interface LeaveSharedResourceInput {
  /** La personne qui quitte la ressource. */
  userId: string;
  resource: SharedResource;
}

/** Quitter une ressource partagée : le collaborateur met fin lui-même à sa collaboration. */
export class LeaveSharedResourceUsecase {
  constructor(private readonly repository: CollaborationRepository) {}

  execute({ userId, resource }: LeaveSharedResourceInput): Promise<Result<void>> {
    return runWithResult<void>(
      async () => {
        // La propriété l'emporte : un propriétaire qui aurait aussi un droit de collaborateur le garde.
        if (await this.repository.isOwner(userId, resource)) throw new OwnerCannotLeaveError(resource);

        const collaboration = await this.repository.find(userId, resource);
        if (!collaboration) throw new CollaborationNotFoundError(userId, resource);

        await this.repository.delete(collaboration);
      },
      [OwnerCannotLeaveError, CollaborationNotFoundError],
      'Failed to leave the shared resource',
    );
  }
}
