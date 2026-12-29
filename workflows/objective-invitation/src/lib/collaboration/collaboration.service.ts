import { Authorization } from '@org/authorization';
import { AddCollaboratorInput, ICollaborationActor, ProposedRight } from '../workflow/actors.protocols';

/** La relation du modèle (`libs/openfga/model.fga`) qui donne chaque droit. */
const RELATION_OF_RIGHT: Record<ProposedRight, string> = { read: 'reader' };

/**
 * L'acteur collaboration du workflow, branché sur `@org/authorization` : une collaboration est une relation du
 * système d'autorisation, sans domaine ni table (docs/adr/0016).
 */
export class CollaborationService implements ICollaborationActor {
  constructor(private readonly authorization: Authorization) {}

  async isCollaborator(userId: string, objectiveId: string): Promise<boolean> {
    const held = await Promise.all(
      Object.values(RELATION_OF_RIGHT).map((relation) =>
        this.authorization.check({ userId, relation, resource: { type: 'objective', id: objectiveId } }),
      ),
    );
    return held.includes(true);
  }

  addCollaborator({ userId, objectiveId, right }: AddCollaboratorInput): Promise<void> {
    return this.authorization.writeRelationship({
      userId,
      relation: RELATION_OF_RIGHT[right],
      resource: { type: 'objective', id: objectiveId },
    });
  }

  /**
   * Mettre fin à la collaboration de la personne sur l'objectif, quel que soit son droit ; `false` si elle n'y
   * collabore pas. Le workflow ne s'en sert pas : l'invitation est finie depuis longtemps, et l'API l'appelle.
   */
  async removeCollaborator(userId: string, objectiveId: string): Promise<boolean> {
    if (!(await this.isCollaborator(userId, objectiveId))) return false;

    await Promise.all(
      Object.values(RELATION_OF_RIGHT).map((relation) =>
        this.authorization.deleteRelationship({
          userId,
          relation,
          resource: { type: 'objective', id: objectiveId },
        }),
      ),
    );
    return true;
  }
}
