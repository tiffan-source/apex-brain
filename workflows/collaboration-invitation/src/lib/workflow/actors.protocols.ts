// Les ports de la machine qui ne sont ceux d'aucun domaine : le workflow les déclare lui-même, et
// l'infrastructure les implémente. L'objectif et la collaboration, eux, se lisent par les ports de
// leurs domaines (`@org/objective`, `@org/collaboration`).

// #region account protocols

/**
 * Ce que le workflow demande aux comptes d'Apex : le compte qui porte une adresse, s'il y en a un. Il
 * n'en lit rien d'autre. Confirmer qu'une adresse appartient à son titulaire est l'affaire du
 * fournisseur d'identité, pas de l'invitation.
 */
export abstract class AccountLookup {
  /**
   * L'id du compte de cette adresse, sans tenir compte de la casse ni des espaces autour ; `null` si
   * aucun compte ne la porte.
   */
  abstract findIdByEmail(email: string): Promise<string | null>;
}

// #endregion

// #region e-mail protocols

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

// #endregion
