import { Authorization, Relationship } from '@org/authorization';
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
    return (await this.findCollaboration(userId, objectiveId)) !== null;
  }

  addCollaborator({ userId, objectiveId, right }: AddCollaboratorInput): Promise<void> {
    return this.authorization.writeRelationship({
      userId,
      relation: RELATION_OF_RIGHT[right],
      resource: { type: 'objective', id: objectiveId },
    });
  }

  /** L'invitation est terminée. Le départ concerne uniquement le droit de la personne connectée. */
  async leaveObjective(userId: string, objectiveId: string): Promise<'left' | 'owner' | 'absent'> {
    const [owner, collaboration] = await Promise.all([
      this.authorization.check({
        userId,
        relation: 'owner',
        resource: { type: 'objective', id: objectiveId },
      }),
      this.findCollaboration(userId, objectiveId),
    ]);
    if (owner) return 'owner';
    if (!collaboration) return 'absent';

    await this.authorization.deleteRelationship(collaboration);
    return 'left';
  }

  /** Un collaborateur a un seul droit sur l'objectif (ADR 0012). */
  private async findCollaboration(userId: string, objectiveId: string): Promise<Relationship | null> {
    for (const relation of Object.values(RELATION_OF_RIGHT)) {
      const relationship = { userId, relation, resource: { type: 'objective', id: objectiveId } };
      if (await this.authorization.check(relationship)) return relationship;
    }
    return null;
  }
}
