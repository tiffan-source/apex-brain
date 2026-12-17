import { Result, runWithResult } from '@org/chore';
import { InvitationNotFoundError } from '../errors/invitation-not-found.error';
import { ObjectiveNotFoundError } from '../errors/objective-not-found.error';
import { CollaborationRepository } from '../protocols/collaboration.repository';
import { TreeLocator } from '../protocols/tree-locator';
import { requireOwnedObjective } from './owned-objective';

export interface CancelInvitationInput {
  /** L'objectif sur lequel l'invitation a été faite. */
  objectiveId: string;
  invitationId: string;
  ownerId: string;
}

/**
 * Annuler une invitation à laquelle l'invité n'a pas encore répondu : elle disparaît. Le
 * propriétaire seul ; l'invitation d'un autre objectif que celui visé est introuvable. Pour changer
 * le droit d'une invitation en attente, il l'annule et invite de nouveau.
 */
export class CancelInvitationUsecase {
  constructor(
    private readonly trees: TreeLocator,
    private readonly repository: CollaborationRepository,
  ) {}

  execute(input: CancelInvitationInput): Promise<Result<void>> {
    return runWithResult<void>(
      async () => {
        const { objectiveId, invitationId, ownerId } = input;

        await requireOwnedObjective(this.trees, objectiveId, ownerId);

        if (!(await this.repository.deleteInvitation(invitationId, objectiveId, ownerId))) {
          throw new InvitationNotFoundError(invitationId);
        }
      },
      [ObjectiveNotFoundError, InvitationNotFoundError],
      'Failed to cancel invitation',
    );
  }
}
