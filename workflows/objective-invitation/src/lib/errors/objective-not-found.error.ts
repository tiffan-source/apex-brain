import { CoreError } from '@org/chore';

/** L'objectif n'existe plus, ou n'est pas un objectif principal. */
export class ObjectiveNotFoundError extends CoreError {
  constructor(objectiveId: string) {
    super('OBJECTIVE_NOT_FOUND', `Objective with ID ${objectiveId} not found`, { objectiveId });
  }
}
