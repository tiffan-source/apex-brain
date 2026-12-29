import { Invitation } from '../models/invitation';
import { GetInvitationQuery, GetInvitationQueryInput } from '../queries/get-invitation.query';

/** Lit la liste que le test donne : celle d'`InMemoryAddInvitationCommand`. */
export class InMemoryGetInvitationQuery extends GetInvitationQuery {
  constructor(private readonly invitations: readonly Invitation[]) {
    super();
  }

  async execute({ invitationId }: GetInvitationQueryInput): Promise<Invitation | null> {
    return this.invitations.find(({ id }) => id === invitationId) ?? null;
  }
}
