import { compose, EmailSender } from '@org/email';
import { IEmailActor, InviteToJoinInput } from '../workflow/actors.protocols';
import { INVITE_TO_JOIN_TEMPLATE } from './invite-to-join.template';

/** L'acteur e-mail du workflow, branché sur `@org/email` : il choisit le template, le fait remplir et l'envoie. */
export class EmailService implements IEmailActor {
  constructor(private readonly emailSender: EmailSender) {}

  async inviteToJoin({ invitationId, recipient }: InviteToJoinInput): Promise<void> {
    await this.emailSender.send({
      ...compose(INVITE_TO_JOIN_TEMPLATE),
      to: recipient,
      idempotencyKey: `objective-invitation/${invitationId}`,
    });
  }
}
