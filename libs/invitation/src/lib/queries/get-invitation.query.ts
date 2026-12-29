import { Invitation } from '../models/invitation';

export type GetInvitationQueryInput = { invitationId: string };

/**
 * L'invitation qui porte cet id ; `null` si elle n'existe pas, ou plus. Elle est rendue à qui la demande :
 * vérifier qu'elle lui est adressée revient à l'appelant.
 */
export abstract class GetInvitationQuery {
  abstract execute(input: GetInvitationQueryInput): Promise<Invitation | null>;
}
