import { Authorization } from '@org/authorization';
import { Result, runWithResult } from '@org/chore';
import { ObjectiveNotFoundError } from '../errors/objective-not-found.error';
import { OwnerCannotLeaveError } from '../errors/owner-cannot-leave.error';
import { AddCollaboratorInput, ICollaborationActor, ProposedRight } from '../workflow/actors.protocols';

/** La relation du modèle (`libs/openfga/model.fga`) qui donne chaque droit. */
const RELATION_OF_RIGHT: Record<ProposedRight, string> = { read: 'reader' };

/** La relation du modèle qui dit à qui est l'objectif. */
const OWNER = 'owner';

/** La personne qui quitte, et l'objectif qu'elle quitte. */
export type LeaveObjectiveInput = { userId: string; objectiveId: string };

/**
 * Les collaborations sur un objectif, tenues par `@org/authorization` : une collaboration est une relation du
 * système d'autorisation, sans domaine ni table (docs/adr/0016).
 *
 * Le workflow d'invitation s'en sert comme de son acteur (`ICollaborationActor`). Quitter n'attend personne et ne
 * traverse aucun domaine : ce geste se passe de workflow, et l'API l'appelle directement.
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
   * Quitter : la personne met fin elle-même à sa collaboration, quel que soit son droit. Elle ne retire que sa
   * propre relation, sur cet objectif seulement.
   *
   * Ce qu'elle est pour l'objectif décide, et rien d'autre : aucune permission n'est demandée.
   * - Propriétaire, elle ne le quitte pas : `OWNER_CANNOT_LEAVE`.
   * - Ni propriétaire ni collaboratrice, il n'existe pas pour elle : `OBJECTIVE_NOT_FOUND`.
   */
  leave({ userId, objectiveId }: LeaveObjectiveInput): Promise<Result<void>> {
    return runWithResult(
      async () => {
        const resource = { type: 'objective', id: objectiveId };
        const [isOwner, isCollaborator] = await Promise.all([
          this.authorization.check({ userId, relation: OWNER, resource }),
          this.isCollaborator(userId, objectiveId),
        ]);

        // La propriété l'emporte : avec un droit de collaboratrice en plus, elle garderait l'objectif après
        // l'avoir « quitté ».
        if (isOwner) throw new OwnerCannotLeaveError(objectiveId);
        if (!isCollaborator) throw new ObjectiveNotFoundError(objectiveId);

        await Promise.all(
          Object.values(RELATION_OF_RIGHT).map((relation) =>
            this.authorization.deleteRelationship({ userId, relation, resource }),
          ),
        );
      },
      [OwnerCannotLeaveError, ObjectiveNotFoundError],
      'Failed to leave the objective',
    );
  }
}
