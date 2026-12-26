import { CoreError } from '@org/chore';

/** L'adresse a déjà une invitation sur cet objectif. Le message, journalisé, ne la donne pas. */
export class AlreadyInvitedError extends CoreError {
  constructor(objectiveId: string) {
    super('ALREADY_INVITED', `This recipient already has an invitation to objective ${objectiveId}`, {
      objectiveId,
    });
  }
}
