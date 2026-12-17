/** Ce que l'e-mail d'invitation doit dire : qui invite, et sur quel objectif. */
export type InvitationEmail = {
  /** L'adresse invitée, à qui l'e-mail est envoyé. */
  to: string;
  /** Le propriétaire qui invite. */
  invitedBy: { name: string; email: string };
  /** Le titre de l'objectif principal proposé. */
  objectiveTitle: string;
};

/**
 * L'envoi de l'e-mail qui invite quelqu'un sans compte à rejoindre Apex. La mise en forme et le
 * lien vers le client web sont l'affaire de l'adaptateur.
 */
export abstract class InvitationMailer {
  /** Envoyer l'e-mail. Lève une erreur s'il ne part pas : l'invitation est alors défaite. */
  abstract send(email: InvitationEmail): Promise<void>;
}
