import { Result, runWithResult } from '@org/chore';
import { InvitationNotFoundError } from '../errors/invitation-not-found.error';
import { CollaborationRepository } from '../protocols/collaboration.repository';

export interface CancelInvitationInput {
  /** L'objectif sur lequel l'invitation a été faite. */
  objectiveId: string;
  invitationId: string;
  ownerId: string;
}

/**
 * Annuler une invitation à laquelle l'invité n'a pas encore répondu : elle disparaît. Le
 * propriétaire seul : pour toute autre personne, comme depuis un autre objectif que celui visé,
 * l'invitation est introuvable. Pour changer le droit d'une invitation en attente, il l'annule et
 * invite de nouveau.
 */
export class CancelInvitationUsecase {
  constructor(private readonly repository: CollaborationRepository) {}

  execute(input: CancelInvitationInput): Promise<Result<void>> {
    return runWithResult<void>(
      async () => {
        const { objectiveId, invitationId, ownerId } = input;

        if (!(await this.repository.deleteInvitation(invitationId, objectiveId, ownerId))) {
          throw new InvitationNotFoundError(invitationId);
        }
      },
      [InvitationNotFoundError],
      'Failed to cancel invitation',
    );
  }
}
