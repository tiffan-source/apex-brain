import { Result, runWithResult } from '@org/chore';
import { CollaboratorNotFoundError } from '../errors/collaborator-not-found.error';
import { ObjectiveNotFoundError } from '../errors/objective-not-found.error';
import { CollaborationRight } from '../models/right';
import { CollaborationRepository } from '../protocols/collaboration.repository';
import { PeopleDirectory } from '../protocols/people-directory';
import { TreeLocator } from '../protocols/tree-locator';
import { requireOwnedObjective } from './owned-objective';

export interface ChangeCollaboratorRightInput {
  objectiveId: string;
  /** L'id de la personne qui collabore. */
  collaboratorId: string;
  right: CollaborationRight;
  ownerId: string;
}

/** Un collaborateur tel que le propriétaire le voit : la personne, et son droit sur l'objectif. */
export type CollaboratorOutput = {
  id: string;
  name: string;
  email: string;
  right: CollaborationRight;
};

/**
 * Passer un collaborateur de la lecture à l'écriture, ou l'inverse. Le propriétaire seul. Le
 * changement compte dès la requête suivante du collaborateur ; redonner le même droit réussit.
 */
export class ChangeCollaboratorRightUsecase {
  constructor(
    private readonly trees: TreeLocator,
    private readonly repository: CollaborationRepository,
    private readonly people: PeopleDirectory,
  ) {}

  execute(input: ChangeCollaboratorRightInput): Promise<Result<CollaboratorOutput>> {
    return runWithResult<CollaboratorOutput>(
      async () => {
        const { objectiveId, collaboratorId, right, ownerId } = input;

        await requireOwnedObjective(this.trees, objectiveId, ownerId);

        const collaboration = await this.repository.updateRight(objectiveId, collaboratorId, right, ownerId);
        // Une collaboration tient à un compte : sans lui, elle a disparu entre-temps.
        const collaborator = collaboration && (await this.people.findById(collaboratorId));
        if (!collaborator) {
          throw new CollaboratorNotFoundError(collaboratorId);
        }

        return {
          id: collaborator.id,
          name: collaborator.name,
          email: collaborator.email,
          right: collaboration.right,
        };
      },
      [ObjectiveNotFoundError, CollaboratorNotFoundError],
      'Failed to change collaborator right',
    );
  }
}
