import { Collaboration } from '../models/collaboration';
import { Invitation } from '../models/invitation';
import { CollaborationRight } from '../models/right';

/** Une invitation à enregistrer : sa date est celle de l'enregistrement. */
export type NewInvitation = {
  id: string;
  objectiveId: string;
  /** Déjà passée par `normalizeEmail`. */
  email: string;
  right: CollaborationRight;
};

/** La personne qui répond à une invitation : son id et son adresse confirmée, lue dans l'annuaire. */
export type Invitee = {
  id: string;
  /** Son adresse confirmée, déjà passée par `normalizeEmail`. */
  email: string;
};

/**
 * Le dépôt des invitations et des collaborations.
 *
 * Chaque chemin filtre sur une personne (ADR 0002) : le propriétaire de l'objectif, l'adresse
 * confirmée de l'invité, ou le collaborateur lui-même. Pour toute autre personne, la ligne est
 * introuvable. Une écriture rend ce qui est enregistré, ou dit si elle a trouvé sa ligne.
 */
export abstract class CollaborationRepository {
  // --- Le propriétaire : les invitations et les collaborateurs de son objectif.

  /**
   * Enregistrer une invitation sur l'objectif principal de ce propriétaire.
   * Lève `ObjectiveNotFoundError` si l'objectif n'est pas, ou plus, le sien, et `AlreadyInvitedError`
   * si l'adresse y a déjà une invitation (une seule par objectif et par adresse).
   */
  abstract insertInvitation(invitation: NewInvitation, ownerId: string): Promise<Invitation>;

  /** L'invitation en attente de cette adresse sur l'objectif de ce propriétaire ; `null` sinon. */
  abstract findInvitationByEmail(
    objectiveId: string,
    email: string,
    ownerId: string,
  ): Promise<Invitation | null>;

  /**
   * Effacer une invitation de l'objectif de ce propriétaire. `false` si elle n'existe pas, si elle
   * vise un autre objectif, ou si l'objectif n'est pas le sien.
   */
  abstract deleteInvitation(invitationId: string, objectiveId: string, ownerId: string): Promise<boolean>;

  /**
   * Donner un droit à un collaborateur de l'objectif de ce propriétaire, et rendre la collaboration
   * enregistrée. `null` si la personne n'y collabore pas, ou si l'objectif n'est pas le sien.
   */
  abstract updateRight(
    objectiveId: string,
    collaboratorId: string,
    right: CollaborationRight,
    ownerId: string,
  ): Promise<Collaboration | null>;

  /**
   * Mettre fin à la collaboration d'une personne sur l'objectif de ce propriétaire. `false` si elle
   * n'y collabore pas, ou si l'objectif n'est pas le sien.
   */
  abstract deleteCollaboration(
    objectiveId: string,
    collaboratorId: string,
    ownerId: string,
  ): Promise<boolean>;

  // --- L'invité : les invitations faites à son adresse confirmée.

  /**
   * Faire d'une invitation une collaboration, en une seule opération : l'invitation disparaît et
   * l'invité devient collaborateur avec le droit proposé. Deux acceptations simultanées ne créent
   * qu'une collaboration : la seconde ne trouve plus l'invitation. `null` si aucune invitation de
   * cet id n'est faite à cette adresse.
   */
  abstract acceptInvitation(invitationId: string, invitee: Invitee): Promise<Collaboration | null>;

  /** Effacer une invitation faite à cette adresse. `false` si aucune de cet id ne l'est. */
  abstract deleteInvitationSentTo(invitationId: string, email: string): Promise<boolean>;

  // --- Le collaborateur : sa propre collaboration.

  /** La collaboration de cette personne sur cet objectif principal ; `null` si elle n'y collabore pas. */
  abstract findCollaboration(objectiveId: string, collaboratorId: string): Promise<Collaboration | null>;

  /** Mettre fin à sa propre collaboration. `false` si la personne ne collabore pas à cet objectif. */
  abstract deleteOwnCollaboration(objectiveId: string, collaboratorId: string): Promise<boolean>;
}
