import { CoreError } from '@org/chore';

/** On ne quitte pas un objectif dont on est propriétaire : on n'y collabore pas, on le possède. */
export class OwnerCannotLeaveError extends CoreError {
  constructor(objectiveId: string) {
    super('OWNER_CANNOT_LEAVE', `The owner of objective ${objectiveId} cannot leave it`, { objectiveId });
  }
}
