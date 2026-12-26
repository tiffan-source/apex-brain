import { Invitation } from '../models/invitation';

export type AddInvitationCommandOutput = {
  /** `false` : son destinataire a déjà une invitation sur cette ressource, rien n'a changé. */
  added: boolean;
};

/**
 * Enregistrer une invitation, une seule par destinataire et par ressource. C'est l'écriture qui le garantit,
 * pas une lecture avant elle. Une panne lève une erreur.
 */
export abstract class AddInvitationCommand {
  abstract execute(invitation: Invitation): Promise<AddInvitationCommandOutput>;
}
