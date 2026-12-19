import { CoreError } from '@org/chore';

/**
 * Ce qui se partage est un objectif principal, avec tout son arbre : jamais une étape seule. Une
 * erreur de ce workflow : lui seul voit à la fois l'objectif et la collaboration.
 */
export class NotAMainObjectiveError extends CoreError {
  constructor(objectiveId: string) {
    super(
      'NOT_A_MAIN_OBJECTIVE',
      `Objective with ID ${objectiveId} is a stage: only a main objective is shared`,
      {
        objectiveId,
      },
    );
  }
}
