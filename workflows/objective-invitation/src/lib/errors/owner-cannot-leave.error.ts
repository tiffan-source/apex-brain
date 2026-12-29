import { CoreError } from '@org/chore';

/** La personne est propriétaire de l'objectif : elle n'y collabore pas, elle n'a donc rien à quitter. */
export class OwnerCannotLeaveError extends CoreError {
  constructor(objectiveId: string) {
    super('OWNER_CANNOT_LEAVE', `The owner cannot leave objective ${objectiveId}`, { objectiveId });
  }
}
