import { Invitation } from '../models/invitation';

/** Rien n'a changé : son destinataire a déjà une invitation sur cette ressource, ou la ressource n'existe plus. */
export type InvitationNotAddedReason = 'alreadyInvited' | 'resourceNotFound';

export type AddInvitationCommandOutput = { added: true } | { added: false; reason: InvitationNotAddedReason };

/**
 * Enregistrer une invitation, une seule par destinataire et par ressource, et jamais sur une ressource
 * supprimée. C'est l'écriture qui le garantit, pas une lecture avant elle. Une panne lève une erreur.
 */
export abstract class AddInvitationCommand {
  abstract execute(invitation: Invitation): Promise<AddInvitationCommandOutput>;
}
