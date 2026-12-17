import { CoreError } from '@org/chore';

/** L'adresse est celle d'un collaborateur de cet objectif. */
export class AlreadyCollaboratorError extends CoreError {
  constructor(objectiveId: string) {
    super('ALREADY_COLLABORATOR', `This address already collaborates on objective ${objectiveId}`, {
      objectiveId,
    });
  }
}
