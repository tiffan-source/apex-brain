import { Authorization } from '@org/authorization';
import { AddCollaboratorInput, ICollaborationActor, ProposedRight } from '../workflow/actors.protocols';

/**
 * La relation du modèle (`libs/openfga/model.fga`) qui donne chaque droit. L'écriture n'en a pas encore : elle se
 * propose, mais ne s'accepte pas.
 */
const RELATION_OF_RIGHT: Partial<Record<ProposedRight, string>> = { read: 'reader' };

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

  async addCollaborator({ userId, objectiveId, right }: AddCollaboratorInput): Promise<void> {
    const relation = RELATION_OF_RIGHT[right];
    // Ne rien donner plutôt qu'un autre droit que celui proposé : l'invitation attend, et s'acceptera plus tard.
    if (relation === undefined) throw new Error(`No relation grants the right "${right}" yet`);

    await this.authorization.writeRelationship({
      userId,
      relation,
      resource: { type: 'objective', id: objectiveId },
    });
  }
}
