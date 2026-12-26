import { Result, runWithResult } from '@org/chore';
import { AlreadyInvitedError } from '../errors/already-invited.error';
import { CannotInviteYourselfError } from '../errors/cannot-invite-yourself.error';
import { Invitation, InvitationRight, InvitedResource } from '../models/invitation';
import { InvitationRepository } from '../protocols/invitation.repository';

export interface InviteInput {
  /** L'id de la nouvelle invitation, choisi par qui la demande. */
  id: string;
  /** L'adresse e-mail à inviter. */
  recipient: string;
  /** L'adresse e-mail de la personne qui invite : elle ne s'invite pas elle-même. */
  inviter: string;
  resource: InvitedResource;
  right: InvitationRight;
}

export interface InviteOutput {
  id: string;
}

/** Inviter le titulaire d'une adresse e-mail sur une ressource, avec un droit. */
export class InviteUsecase {
  constructor(private readonly repository: InvitationRepository) {}

  execute(input: InviteInput): Promise<Result<InviteOutput>> {
    return runWithResult<InviteOutput>(
      async () => {
        const invitation = new Invitation(input.id, input.recipient, input.resource, input.right);
        if (invitation.isAddressedTo(input.inviter)) throw new CannotInviteYourselfError();

        await this.repository.insert(invitation);
        return { id: invitation.id };
      },
      [CannotInviteYourselfError, AlreadyInvitedError],
      'Failed to invite',
    );
  }
}
