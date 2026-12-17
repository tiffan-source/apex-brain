import { CoreError } from '@org/chore';

/** La personne n'est pas collaboratrice de cet objectif. */
export class CollaboratorNotFoundError extends CoreError {
  constructor(collaboratorId: string) {
    super('COLLABORATOR_NOT_FOUND', `Collaborator with ID ${collaboratorId} not found on this objective`, {
      collaboratorId,
    });
  }
}
