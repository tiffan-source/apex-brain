/**
 * Ce que la machine demande au reste de l'application. Le workflow déclare ici ses besoins, avec ses propres types :
 * ni lui ni sa machine ne connaissent un dépôt, un cas d'usage ou le système d'autorisation. Le service qui implémente
 * ce protocole (`collaboration/`) passe par l'autorisation.
 */

/** La collaboration d'une personne à un objectif. */
export type Collaboration = {
  objectiveId: string;
  collaboratorId: string;
};

export abstract class ICollaborationActor {
  /** L'objectif est-il à cette personne ? */
  abstract isOwner(person: { userId: string; objectiveId: string }): Promise<boolean>;

  /** La personne a-t-elle un droit de collaborateur sur l'objectif, quel qu'il soit ? */
  abstract isCollaborator(collaboration: Collaboration): Promise<boolean>;

  /** Mettre fin à la collaboration : la personne perd tout droit de collaborateur sur l'objectif, quel qu'il soit. */
  abstract endCollaboration(collaboration: Collaboration): Promise<void>;
}
