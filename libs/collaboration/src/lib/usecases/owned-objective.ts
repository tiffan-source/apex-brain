import { ObjectiveNotFoundError } from '../errors/objective-not-found.error';
import { TreeLocation, TreeLocator } from '../protocols/tree-locator';

/**
 * L'objectif ou l'étape que vise un geste du propriétaire, s'il est bien à cette personne. Pour
 * toute autre personne, collaborateur compris, il est introuvable : rien ne lui dit qu'il existe.
 * Un pas n'est pas un objectif : son id est introuvable aussi.
 */
export async function requireOwnedObjective(
  trees: TreeLocator,
  objectiveId: string,
  ownerId: string,
): Promise<TreeLocation> {
  const location = await trees.locate(objectiveId);
  if (!location || location.kind === 'step' || location.ownerId !== ownerId) {
    throw new ObjectiveNotFoundError(objectiveId);
  }
  return location;
}
