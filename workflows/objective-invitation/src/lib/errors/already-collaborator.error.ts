import { CoreError } from '@org/chore';

/** Le compte de l'adresse invitée collabore déjà à cet objectif. Le message, journalisé, ne donne pas l'adresse. */
export class AlreadyCollaboratorError extends CoreError {
  constructor(objectiveId: string) {
    super('ALREADY_COLLABORATOR', `This recipient already collaborates on objective ${objectiveId}`, {
      objectiveId,
    });
  }
}
