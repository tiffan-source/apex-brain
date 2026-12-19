import { Result, runWithResult } from '@org/chore';
import { CollaboratorNotFoundError } from '../errors/collaborator-not-found.error';
import { CollaborationRepository } from '../protocols/collaboration.repository';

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
 * Qui n'y collabore pas n'a rien à quitter : une personne étrangère, un ancien collaborateur, et le
 * propriétaire lui-même, qui n'est pas collaborateur de son objectif.
 */
export class LeaveObjectiveUsecase {
  constructor(private readonly repository: CollaborationRepository) {}

  execute(input: LeaveObjectiveInput): Promise<Result<void>> {
    return runWithResult<void>(
      async () => {
        const { objectiveId, collaboratorId } = input;

        if (!(await this.repository.deleteOwnCollaboration(objectiveId, collaboratorId))) {
          throw new CollaboratorNotFoundError(collaboratorId);
        }
      },
      [CollaboratorNotFoundError],
      'Failed to leave objective',
    );
  }
}
