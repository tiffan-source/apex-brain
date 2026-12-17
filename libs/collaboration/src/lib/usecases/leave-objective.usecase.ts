import { Result, runWithResult } from '@org/chore';
import { ObjectiveNotFoundError } from '../errors/objective-not-found.error';
import { OwnerCannotLeaveError } from '../errors/owner-cannot-leave.error';
import { CollaborationRepository } from '../protocols/collaboration.repository';
import { TreeLocator } from '../protocols/tree-locator';

export interface LeaveObjectiveInput {
  /** L'objectif principal partagé. */
  objectiveId: string;
  /** La personne qui quitte l'objectif : le collaborateur lui-même. */
  collaboratorId: string;
}

/**
 * Quitter un objectif partagé : la collaboration prend fin, à l'initiative du collaborateur. Il
 * n'emporte rien : ce qu'il a ajouté reste au propriétaire.
 *
 * Le propriétaire n'est pas collaborateur de son objectif et ne peut pas le quitter. Pour une
 * personne étrangère, ou un ancien collaborateur, l'objectif est introuvable.
 */
export class LeaveObjectiveUsecase {
  constructor(
    private readonly trees: TreeLocator,
    private readonly repository: CollaborationRepository,
  ) {}

  execute(input: LeaveObjectiveInput): Promise<Result<void>> {
    return runWithResult<void>(
      async () => {
        const { objectiveId, collaboratorId } = input;

        if (await this.repository.deleteOwnCollaboration(objectiveId, collaboratorId)) {
          return;
        }

        // Aucune collaboration : reste à dire au propriétaire pourquoi, et rien aux autres.
        const tree = await this.trees.locate(objectiveId);
        if (tree && tree.kind !== 'step' && tree.ownerId === collaboratorId) {
          throw new OwnerCannotLeaveError(objectiveId);
        }
        throw new ObjectiveNotFoundError(objectiveId);
      },
      [ObjectiveNotFoundError, OwnerCannotLeaveError],
      'Failed to leave objective',
    );
  }
}
