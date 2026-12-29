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

  /** Seule la personne connectée peut abandonner son droit. La propriété reste intacte. */
  async leaveObjective(userId: string, objectiveId: string): Promise<'left' | 'owner' | 'absent'> {
    const resource = { type: 'objective', id: objectiveId };
    if (await this.authorization.check({ userId, relation: 'owner', resource })) return 'owner';
    if (!(await this.isCollaborator(userId, objectiveId))) return 'absent';

    await Promise.all(
      Object.values(RELATION_OF_RIGHT).map((relation) =>
        this.authorization.deleteRelationship({ userId, relation, resource }),
      ),
    );
    return 'left';
  }
}
