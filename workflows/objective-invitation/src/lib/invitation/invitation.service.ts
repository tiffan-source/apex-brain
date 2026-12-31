import {
  AddInvitationCommand,
  GetInvitationQuery,
  Invitation,
  RemoveInvitationCommand,
} from '@org/invitation';
import {
  IInvitationActor,
  InviteToObjectiveInput,
  InviteToObjectiveResult,
  PendingInvitation,
} from '../workflow/actors.protocols';

/** Le type de ressource d'un objectif, pour le domaine invitation. */
const OBJECTIVE = 'objective';

/**
 * L'acteur invitation des workflows, branché sur `@org/invitation`. C'est ici qu'un objectif devient une
 * ressource, la seule chose que ce domaine connaisse.
 */
export class InvitationService implements IInvitationActor {
  constructor(
    private readonly addInvitation: AddInvitationCommand,
    private readonly getInvitation: GetInvitationQuery,
    private readonly removeInvitationCommand: RemoveInvitationCommand,
  ) {}

  async invite(input: InviteToObjectiveInput): Promise<InviteToObjectiveResult> {
    const output = await this.addInvitation.execute(
      new Invitation(
        input.invitationId,
        input.recipient,
        { type: OBJECTIVE, id: input.objectiveId },
        input.right,
      ),
    );

    if (output.added) return 'invited';
    return output.reason === 'resourceNotFound' ? 'objectiveNotFound' : 'alreadyInvited';
  }

  async findInvitation(invitationId: string): Promise<PendingInvitation | null> {
    const invitation = await this.getInvitation.execute({ invitationId });
    if (invitation?.resource.type !== OBJECTIVE) return null;

    const { recipient, resource, right } = invitation;
    return { objectiveId: resource.id, recipient, right };
  }

  removeInvitation(invitationId: string): Promise<void> {
    return this.removeInvitationCommand.execute({ invitationId });
  }
}
