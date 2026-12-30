import { Authorization } from '@org/authorization';
import { AddCollaboratorInput, ICollaborationActor, ProposedRight } from '../workflow/actors.protocols';

/** La relation du modèle (`libs/openfga/model.fga`) qui donne chaque droit qu'une invitation propose. */
const RELATION_OF_RIGHT: Record<ProposedRight, string> = { read: 'reader' };

/**
 * Toutes celles qui font un collaborateur : son droit a pu changer depuis l'invitation
 * (`workflows/objective-collaboration`).
 */
const COLLABORATOR_RELATIONS = ['reader', 'writer'];

/**
 * L'acteur collaboration du workflow, branché sur `@org/authorization` : une collaboration est une relation du
 * système d'autorisation, sans domaine ni table (docs/adr/0016).
 */
export class CollaborationService implements ICollaborationActor {
  constructor(private readonly authorization: Authorization) {}

  async isCollaborator(userId: string, objectiveId: string): Promise<boolean> {
    const held = await Promise.all(
      COLLABORATOR_RELATIONS.map((relation) =>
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
}
