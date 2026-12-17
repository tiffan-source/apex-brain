import { CoreError } from '@org/chore';

/** Le propriétaire ne quitte pas son propre objectif : il n'en est pas collaborateur. */
export class OwnerCannotLeaveError extends CoreError {
  constructor(objectiveId: string) {
    super('OWNER_CANNOT_LEAVE', `The owner cannot leave objective ${objectiveId}`, { objectiveId });
  }
}
