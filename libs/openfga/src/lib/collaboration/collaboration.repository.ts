import { Authorization } from '@org/authorization';
import {
  Collaboration,
  CollaborationRepository,
  CollaborationRight,
  SharedResource,
} from '@org/collaboration';

/** La relation du modèle (`libs/openfga/model.fga`) que le propriétaire a avec sa ressource. */
const OWNER = 'owner';

/** La relation du modèle qui donne chaque droit de collaborateur. */
const RELATION_OF_RIGHT: Record<CollaborationRight, string> = { read: 'reader' };

/**
 * Les collaborations, gardées par le système d'autorisation : une collaboration y est une relation, sans table.
 *
 * Il lit des faits, les relations enregistrées, jamais une permission (`can_…`) : qui peut faire le geste se décide
 * avant, à l'entrée de l'API.
 */
export class OpenFgaCollaborationRepository extends CollaborationRepository {
  constructor(private readonly authorization: Authorization) {
    super();
  }

  isOwner(userId: string, resource: SharedResource): Promise<boolean> {
    return this.authorization.check({ userId, relation: OWNER, resource });
  }

  async find(userId: string, resource: SharedResource): Promise<Collaboration | null> {
    for (const [right, relation] of Object.entries(RELATION_OF_RIGHT) as [CollaborationRight, string][]) {
      if (await this.authorization.check({ userId, relation, resource })) {
        return new Collaboration(userId, resource, right);
      }
    }

    return null;
  }

  delete({ collaboratorId, resource, right }: Collaboration): Promise<void> {
    return this.authorization.deleteRelationship({
      userId: collaboratorId,
      relation: RELATION_OF_RIGHT[right],
      resource,
    });
  }
}
