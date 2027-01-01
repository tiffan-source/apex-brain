/** Un e-mail à envoyer. L'expéditeur est un réglage de l'adaptateur. */
export interface Email {
  to: string;
  subject: string;
  text: string;
  html: string;
  /** Le même e-mail garde la même clé : le renvoyer après une coupure n'en fait pas arriver deux. */
  idempotencyKey: string;
}

/**
 * L'envoi d'e-mails, un mécanisme transversal : il ne sait pas ce qu'un message raconte, ni pourquoi il part.
 *
 * La promesse aboutit quand le service d'envoi a pris le message, ce qui ne dit pas qu'il est arrivé. Un refus ou
 * une panne lève une erreur, dont le message, journalisé, ne donne pas l'adresse.
 */
export abstract class EmailSender {
  abstract send(email: Email): Promise<void>;
}
