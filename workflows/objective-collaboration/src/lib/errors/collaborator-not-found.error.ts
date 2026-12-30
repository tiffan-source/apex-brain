import { CoreError } from '@org/chore';

/** Cette personne ne collabore pas à cet objectif, ou plus ; son propriétaire n'en est pas un collaborateur. */
export class CollaboratorNotFoundError extends CoreError {
  constructor(collaboratorId: string, objectiveId: string) {
    super('COLLABORATOR_NOT_FOUND', `No collaborator ${collaboratorId} on objective ${objectiveId}`, {
      collaboratorId,
      objectiveId,
    });
  }
}
