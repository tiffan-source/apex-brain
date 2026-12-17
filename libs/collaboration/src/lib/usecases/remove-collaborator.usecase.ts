import { Result, runWithResult } from '@org/chore';
import { CollaboratorNotFoundError } from '../errors/collaborator-not-found.error';
import { ObjectiveNotFoundError } from '../errors/objective-not-found.error';
import { CollaborationRepository } from '../protocols/collaboration.repository';
import { TreeLocator } from '../protocols/tree-locator';
import { requireOwnedObjective } from './owned-objective';

export interface RemoveCollaboratorInput {
  objectiveId: string;
  /** L'id de la personne qui collabore. */
  collaboratorId: string;
  ownerId: string;
}

/**
 * Retirer un collaborateur : sa collaboration prend fin, il ne voit plus l'objectif. Le
 * propriétaire seul. Ce que le collaborateur a ajouté ou changé reste dans l'arbre, qui est tout
 * entier au propriétaire.
 */
export class RemoveCollaboratorUsecase {
  constructor(
    private readonly trees: TreeLocator,
    private readonly repository: CollaborationRepository,
  ) {}

  execute(input: RemoveCollaboratorInput): Promise<Result<void>> {
    return runWithResult<void>(
      async () => {
        const { objectiveId, collaboratorId, ownerId } = input;

        await requireOwnedObjective(this.trees, objectiveId, ownerId);

        if (!(await this.repository.deleteCollaboration(objectiveId, collaboratorId, ownerId))) {
          throw new CollaboratorNotFoundError(collaboratorId);
        }
      },
      [ObjectiveNotFoundError, CollaboratorNotFoundError],
      'Failed to remove collaborator',
    );
  }
}
