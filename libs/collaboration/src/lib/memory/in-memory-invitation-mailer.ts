import { InvitationEmail, InvitationMailer } from '../protocols/invitation-mailer';

/**
 * Une boîte d'envoi en mémoire : les e-mails d'invitation y restent au lieu de partir. Pour le
 * développement (`INVITATION_MAILER=memory`) et les tests, sans service d'e-mail.
 */
export class InMemoryInvitationMailer extends InvitationMailer {
  /** Les e-mails « envoyés », dans l'ordre. */
  readonly outbox: InvitationEmail[] = [];

  /** La panne que rencontrera chaque envoi, tant qu'elle est posée : le service d'e-mail est en panne. */
  failure: Error | null = null;

  async send(email: InvitationEmail): Promise<void> {
    if (this.failure) throw this.failure;
    this.outbox.push(email);
  }
}
