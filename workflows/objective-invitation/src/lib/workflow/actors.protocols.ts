/**
 * Ce que les machines demandent au reste de l'application. Les workflows déclarent ici leurs besoins, avec leurs
 * propres types : ni eux ni leurs machines ne connaissent un dépôt ou un cas d'usage. Les services qui implémentent ces
 * protocoles (`objective/`, `user/`, `invitation/`, `collaboration/`, `email/`) passent par les queries et les
 * commandes des domaines, par l'autorisation et par l'envoi d'e-mails.
 */

// #region objective actor protocols

export abstract class IObjectiveActor {
  /** Est-ce toujours un objectif principal ? */
  abstract isMainObjective(objectiveId: string): Promise<boolean>;
}

// #endregion

// #region user actor protocols

export abstract class IUserActor {
  /** L'id de la personne qui a un compte confirmé à cette adresse ; `null` si aucune. */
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

/**
 * Aucune invitation n'a été faite si cette adresse en avait déjà une sur cet objectif, ou si l'objectif vient
 * d'être supprimé.
 */
export type InviteToObjectiveResult = 'invited' | 'alreadyInvited' | 'objectiveNotFound';

/** Une invitation sur un objectif, qui attend sa réponse. */
export type PendingInvitation = {
  objectiveId: string;
  /** L'adresse invitée. */
  recipient: string;
  right: ProposedRight;
};

export abstract class IInvitationActor {
  abstract invite(input: InviteToObjectiveInput): Promise<InviteToObjectiveResult>;

  /** `null` si elle n'existe pas, ou plus, ou ne porte pas sur un objectif. */
  abstract findInvitation(invitationId: string): Promise<PendingInvitation | null>;

  /** L'effacer de nouveau ne change rien. */
  abstract removeInvitation(invitationId: string): Promise<void>;
}

// #endregion

// #region collaboration actor protocols

export type CollaboratorInput = {
  userId: string;
  objectiveId: string;
  right: ProposedRight;
};

export abstract class ICollaborationActor {
  /** La personne a-t-elle déjà un droit de collaborateur sur l'objectif, quel qu'il soit ? */
  abstract isCollaborator(userId: string, objectiveId: string): Promise<boolean>;

  /** Donner ce droit à la personne sur l'objectif. Le lui donner de nouveau ne change rien. */
  abstract addCollaborator(input: CollaboratorInput): Promise<void>;

  /** Reprendre ce droit, donné sur un objectif supprimé entre-temps. Le reprendre de nouveau ne change rien. */
  abstract withdrawCollaborator(input: CollaboratorInput): Promise<void>;
}

// #endregion

// #region email actor protocols

export type InviteToJoinInput = {
  /** Le même message, renvoyé pour la même invitation, n'arrive qu'une fois. */
  invitationId: string;
  /** L'adresse invitée. */
  recipient: string;
};

export abstract class IEmailActor {
  /** Écrire au titulaire de l'adresse, qui n'a pas de compte, pour l'inviter à rejoindre Apex. */
  abstract inviteToJoin(input: InviteToJoinInput): Promise<void>;
}

// #endregion
