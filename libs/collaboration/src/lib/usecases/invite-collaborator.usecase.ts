import { IdGenerator, Result, runWithResult } from '@org/chore';
import { AlreadyCollaboratorError } from '../errors/already-collaborator.error';
import { AlreadyInvitedError } from '../errors/already-invited.error';
import { CannotInviteYourselfError } from '../errors/cannot-invite-yourself.error';
import { FailToSendInvitationError } from '../errors/fail-to-send-invitation.error';
import { NotAMainObjectiveError } from '../errors/not-a-main-objective.error';
import { ObjectiveNotFoundError } from '../errors/objective-not-found.error';
import { normalizeEmail } from '../models/email-address';
import { InvitationOutput, toInvitationOutput } from '../mappers/invitation-output.mapper';
import { Invitation } from '../models/invitation';
import { CollaborationRight } from '../models/right';
import { CollaborationRepository } from '../protocols/collaboration.repository';
import { InvitationEmail, InvitationMailer } from '../protocols/invitation-mailer';
import { PeopleDirectory } from '../protocols/people-directory';
import { TreeLocator } from '../protocols/tree-locator';
import { requireOwnedObjective } from './owned-objective';

export interface InviteCollaboratorInput {
  /** L'objectif principal à partager. */
  objectiveId: string;
  /** L'adresse invitée, telle que le propriétaire l'a écrite. */
  email: string;
  /** Le droit proposé. */
  right: CollaborationRight;
  ownerId: string;
}

/**
 * Inviter une adresse e-mail à collaborer à son objectif principal, avec un droit.
 *
 * Dans l'ordre : l'objectif doit être à la personne, être principal, et l'adresse ne doit être ni la
 * sienne, ni déjà invitée sur cet objectif, ni celle d'un collaborateur. L'invitation est alors
 * enregistrée. Si aucun compte confirmé n'a l'adresse, un e-mail l'invite à rejoindre Apex ; s'il
 * ne part pas, l'invitation est défaite et le geste échoue. Un compte existant ne reçoit pas
 * d'e-mail : il voit l'invitation dans l'application.
 *
 * La réponse est la même que l'adresse ait un compte ou non : le geste ne sert pas à savoir qui est
 * inscrit. Personne ne devient collaborateur ici : il faut que l'invité accepte.
 */
export class InviteCollaboratorUsecase {
  constructor(
    private readonly trees: TreeLocator,
    private readonly repository: CollaborationRepository,
    private readonly people: PeopleDirectory,
    private readonly mailer: InvitationMailer,
    private readonly idGenerator: IdGenerator,
  ) {}

  execute(input: InviteCollaboratorInput): Promise<Result<InvitationOutput>> {
    return runWithResult<InvitationOutput>(
      async () => {
        const { objectiveId, right, ownerId } = input;
        const email = normalizeEmail(input.email);

        const tree = await requireOwnedObjective(this.trees, objectiveId, ownerId);
        if (tree.kind !== 'main-objective') {
          throw new NotAMainObjectiveError(objectiveId);
        }

        const owner = await this.people.findById(ownerId);
        if (!owner) {
          throw new Error(`No account found for the owner ${ownerId}`);
        }
        if (normalizeEmail(owner.email) === email) {
          throw new CannotInviteYourselfError();
        }

        if (await this.repository.findInvitationByEmail(objectiveId, email, ownerId)) {
          throw new AlreadyInvitedError(objectiveId);
        }

        const account = await this.people.findConfirmedByEmail(email);
        if (account && (await this.repository.findCollaboration(objectiveId, account.id))) {
          throw new AlreadyCollaboratorError(objectiveId);
        }

        const invitation = await this.repository.insertInvitation(
          { id: this.idGenerator.generateId(), objectiveId, email, right },
          ownerId,
        );

        if (!account) {
          await this.sendOrUndo(invitation, ownerId, {
            to: email,
            invitedBy: { name: owner.name, email: owner.email },
            objectiveTitle: tree.mainObjectiveTitle,
          });
        }

        return toInvitationOutput(invitation);
      },
      [
        ObjectiveNotFoundError,
        NotAMainObjectiveError,
        CannotInviteYourselfError,
        AlreadyInvitedError,
        AlreadyCollaboratorError,
        FailToSendInvitationError,
      ],
      'Failed to invite collaborator',
    );
  }

  /** Sans son e-mail, l'invité sans compte ne saurait rien de l'invitation : elle ne reste pas. */
  private async sendOrUndo(invitation: Invitation, ownerId: string, email: InvitationEmail): Promise<void> {
    try {
      await this.mailer.send(email);
    } catch {
      await this.repository.deleteInvitation(invitation.id, invitation.objectiveId, ownerId);
      throw new FailToSendInvitationError();
    }
  }
}
