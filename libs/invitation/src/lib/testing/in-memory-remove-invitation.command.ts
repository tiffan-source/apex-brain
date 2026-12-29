import { RemoveInvitationCommand, RemoveInvitationCommandInput } from '../commands/remove-invitation.command';
import { Invitation } from '../models/invitation';

/** Efface dans la liste que le test donne : celle d'`InMemoryAddInvitationCommand`. */
export class InMemoryRemoveInvitationCommand extends RemoveInvitationCommand {
  constructor(private readonly invitations: Invitation[]) {
    super();
  }

  async execute({ invitationId }: RemoveInvitationCommandInput): Promise<void> {
    const index = this.invitations.findIndex(({ id }) => id === invitationId);
    if (index !== -1) this.invitations.splice(index, 1);
  }
}
