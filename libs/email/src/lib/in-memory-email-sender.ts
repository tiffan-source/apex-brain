import { Email, EmailSender } from './email-sender';

/** Une boîte d'envoi en mémoire, pour le développement et les tests : rien ne part. */
export class InMemoryEmailSender extends EmailSender {
  readonly sent: Email[] = [];

  async send(email: Email): Promise<void> {
    if (this.sent.some(({ idempotencyKey }) => idempotencyKey === email.idempotencyKey)) return;
    this.sent.push(email);
  }
}
