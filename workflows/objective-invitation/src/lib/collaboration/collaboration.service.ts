import { Authorization } from '@org/authorization';
import { CollaboratorInput, ICollaborationActor, ProposedRight } from '../workflow/actors.protocols';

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

  addCollaborator(input: CollaboratorInput): Promise<void> {
    return this.authorization.writeRelationship(relationshipOf(input));
  }

  withdrawCollaborator(input: CollaboratorInput): Promise<void> {
    return this.authorization.deleteRelationship(relationshipOf(input));
  }
}

/** La relation qui donne ce droit à la personne. */
const relationshipOf = ({ userId, objectiveId, right }: CollaboratorInput) => ({
  userId,
  relation: RELATION_OF_RIGHT[right],
  resource: { type: 'objective', id: objectiveId },
});
