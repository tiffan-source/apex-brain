import { CoreError } from '@org/chore';

/**
 * La personne n'est pas collaboratrice de cet objectif, ou celle qui le demande n'en est pas le
 * propriétaire : on ne distingue pas ces cas, pour ne rien révéler à qui l'objectif ne regarde pas.
 */
export class CollaboratorNotFoundError extends CoreError {
  constructor(collaboratorId: string) {
    super('COLLABORATOR_NOT_FOUND', `Collaborator with ID ${collaboratorId} not found on this objective`, {
      collaboratorId,
    });
  }
}
