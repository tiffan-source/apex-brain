import { Authorization } from '@org/authorization';
import { Collaboration, ICollaborationActor } from '../workflow/actors.protocols';

/** La relation du modèle (`libs/openfga/model.fga`) qui dit à qui est un objectif. */
const OWNER_RELATION = 'owner';

/** Les relations du modèle qui donnent un droit de collaborateur sur un objectif. */
const COLLABORATOR_RELATIONS = ['reader', 'writer'];

/**
 * L'acteur collaboration du workflow, branché sur `@org/authorization` : une collaboration est une relation du
 * système d'autorisation, sans domaine ni table (docs/adr/0016).
 */
export class CollaborationService implements ICollaborationActor {
  constructor(private readonly authorization: Authorization) {}

  isOwner({ userId, objectiveId }: { userId: string; objectiveId: string }): Promise<boolean> {
    return this.authorization.check({
      userId,
      relation: OWNER_RELATION,
      resource: { type: 'objective', id: objectiveId },
    });
  }

  async isCollaborator(collaboration: Collaboration): Promise<boolean> {
    const held = await Promise.all(
      relationshipsOf(collaboration).map((relationship) => this.authorization.check(relationship)),
    );
    return held.includes(true);
  }

  async endCollaboration(collaboration: Collaboration): Promise<void> {
    await Promise.all(
      relationshipsOf(collaboration).map((relationship) =>
        this.authorization.deleteRelationship(relationship),
      ),
    );
  }
}

/** Les relations que cette collaboration peut avoir dans le système d'autorisation. */
const relationshipsOf = ({ objectiveId, collaboratorId }: Collaboration) =>
  COLLABORATOR_RELATIONS.map((relation) => ({
    userId: collaboratorId,
    relation,
    resource: { type: 'objective', id: objectiveId },
  }));
