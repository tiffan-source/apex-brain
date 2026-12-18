import { ComposedEmail } from './invitation-email-composer';

/** Un e-mail prêt à partir : son destinataire, et ce qu'il dit. */
export type OutgoingEmail = ComposedEmail & {
  /** L'adresse à qui l'e-mail est envoyé. */
  to: string;
};

/** L'envoi d'un e-mail déjà rédigé, tel quel. L'expéditeur est l'affaire de l'adaptateur. */
export abstract class EmailSender {
  /** Envoyer l'e-mail. Lève une erreur s'il ne part pas. */
  abstract send(email: OutgoingEmail): Promise<void>;
}
