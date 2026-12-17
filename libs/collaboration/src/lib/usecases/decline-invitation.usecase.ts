import { Result, runWithResult } from '@org/chore';
import { InvitationNotFoundError } from '../errors/invitation-not-found.error';
import { CollaborationRepository } from '../protocols/collaboration.repository';
import { PeopleDirectory } from '../protocols/people-directory';
import { requireInvitee } from './invitee';

export interface DeclineInvitationInput {
  invitationId: string;
  /** La personne qui refuse. */
  inviteeId: string;
}

/**
 * Refuser une invitation : elle disparaît, et personne ne devient collaborateur. Comme pour
 * accepter, l'invitation doit être faite à l'adresse confirmée de la personne. Le propriétaire peut
 * inviter de nouveau la même adresse.
 */
export class DeclineInvitationUsecase {
  constructor(
    private readonly repository: CollaborationRepository,
    private readonly people: PeopleDirectory,
  ) {}

  execute(input: DeclineInvitationInput): Promise<Result<void>> {
    return runWithResult<void>(
      async () => {
        const { invitationId, inviteeId } = input;

        const invitee = await requireInvitee(this.people, inviteeId, invitationId);

        if (!(await this.repository.deleteInvitationSentTo(invitationId, invitee.email))) {
          throw new InvitationNotFoundError(invitationId);
        }
      },
      [InvitationNotFoundError],
      'Failed to decline invitation',
    );
  }
}
