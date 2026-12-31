import { AddInvitationCommand, AddInvitationCommandOutput } from '../commands/add-invitation.command';
import { Invitation, InvitedResource } from '../models/invitation';

const isOn =
  (resource: InvitedResource) =>
  (invitation: Invitation): boolean =>
    invitation.resource.type === resource.type && invitation.resource.id === resource.id;

/**
 * Comme la table : une invitation par destinataire et par ressource, un id jamais pris deux fois, et rien sur
 * une ressource qui n'existe plus. `resourceExists` le dit ; par défaut, elles existent toutes.
 */
export class InMemoryAddInvitationCommand extends AddInvitationCommand {
  readonly invitations: Invitation[] = [];

  constructor(private readonly resourceExists: (resource: InvitedResource) => boolean = () => true) {
    super();
  }

  async execute(invitation: Invitation): Promise<AddInvitationCommandOutput> {
    const { id, recipient, resource } = invitation;

    if (!this.resourceExists(resource)) return { added: false, reason: 'resourceNotFound' };

    if (this.invitations.some((existing) => existing.id === id)) {
      throw new Error(`duplicate invitation id ${id}`);
    }

    if (this.invitations.filter(isOn(resource)).some((existing) => existing.recipient === recipient)) {
      return { added: false, reason: 'alreadyInvited' };
    }

    this.invitations.push(invitation);
    return { added: true };
  }

  /** Comme la cascade de la base : une ressource supprimée emporte ses invitations. */
  deleteAllOn(resource: InvitedResource): void {
    const kept = this.invitations.filter((invitation) => !isOn(resource)(invitation));
    this.invitations.splice(0, this.invitations.length, ...kept);
  }
}
