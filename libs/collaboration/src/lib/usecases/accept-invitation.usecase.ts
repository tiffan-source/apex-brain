import { Result, runWithResult } from '@org/chore';
import { InvitationNotFoundError } from '../errors/invitation-not-found.error';
import { normalizeEmail } from '../models/email-address';
import { CollaborationRight } from '../models/right';
import { CollaborationRepository } from '../protocols/collaboration.repository';

export interface AcceptInvitationInput {
  invitationId: string;
  /** La personne qui accepte. */
  inviteeId: string;
  /** L'adresse de son compte, celle de la personne connectée : jamais lue dans le corps de la requête. */
  inviteeEmail: string;
}

/** Ce que l'invité vient de rejoindre : l'objectif partagé, et son droit. */
export type AcceptInvitationOutput = {
  objectiveId: string;
  right: CollaborationRight;
};

/**
 * Accepter une invitation : l'invité devient collaborateur de l'objectif, avec le droit proposé.
 *
 * L'invitation doit être faite à l'adresse du compte de la personne ; toute autre lui est
 * introuvable. Elle devient une collaboration en une seule opération : deux acceptations
 * simultanées ne créent pas deux collaborations.
 */
export class AcceptInvitationUsecase {
  constructor(
    private readonly repository: CollaborationRepository,
  ) {}

  execute(input: AcceptInvitationInput): Promise<Result<AcceptInvitationOutput>> {
    return runWithResult<AcceptInvitationOutput>(
      async () => {
        const { invitationId, inviteeId } = input;
        const invitee = { id: inviteeId, email: normalizeEmail(input.inviteeEmail) };

        const collaboration = await this.repository.acceptInvitation(invitationId, invitee);
        if (!collaboration) {
          throw new InvitationNotFoundError(invitationId);
        }

        return { objectiveId: collaboration.objectiveId, right: collaboration.right };
      },
      [InvitationNotFoundError],
      'Failed to accept invitation',
    );
  }
}
