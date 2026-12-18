import {
  ComposedEmail,
  InvitationEmailComposer,
  InvitationEmailContent,
} from '../protocols/invitation-email-composer';

/**
 * Une rédaction fixe, sans modèle à régler : pour le développement (`INVITATION_MAILER=memory`) et
 * les tests, où l'e-mail ne part pas. Elle reprend ce qu'on lui donne tel quel, sans rien neutraliser.
 */
export class InMemoryInvitationEmailComposer extends InvitationEmailComposer {
  /** La panne que rencontrera chaque rédaction, tant qu'elle est posée : le modèle est introuvable. */
  failure: Error | null = null;

  async compose({ invitedBy, objectiveTitle }: InvitationEmailContent): Promise<ComposedEmail> {
    if (this.failure) throw this.failure;

    const sentence = `${invitedBy.name} (${invitedBy.email}) vous invite à collaborer à son objectif « ${objectiveTitle} » sur Apex.`;
    return {
      subject: `${invitedBy.name} vous invite à collaborer sur Apex`,
      text: sentence,
      html: `<p>${sentence}</p>`,
    };
  }
}
