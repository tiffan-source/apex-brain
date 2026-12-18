import {
  ComposedEmail,
  InvitationEmailComposer,
  InvitationEmailContent,
} from '@org/collaboration-invitation';

const COLLECTION = 'email-templates';
const DOCUMENT = 'collaboration-invitation';
const PATH = `${COLLECTION}/${DOCUMENT}`;

/** Le strict nécessaire de Firestore pour lire un modèle, remplaçable dans les tests. */
export interface EmailTemplateDocuments {
  collection(name: string): {
    doc(id: string): {
      get(): Promise<{ exists: boolean; data(): Record<string, unknown> | undefined }>;
    };
  };
}

/** Les variables qu'un modèle peut écrire, `{{nom}}`. Toute autre est une faute de saisie. */
const VARIABLES = ['inviter', 'inviterName', 'inviterEmail', 'objectiveTitle'] as const;
type Variable = (typeof VARIABLES)[number];

const PLACEHOLDER = /\{\{\s*([^{}\s]+)\s*\}\}/g;

/**
 * L'e-mail d'invitation rédigé d'après son modèle dans Firestore : le document
 * `email-templates/collaboration-invitation`, `{ subject, text, html }`. Il se règle à la main dans
 * la console, lien vers le client web compris, et il est relu à chaque invitation, sans cache.
 *
 * Le modèle est de confiance ; ce que les personnes ont écrit (le nom du propriétaire, le titre de
 * l'objectif) ne l'est pas : chaque valeur tient sur une ligne, elle est échappée dans le HTML, et
 * elle est posée en une seule passe, si bien qu'un `{{…}}` écrit dans un titre reste du texte.
 *
 * Un modèle absent ou mal saisi (champ manquant ou vide, variable inconnue) est une erreur qui nomme
 * le document, jamais un e-mail deviné.
 */
export class FirebaseInvitationEmailComposer extends InvitationEmailComposer {
  constructor(private readonly firebase: { db: EmailTemplateDocuments }) {
    super();
  }

  async compose({ invitedBy, objectiveTitle }: InvitationEmailContent): Promise<ComposedEmail> {
    const template = await this.read();

    const name = singleLine(invitedBy.name);
    const email = singleLine(invitedBy.email);
    const values: Record<Variable, string> = {
      // Sans nom donné, le nom affiché est déjà l'adresse : on ne l'écrit qu'une fois.
      inviter: name === email ? email : `${name} (${email})`,
      inviterName: name,
      inviterEmail: email,
      objectiveTitle: singleLine(objectiveTitle),
    };

    return {
      subject: singleLine(fill(template.subject, 'subject', values)),
      text: fill(template.text, 'text', values),
      html: fill(template.html, 'html', values, escapeHtml),
    };
  }

  private async read(): Promise<ComposedEmail> {
    const snapshot = await this.firebase.db.collection(COLLECTION).doc(DOCUMENT).get();
    const data = snapshot.exists ? snapshot.data() : undefined;
    if (!data) {
      throw new Error(`Missing invitation e-mail template: no document ${PATH}`);
    }

    const { subject, text, html } = data;
    const missing = Object.entries({ subject, text, html })
      .filter(([, value]) => typeof value !== 'string' || value.trim() === '')
      .map(([field]) => field);
    if (missing.length > 0) {
      throw new Error(
        `Malformed invitation e-mail template in ${PATH}: expected non-empty text for ${missing.join(', ')}`,
      );
    }

    return { subject, text, html } as ComposedEmail;
  }
}

/** Remplir un champ du modèle, en une passe : une valeur posée n'est jamais relue comme modèle. */
function fill(
  template: string,
  field: keyof ComposedEmail,
  values: Record<Variable, string>,
  escape: (value: string) => string = (value) => value,
): string {
  return template.replace(PLACEHOLDER, (_match, variable: string) => {
    if (!VARIABLES.includes(variable as Variable)) {
      throw new Error(
        `Malformed invitation e-mail template in ${PATH}: unknown variable {{${variable}}} in ${field} ` +
          `(known: ${VARIABLES.join(', ')})`,
      );
    }
    return escape(values[variable as Variable]);
  });
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/** Ni saut de ligne ni autre caractère de contrôle : de quoi glisser des lignes ou des en-têtes. */
function singleLine(value: string): string {
  // eslint-disable-next-line no-control-regex
  return value.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
}
