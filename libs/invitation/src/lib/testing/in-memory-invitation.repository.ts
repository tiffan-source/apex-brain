import { AlreadyInvitedError } from '../errors/already-invited.error';
import { Invitation } from '../models/invitation';
import { InvitationRepository } from '../protocols/invitation.repository';

/** Comme la table : une seule invitation par destinataire et par ressource, un id jamais pris deux fois. */
export class InMemoryInvitationRepository extends InvitationRepository {
  readonly invitations: Invitation[] = [];

  async insert(invitation: Invitation): Promise<void> {
    const { id, recipient, resource } = invitation;

    if (this.invitations.some((existing) => existing.id === id)) {
      throw new Error(`duplicate invitation id ${id}`);
    }
    if (
      this.invitations.some(
        (existing) =>
          existing.recipient === recipient &&
          existing.resource.type === resource.type &&
          existing.resource.id === resource.id,
      )
    ) {
      throw new AlreadyInvitedError(resource);
    }

    this.invitations.push(invitation);
  }
}
