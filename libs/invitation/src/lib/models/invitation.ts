/** Ce sur quoi une invitation porte : un type et un id. Le domaine n'en sait pas plus. */
export interface InvitedResource {
  type: string;
  id: string;
}

/** Le droit proposé. La lecture, seule pour l'instant. */
export type InvitationRight = 'read';

/** Une même adresse s'écrit avec ou sans majuscules, avec ou sans espaces autour. */
const normalizeEmail = (email: string): string => email.trim().toLowerCase();

/**
 * La proposition faite au titulaire d'une adresse e-mail d'avoir un droit sur une ressource.
 *
 * Elle n'a pas de statut : tant qu'elle existe, elle attend une réponse.
 */
export class Invitation {
  private readonly _recipient: string;

  constructor(
    readonly id: string,
    recipient: string,
    readonly resource: InvitedResource,
    readonly right: InvitationRight,
  ) {
    this._recipient = normalizeEmail(recipient);
  }

  /** L'adresse invitée, en minuscules et sans espaces autour. */
  get recipient(): string {
    return this._recipient;
  }

  isAddressedTo(email: string): boolean {
    return this._recipient === normalizeEmail(email);
  }
}
