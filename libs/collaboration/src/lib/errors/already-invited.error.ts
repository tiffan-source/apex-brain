import { CoreError } from '@org/chore';

/** L'adresse a déjà une invitation en attente sur cet objectif. */
export class AlreadyInvitedError extends CoreError {
  constructor(objectiveId: string) {
    super('ALREADY_INVITED', `This address already has a pending invitation to objective ${objectiveId}`, {
      objectiveId,
    });
  }
}
