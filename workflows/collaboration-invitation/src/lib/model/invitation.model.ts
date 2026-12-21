import type { CollaborationRight } from '@org/collaboration';
import type { ComposedEmail } from '../workflow/actors.protocols';

/** Le nom du workflow d'invitation : pour son runtime, et le préfixe du nom de ses événements. */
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
 * Ce qui a arrêté une invitation : un refus, dit par son code (`ALREADY_INVITED`…), ou une panne
 * (`UNKNOWN_ERROR`, avec son message technique). Rien que du texte : le contexte d'une machine est
 * sauvegardé en JSON, et celui d'une invitation terminée reste dans le stockage.
 */
export type InvitationFailure = {
  /** Le code du refus, ou `UNKNOWN_ERROR` pour une panne. */
  code: string;
  /** L'étape de la machine où l'invitation s'est arrêtée. */
  step: string;
  /** Le message de l'erreur (en anglais, technique pour une panne) : jamais à montrer tel quel. */
  message: string;
};

/**
 * Ce que la machine sait d'une invitation : la demande, puis ce que chaque étape en a appris ou en a
 * fait, jusqu'à son issue. Sauvegardé à chaque transition, la dernière comprise : c'est la trace que
 * l'invitation laisse dans le stockage.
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
  /** Ce qui a arrêté l'invitation, quand elle finit sans inviter (`NotInvited`) ; `null` sinon. */
  failure: InvitationFailure | null;
};
