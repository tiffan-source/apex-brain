import { Invitation } from '../models/invitation';

/** Port de persistance des invitations. */
export abstract class InvitationRepository {
  /**
   * Enregistrer une nouvelle invitation. Lève `AlreadyInvitedError` si son destinataire en a déjà une sur
   * la même ressource : c'est l'écriture qui le constate, pas une lecture avant elle. Une panne lève une
   * erreur.
   */
  abstract insert(invitation: Invitation): Promise<void>;
}
