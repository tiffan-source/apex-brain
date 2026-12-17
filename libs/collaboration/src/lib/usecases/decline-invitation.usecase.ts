import { Result, runWithResult } from '@org/chore';
import { InvitationNotFoundError } from '../errors/invitation-not-found.error';
import { normalizeEmail } from '../models/email-address';
import { CollaborationRepository } from '../protocols/collaboration.repository';

export interface DeclineInvitationInput {
  invitationId: string;
  /** La personne qui refuse. */
  inviteeId: string;
  /** L'adresse de son compte, celle de la personne connectée : jamais lue dans le corps de la requête. */
  inviteeEmail: string;
}

/**
 * Refuser une invitation : elle disparaît, et personne ne devient collaborateur. Comme pour
 * accepter, l'invitation doit être faite à l'adresse du compte de la personne. Le propriétaire peut
 * inviter de nouveau la même adresse.
 */
export class DeclineInvitationUsecase {
  constructor(
    private readonly repository: CollaborationRepository,
  ) {}

  execute(input: DeclineInvitationInput): Promise<Result<void>> {
    return runWithResult<void>(
      async () => {
        const { invitationId, inviteeId } = input;
        const invitee = { id: inviteeId, email: normalizeEmail(input.inviteeEmail) };

        if (!(await this.repository.deleteInvitationSentTo(invitationId, invitee.email))) {
          throw new InvitationNotFoundError(invitationId);
        }
      },
      [InvitationNotFoundError],
      'Failed to decline invitation',
    );
  }
}
