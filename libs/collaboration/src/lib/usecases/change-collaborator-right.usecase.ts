import { Result, runWithResult } from '@org/chore';
import { CollaboratorNotFoundError } from '../errors/collaborator-not-found.error';
import { CollaborationRight } from '../models/right';
import { CollaborationRepository } from '../protocols/collaboration.repository';

export interface ChangeCollaboratorRightInput {
  objectiveId: string;
  /** L'id de la personne qui collabore. */
  collaboratorId: string;
  right: CollaborationRight;
  ownerId: string;
}

/** La collaboration modifiée : l'id de la personne qui collabore, et son droit sur l'objectif. */
export type CollaboratorOutput = {
  id: string;
  right: CollaborationRight;
};

/**
 * Passer un collaborateur de la lecture à l'écriture, ou l'inverse. Le propriétaire seul : pour
 * toute autre personne, le collaborateur est introuvable. Le changement compte dès la requête
 * suivante du collaborateur ; redonner le même droit réussit.
 */
export class ChangeCollaboratorRightUsecase {
  constructor(private readonly repository: CollaborationRepository) {}

  execute(input: ChangeCollaboratorRightInput): Promise<Result<CollaboratorOutput>> {
    return runWithResult<CollaboratorOutput>(
      async () => {
        const { objectiveId, collaboratorId, right, ownerId } = input;

        const collaboration = await this.repository.updateRight(objectiveId, collaboratorId, right, ownerId);
        if (!collaboration) {
          throw new CollaboratorNotFoundError(collaboratorId);
        }

        return { id: collaboration.collaboratorId, right: collaboration.right };
      },
      [CollaboratorNotFoundError],
      'Failed to change collaborator right',
    );
  }
}
