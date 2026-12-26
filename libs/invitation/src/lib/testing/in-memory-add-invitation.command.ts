import { AddInvitationCommand, AddInvitationCommandOutput } from '../commands/add-invitation.command';
import { Invitation } from '../models/invitation';

/** Comme la table : une invitation par destinataire et par ressource, un id jamais pris deux fois. */
export class InMemoryAddInvitationCommand extends AddInvitationCommand {
  readonly invitations: Invitation[] = [];

  async execute(invitation: Invitation): Promise<AddInvitationCommandOutput> {
    const { id, recipient, resource } = invitation;

    if (this.invitations.some((existing) => existing.id === id)) {
      throw new Error(`duplicate invitation id ${id}`);
    }

    const alreadyInvited = this.invitations.some(
      (existing) =>
        existing.recipient === recipient &&
        existing.resource.type === resource.type &&
        existing.resource.id === resource.id,
    );
    if (!alreadyInvited) this.invitations.push(invitation);

    return { added: !alreadyInvited };
  }
}
