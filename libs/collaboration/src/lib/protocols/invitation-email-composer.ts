/** Ce que l'e-mail d'invitation doit dire : qui invite, et sur quel objectif. */
export type InvitationEmailContent = {
  /** Le propriétaire qui invite, tel qu'il est connecté. */
  invitedBy: { name: string; email: string };
  /** Le titre de l'objectif principal proposé. */
  objectiveTitle: string;
};

/** Un e-mail rédigé : son sujet, et son corps en texte brut et en HTML. */
export type ComposedEmail = {
  subject: string;
  text: string;
  html: string;
};

/**
 * La rédaction de l'e-mail qui invite quelqu'un sans compte à rejoindre Apex. Le texte, la mise en
 * forme et le lien vers le client web sont réglés hors du code, par l'adaptateur, qui neutralise ce
 * que les personnes ont écrit (le nom du propriétaire, le titre de l'objectif).
 */
export abstract class InvitationEmailComposer {
  /** Rédiger l'e-mail. Lève une erreur si le modèle manque ou est mal saisi : rien n'est deviné. */
  abstract compose(content: InvitationEmailContent): Promise<ComposedEmail>;
}
