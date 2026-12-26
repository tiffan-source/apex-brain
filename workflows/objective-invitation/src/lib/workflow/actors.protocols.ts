import type { Result } from '@org/chore';

/**
 * Ce que la machine demande au reste de l'application. Le workflow déclare ici ses besoins, avec ses propres
 * types : ni lui ni sa machine ne connaissent un dépôt ou un cas d'usage. Les services qui implémentent ces
 * protocoles (`objective/`, `invitation/`) passent par les queries et les commandes des domaines.
 */

// #region objective actor protocols

export abstract class IObjectiveActor {
  /** Est-ce toujours un objectif principal de cette personne ? */
  abstract isMainObjective(objectiveId: string, ownerId: string): Promise<boolean>;
}

// #endregion

// #region invitation actor protocols

/** Le droit proposé. La lecture, seule pour l'instant. */
export type ProposedRight = 'read';

export type InviteToObjectiveInput = {
  /** Posé avant l'écriture. */
  invitationId: string;
  objectiveId: string;
  /** L'adresse invitée. */
  recipient: string;
  /** L'adresse de la personne qui invite. */
  inviter: string;
  right: ProposedRight;
};

export abstract class IInvitationActor {
  /** Inviter sur un objectif. Un refus du métier est un échec, avec son code. */
  abstract invite(input: InviteToObjectiveInput): Promise<Result<{ id: string }>>;
}

// #endregion
