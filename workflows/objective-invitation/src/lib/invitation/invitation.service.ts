import type { Result } from '@org/chore';
import { InviteUsecase } from '@org/invitation';
import { IInvitationActor, InviteToObjectiveInput } from '../workflow/actors.protocols';

/**
 * L'acteur invitation du workflow, branché sur la commande « inviter » de `@org/invitation`. C'est ici qu'un
 * objectif devient une ressource, la seule chose que ce domaine connaisse.
 */
export class InvitationService implements IInvitationActor {
  constructor(private readonly inviteCommand: InviteUsecase) {}

  invite({
    invitationId,
    objectiveId,
    ...invitation
  }: InviteToObjectiveInput): Promise<Result<{ id: string }>> {
    return this.inviteCommand.execute({
      id: invitationId,
      resource: { type: 'objective', id: objectiveId },
      ...invitation,
    });
  }
}
