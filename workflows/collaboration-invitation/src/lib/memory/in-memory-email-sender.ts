import { EmailSender, OutgoingEmail } from '../workflow/actors.protocols';

/**
 * Une boîte d'envoi en mémoire : les e-mails y restent au lieu de partir. Pour le développement
 * (`INVITATION_MAILER=memory`) et les tests, sans service d'e-mail.
 */
export class InMemoryEmailSender extends EmailSender {
  /** Les e-mails « envoyés », dans l'ordre. */
  readonly outbox: OutgoingEmail[] = [];

  /** La panne que rencontrera chaque envoi, tant qu'elle est posée : le service d'e-mail est en panne. */
  failure: Error | null = null;

  async send(email: OutgoingEmail): Promise<void> {
    if (this.failure) throw this.failure;
    this.outbox.push(email);
  }
}
