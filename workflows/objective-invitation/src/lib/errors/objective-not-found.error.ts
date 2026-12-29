import { CoreError } from '@org/chore';

/**
 * L'objectif n'existe plus, n'est pas un objectif principal, ou la personne qui veut le quitter n'y collabore pas :
 * une seule réponse, pour ne pas révéler lequel.
 */
export class ObjectiveNotFoundError extends CoreError {
  constructor(objectiveId: string) {
    super('OBJECTIVE_NOT_FOUND', `Objective with ID ${objectiveId} not found`, { objectiveId });
  }
}
