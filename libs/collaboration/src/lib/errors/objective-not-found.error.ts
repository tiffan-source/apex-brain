import { CoreError } from '@org/chore';

/**
 * L'objectif n'existe pas, ou la personne n'y a pas la place que le geste demande : on ne distingue
 * pas les deux cas, pour ne pas révéler l'existence de l'objectif de quelqu'un d'autre. Même code
 * que dans le domaine objectif, que cette bibliothèque n'importe pas.
 */
export class ObjectiveNotFoundError extends CoreError {
  constructor(objectiveId: string) {
    super('OBJECTIVE_NOT_FOUND', `Objective with ID ${objectiveId} not found`, { objectiveId });
  }
}
