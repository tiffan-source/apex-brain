import type { CollaborationRepository } from '@org/collaboration';
import type { TreeRight } from '@org/tree-access';
import { TreeRights } from '@org/tree-access';

/**
 * Le droit d'une personne sur un arbre, lu dans le domaine collaboration.
 *
 * C'est ici, dans l'application, que le mécanisme d'accès rencontre la collaboration : la lib
 * `tree-access` ne sait pas d'où vient un droit, et la collaboration ne sait pas qu'on vérifie une
 * place. Aucune des deux n'importe l'autre.
 */
export class CollaborationTreeRights extends TreeRights {
  constructor(private readonly collaborations: CollaborationRepository) {
    super();
  }

  /** Une collaboration vaut pour tout l'arbre : elle est toujours tenue sur l'objectif principal. */
  async rightOf(personId: string, mainObjectiveId: string): Promise<TreeRight | null> {
    const collaboration = await this.collaborations.findCollaboration(mainObjectiveId, personId);
    return collaboration?.right ?? null;
  }
}
