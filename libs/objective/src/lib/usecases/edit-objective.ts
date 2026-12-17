import { FailToSaveObjectiveError } from '../errors/fail-to-save-objective.error';
import { ObjectiveNotFoundError } from '../errors/objective-not-found.error';
import { ObjectiveCommandOutput, toObjectiveCommandOutput } from '../mappers/command-output.mapper';
import { Objective } from '../models/objective';
import { ObjectiveChanges, ObjectiveRepository } from '../protocols/objective.repository';

/** Les erreurs attendues d'une commande qui modifie un objectif ou une étape. */
export const OBJECTIVE_EDITION_ERRORS = [ObjectiveNotFoundError, FailToSaveObjectiveError];

/**
 * Le geste commun aux commandes qui modifient un objectif ou une étape : écrire, au nom de son
 * propriétaire, les seuls champs que le geste change, et rendre l'élément enregistré.
 */
export async function editObjective(
  repository: ObjectiveRepository,
  objectiveId: string,
  ownerId: string,
  changes: ObjectiveChanges,
): Promise<ObjectiveCommandOutput> {
  let objective: Objective | null;
  try {
    objective = await repository.updateFields(objectiveId, changes, ownerId);
  } catch {
    throw new FailToSaveObjectiveError(objectiveId);
  }

  if (!objective) {
    throw new ObjectiveNotFoundError(objectiveId);
  }

  return toObjectiveCommandOutput(objective);
}
