import { AddInvitationCommand, Invitation } from '@org/invitation';
import {
  IInvitationActor,
  InviteToObjectiveInput,
  InviteToObjectiveResult,
} from '../workflow/actors.protocols';

/**
 * L'acteur invitation du workflow, branché sur `@org/invitation`. C'est ici qu'un objectif devient une
 * ressource, la seule chose que ce domaine connaisse.
 */
export class InvitationService implements IInvitationActor {
  constructor(private readonly addInvitation: AddInvitationCommand) {}

  async invite(input: InviteToObjectiveInput): Promise<InviteToObjectiveResult> {
    const { added } = await this.addInvitation.execute(
      new Invitation(
        input.invitationId,
        input.recipient,
        { type: 'objective', id: input.objectiveId },
        input.right,
      ),
    );

    return { alreadyInvited: !added };
  }
}
