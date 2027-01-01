import { EmailTemplate } from '@org/email';

/**
 * L'e-mail qui invite le titulaire d'une adresse sans compte à rejoindre Apex.
 *
 * Il ne nomme ni l'objectif, ni qui invite : l'invité les verra dans l'application, une fois son adresse confirmée.
 */
export const INVITE_TO_JOIN_TEMPLATE: EmailTemplate = {
  subject: 'Vous êtes invité à rejoindre Apex',
  text: `Quelqu’un vous invite à collaborer à un objectif dans Apex.

Créez votre compte avec cette adresse e-mail et confirmez-la : vous pourrez alors répondre à l’invitation.

https://todo-30edf.web.app/

Si vous n’attendiez pas cette invitation, ignorez ce message.`,
  html: `<p>Quelqu’un vous invite à collaborer à un objectif dans Apex.</p>
<p>Créez votre compte avec cette adresse e-mail et confirmez-la : vous pourrez alors répondre à l’invitation.</p>
<p><a href="https://todo-30edf.web.app/">Rejoindre Apex</a></p>
<p>Si vous n’attendiez pas cette invitation, ignorez ce message.</p>`,
};
