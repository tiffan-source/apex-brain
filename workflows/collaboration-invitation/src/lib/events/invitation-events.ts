import type { BusEvent } from '@org/event-bus';
import { COLLABORATION_INVITATION_WORKFLOW } from '../model/invitation.model';

/**
 * Les événements de l'invitation (docs/adr/0010) : ce que le reste de l'application apprend d'une demande
 * d'invitation, une fois qu'elle a abouti ou non. Le geste `invite` ne rend pas cette issue : il déclenche,
 * et l'issue s'apprend ici. C'est `InviteCollaboratorWorkflow` qui construit ces événements et les publie,
 * d'après les faits que sa machine annonce ; qui les consomme lit ici ce qu'il reçoit.
 *
 * Leur charge dit de quelle demande, de quelle personne et de quel objectif ils parlent, et l'issue. Elle
 * ne porte rien d'autre du contexte de la machine : ni l'adresse invitée, ni l'e-mail rédigé. Un événement
 * ne dit pas non plus s'il peut être montré à la personne : c'est à l'application qui le consomme d'en
 * décider, et de choisir ce qu'elle en montre.
 */

/** Le nom des événements de l'invitation : `<workflow>.<fait>`. */
export const COLLABORATION_INVITATION_EVENTS = {
  invitationSucceeded: `${COLLABORATION_INVITATION_WORKFLOW}.invitation.succeeded`,
  invitationFailed: `${COLLABORATION_INVITATION_WORKFLOW}.invitation.failed`,
} as const;

/** Ce que les deux issues ont en commun : de quelle demande elles parlent. */
type InvitationRequestReference = {
  /** La demande d'invitation : la clé de son instance, celle que `invite` a rendue. */
  requestId: string;
  /** La personne qui a demandé l'invitation. */
  userId: string;
  /** L'objectif qu'elle voulait partager. */
  objectiveId: string;
};

/**
 * L'adresse est invitée : l'invitation est enregistrée, et son e-mail parti s'il en fallait un. Personne
 * n'est encore collaborateur : il reste à l'invité d'accepter.
 */
export type InvitationSucceededEvent = BusEvent<
  typeof COLLABORATION_INVITATION_EVENTS.invitationSucceeded,
  InvitationRequestReference & {
    /** L'invitation enregistrée, dans la collaboration. */
    invitationId: string;
  }
>;

/**
 * La demande n'a pas abouti : un refus (l'objectif n'est pas à la personne, l'adresse est déjà invitée…) ou
 * une panne. Aucune invitation ne reste, sauf si elle n'a pas pu être défaite après un e-mail qui n'est pas
 * parti (`step` vaut alors `WithdrawingInvitation`). Le message d'une panne est technique : il ne sort pas
 * du serveur.
 */
export type InvitationFailedEvent = BusEvent<
  typeof COLLABORATION_INVITATION_EVENTS.invitationFailed,
  InvitationRequestReference & {
    /**
     * Le code du refus (`OBJECTIVE_NOT_FOUND`, `NOT_A_MAIN_OBJECTIVE`, `CANNOT_INVITE_YOURSELF`,
     * `ALREADY_INVITED`, `ALREADY_COLLABORATOR`, `FAIL_TO_SEND_INVITATION`), ou `UNKNOWN_ERROR` pour une
     * panne.
     */
    code: string;
    /** L'étape de la machine où la demande s'est arrêtée. */
    step: string;
    /** Le message de l'erreur, en anglais : technique pour une panne. */
    message: string;
  }
>;

/** L'issue d'une demande d'invitation, telle que le workflow la publie. */
export type InvitationOutcomeEvent = InvitationSucceededEvent | InvitationFailedEvent;
