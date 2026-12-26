/**
 * Ce que la machine demande au reste de l'application. Le workflow déclare ici ses besoins, avec ses propres
 * types : ni lui ni sa machine ne connaissent un dépôt ou un cas d'usage. Les services qui implémentent ces
 * protocoles (`objective/`, `user/`, `invitation/`) passent par les queries et les commandes des domaines.
 */

// #region objective actor protocols

export abstract class IObjectiveActor {
  /** Est-ce toujours un objectif principal de cette personne ? */
  abstract isMainObjective(objectiveId: string, ownerId: string): Promise<boolean>;
}

// #endregion

// #region user actor protocols

export abstract class IUserActor {
  /** L'id de la personne qui a un compte à cette adresse ; `null` si aucune. */
  abstract findUserIdByEmail(email: string): Promise<string | null>;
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
  right: ProposedRight;
};

export type InviteToObjectiveResult = {
  /** Cette adresse avait déjà une invitation sur cet objectif : aucune autre n'a été faite. */
  alreadyInvited: boolean;
};

export abstract class IInvitationActor {
  abstract invite(input: InviteToObjectiveInput): Promise<InviteToObjectiveResult>;
}

// #endregion
