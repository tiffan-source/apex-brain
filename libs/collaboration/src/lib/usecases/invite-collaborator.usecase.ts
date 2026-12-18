import { IdGenerator, Result, runWithResult } from '@org/chore';
import { AlreadyCollaboratorError } from '../errors/already-collaborator.error';
import { AlreadyInvitedError } from '../errors/already-invited.error';
import { CannotInviteYourselfError } from '../errors/cannot-invite-yourself.error';
import { FailToSendInvitationError } from '../errors/fail-to-send-invitation.error';
import { NotAMainObjectiveError } from '../errors/not-a-main-objective.error';
import { ObjectiveNotFoundError } from '../errors/objective-not-found.error';
import { normalizeEmail } from '../utils/email-address';
import { Invitation } from '../models/invitation';
import { CollaborationRight } from '../models/right';
import { AccountLookup } from '../protocols/account-lookup';
import { CollaborationRepository } from '../protocols/collaboration.repository';
import { EmailSender, OutgoingEmail } from '../protocols/email-sender';
import { InvitationEmailComposer } from '../protocols/invitation-email-composer';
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
  /** Le propriétaire tel qu'il est connecté : son nom et son adresse, que l'e-mail d'invitation montre. */
  invitedBy: { name: string; email: string };
}

/** Ce que rend l'invitation d'une adresse : l'invitation enregistrée, telle que le propriétaire la voit. */
export type InviteCollaboratorOutput = {
  id: string;
  objectiveId: string;
  /** En minuscules et sans espaces autour. */
  email: string;
  right: CollaborationRight;
  createdAt: Date;
};

/**
 * Inviter une adresse e-mail à collaborer à son objectif principal, avec un droit.
 *
 * Dans l'ordre : l'objectif doit être à la personne, être principal, et l'adresse ne doit être ni la
 * sienne, ni déjà invitée sur cet objectif, ni celle d'un collaborateur. L'invitation est alors
 * enregistrée. Si aucun compte n'a l'adresse, un e-mail l'invite à rejoindre Apex : il est rédigé
 * avant l'enregistrement (un modèle introuvable ou mal saisi n'enregistre rien et fait échouer le
 * geste) et envoyé après ; s'il ne part pas, l'invitation est défaite et le geste échoue. Un compte
 * existant ne reçoit pas d'e-mail : il voit l'invitation dans l'application.
 *
 * La réponse est la même que l'adresse ait un compte ou non : le geste ne sert pas à savoir qui est
 * inscrit. Personne ne devient collaborateur ici : il faut que l'invité accepte.
 */
export class InviteCollaboratorUsecase {
  constructor(
    private readonly trees: TreeLocator,
    private readonly repository: CollaborationRepository,
    private readonly accounts: AccountLookup,
    private readonly emailComposer: InvitationEmailComposer,
    private readonly emailSender: EmailSender,
    private readonly idGenerator: IdGenerator,
  ) {}

  execute(input: InviteCollaboratorInput): Promise<Result<InviteCollaboratorOutput>> {
    return runWithResult<InviteCollaboratorOutput>(
      async () => {
        const { objectiveId, right, ownerId, invitedBy } = input;
        const email = normalizeEmail(input.email);

        const tree = await requireOwnedObjective(this.trees, objectiveId, ownerId);
        if (tree.kind !== 'main-objective') {
          throw new NotAMainObjectiveError(objectiveId);
        }

        if (normalizeEmail(invitedBy.email) === email) {
          throw new CannotInviteYourselfError();
        }

        if (await this.repository.findInvitationByEmail(objectiveId, email, ownerId)) {
          throw new AlreadyInvitedError(objectiveId);
        }

        const accountId = await this.accounts.findIdByEmail(email);
        if (accountId && (await this.repository.findCollaboration(objectiveId, accountId))) {
          throw new AlreadyCollaboratorError(objectiveId);
        }

        const outgoing = accountId ? null : await this.writeEmail(email, invitedBy, tree.mainObjectiveTitle);

        const invitation = await this.repository.insertInvitation(
          { id: this.idGenerator.generateId(), objectiveId, email, right },
          ownerId,
        );

        if (outgoing) {
          await this.sendOrUndo(invitation, ownerId, outgoing);
        }

        return this.toOutput(invitation);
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

  private toOutput(invitation: Invitation): InviteCollaboratorOutput {
    return {
      id: invitation.id,
      objectiveId: invitation.objectiveId,
      email: invitation.email,
      right: invitation.right,
      createdAt: invitation.createdAt,
    };
  }

  /** L'e-mail de l'invité sans compte, rédigé d'après le modèle réglé hors du code. */
  private async writeEmail(
    to: string,
    invitedBy: { name: string; email: string },
    objectiveTitle: string,
  ): Promise<OutgoingEmail> {
    const composed = await this.emailComposer.compose({
      invitedBy: { name: invitedBy.name, email: invitedBy.email },
      objectiveTitle,
    });
    return { to, ...composed };
  }

  /** Sans son e-mail, l'invité sans compte ne saurait rien de l'invitation : elle ne reste pas. */
  private async sendOrUndo(invitation: Invitation, ownerId: string, email: OutgoingEmail): Promise<void> {
    try {
      await this.emailSender.send(email);
    } catch {
      await this.repository.deleteInvitation(invitation.id, invitation.objectiveId, ownerId);
      throw new FailToSendInvitationError();
    }
  }
}
