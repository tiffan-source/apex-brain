import { EmailSender } from '@org/email';
import { IEmailActor, InviteToJoinInput } from '../workflow/actors.protocols';

/**
 * L'acteur e-mail du workflow, branché sur `@org/email` : c'est ici que s'écrit le message.
 *
 * Il ne nomme ni l'objectif, ni qui invite : l'invité les verra dans l'application, une fois son adresse confirmée.
 */
export class EmailService implements IEmailActor {
  constructor(
    private readonly emailSender: EmailSender,
    /** L'adresse du client web, où l'on crée son compte. */
    private readonly webAppUrl: string,
  ) {}

  inviteToJoin({ invitationId, recipient }: InviteToJoinInput): Promise<void> {
    const invitation = 'Quelqu’un vous invite à collaborer à un objectif dans Apex.';
    const instructions =
      'Créez votre compte avec cette adresse e-mail et confirmez-la : vous pourrez alors répondre à l’invitation.';
    const ignore = 'Si vous n’attendiez pas cette invitation, ignorez ce message.';

    return this.emailSender.send({
      to: recipient,
      subject: 'Vous êtes invité à rejoindre Apex',
      text: [invitation, instructions, this.webAppUrl, ignore].join('\n\n'),
      html: [
        `<p>${invitation}</p>`,
        `<p>${instructions}</p>`,
        `<p><a href="${this.webAppUrl}">Rejoindre Apex</a></p>`,
        `<p>${ignore}</p>`,
      ].join('\n'),
      idempotencyKey: `objective-invitation/${invitationId}`,
    });
  }
}
