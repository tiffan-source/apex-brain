import type { CollaborationRight } from '@org/collaboration';
import type { ComposedEmail } from '../workflow/actors.protocols';

/** Le nom du workflow d'invitation, pour son runtime. */
export const COLLABORATION_INVITATION_WORKFLOW = 'collaboration-invitation';

/** L'état de la machine avant la demande : une instance ne sert qu'à une invitation. */
export const INVITATION_AWAITING_REQUEST = 'AwaitingRequest';

/** Les deux issues d'une invitation : les états finaux de la machine. */
export const INVITATION_INVITED = 'Invited';
export const INVITATION_NOT_INVITED = 'NotInvited';

/** Ce que le propriétaire demande : inviter cette adresse à collaborer à son objectif, avec ce droit. */
export type InviteCollaboratorInput = {
  /** L'objectif principal à partager. */
  objectiveId: string;
  /** L'adresse invitée, telle que le propriétaire l'a écrite. */
  email: string;
  /** Le droit proposé. */
  right: CollaborationRight;
  ownerId: string;
  /** Le propriétaire tel qu'il est connecté : son nom et son adresse, que l'e-mail d'invitation montre. */
  invitedBy: { name: string; email: string };
};

/**
 * L'invitation enregistrée, telle que la machine la garde. Sa date est une chaîne (ISO 8601) : le
 * contexte d'une machine est sauvegardé en JSON.
 */
export type RecordedInvitation = {
  id: string;
  objectiveId: string;
  /** En minuscules et sans espaces autour. */
  email: string;
  right: CollaborationRight;
  createdAt: string;
};

/**
 * Ce que la machine sait d'une invitation en cours : la demande, puis ce que chaque étape en a appris ou
 * en a fait.
 */
export type InvitationContext = {
  // La demande. Ces champs sont vides tant qu'elle n'est pas arrivée.

  objectiveId: string;
  ownerId: string;
  invitedBy: { name: string; email: string };
  /** L'adresse invitée, sous sa forme normale (`normalizeEmail`). */
  inviteeEmail: string;
  right: CollaborationRight;

  // Ce que les étapes y ajoutent.

  /** Le titre de l'objectif à partager : ce que l'e-mail d'invitation en dit. */
  objectiveTitle: string;
  /** L'e-mail rédigé, pour l'adresse qu'aucun compte ne porte ; `null` quand aucun e-mail ne part. */
  writtenEmail: ComposedEmail | null;
  /** L'invitation, une fois enregistrée. */
  invitation: RecordedInvitation | null;
  /**
   * Ce qui a arrêté l'invitation : l'erreur de l'étape, telle quelle, pour que le workflow dise le refus
   * par son code. Posée en entrant dans l'état final, elle n'est donc jamais sauvegardée.
   */
  failure?: unknown;
};
