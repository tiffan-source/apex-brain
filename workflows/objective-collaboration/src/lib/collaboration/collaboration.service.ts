import { Authorization } from '@org/authorization';
import { Collaboration, CollaboratorRight, ICollaborationActor } from '../workflow/actors.protocols';

/** La relation du modèle (`libs/openfga/model.fga`) qui dit à qui est un objectif. */
const OWNER_RELATION = 'owner';

/** La relation du modèle qui donne chaque droit. */
const RELATION_OF_RIGHT: Record<CollaboratorRight, string> = { read: 'reader', write: 'writer' };

/** Toutes celles qui donnent un droit de collaborateur sur un objectif. */
const COLLABORATOR_RELATIONS = Object.values(RELATION_OF_RIGHT);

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
    // En une seule écriture : un changement de droit simultané ne peut pas en laisser une derrière lui.
    await this.authorization.deleteRelationships(relationshipsOf(collaboration));
  }

  async changeRight(collaboration: Collaboration, right: CollaboratorRight): Promise<boolean> {
    // Un changement inverse peut passer entre l'essai et sa vérification : un second essai le voit.
    return (
      (await this.tryToChangeRight(collaboration, right)) ||
      (await this.tryToChangeRight(collaboration, right))
    );
  }

  /**
   * Remplacer un droit que la personne a, plutôt que d'en écrire un : si on la retire au même moment, il n'y a plus
   * rien à remplacer, et elle ne redevient pas collaboratrice.
   */
  private async tryToChangeRight(collaboration: Collaboration, right: CollaboratorRight): Promise<boolean> {
    const wanted = RELATION_OF_RIGHT[right];
    const relationships = relationshipsOf(collaboration);

    for (const other of relationships.filter(({ relation }) => relation !== wanted)) {
      if (await this.authorization.replaceRelationship(other, wanted)) return true;
    }

    // Rien à remplacer : elle a déjà ce droit, ou n'en a aucun.
    const [alreadyHeld] = relationships.filter(({ relation }) => relation === wanted);
    return this.authorization.check(alreadyHeld);
  }
}

/** Les relations que cette collaboration peut avoir dans le système d'autorisation. */
const relationshipsOf = ({ objectiveId, collaboratorId }: Collaboration) =>
  COLLABORATOR_RELATIONS.map((relation) => ({
    userId: collaboratorId,
    relation,
    resource: { type: 'objective', id: objectiveId },
  }));
