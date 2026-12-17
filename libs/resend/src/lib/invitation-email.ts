import { InvitationEmail } from '@org/collaboration';

/** L'e-mail tel qu'il part : son sujet, et son corps en texte brut et en HTML. */
export type RenderedEmail = {
  subject: string;
  text: string;
  html: string;
};

/**
 * Rédiger l'e-mail qui invite quelqu'un sans compte à rejoindre Apex : qui invite, sur quel
 * objectif, et le lien vers le client web. Le nom du propriétaire et le titre de l'objectif sont
 * écrits par des personnes : dans le HTML ils sont neutralisés, et le sujet tient sur une ligne.
 */
export function renderInvitationEmail(email: InvitationEmail, webClientUrl: string): RenderedEmail {
  const { name, email: address } = email.invitedBy;
  // Sans nom donné, le nom affiché est déjà l'adresse : on ne l'écrit qu'une fois.
  const inviter = name === address ? address : `${name} (${address})`;
  const title = email.objectiveTitle;

  const text = [
    'Bonjour,',
    `${inviter} vous invite à collaborer à son objectif « ${title} » sur Apex.`,
    `Pour voir cette invitation, rejoignez Apex : ${webClientUrl}`,
    "Créez votre compte avec l'adresse e-mail qui reçoit ce message, puis confirmez-la : " +
      "l'invitation vous attendra dans l'application, où vous pourrez l'accepter ou la refuser.",
    "Si vous n'attendiez pas cette invitation, ignorez simplement cet e-mail.",
  ].join('\n\n');

  const link = escapeHtml(webClientUrl);
  const html = [
    '<!doctype html>',
    '<html lang="fr">',
    '<body style="margin:0;padding:24px;font-family:Helvetica,Arial,sans-serif;font-size:16px;line-height:1.5;color:#1f2933;">',
    '<p>Bonjour,</p>',
    `<p><strong>${escapeHtml(inviter)}</strong> vous invite à collaborer à son objectif ` +
      `<strong>«&nbsp;${escapeHtml(title)}&nbsp;»</strong> sur Apex.</p>`,
    `<p><a href="${link}" style="display:inline-block;padding:10px 18px;border-radius:6px;` +
      'background:#1f2933;color:#ffffff;text-decoration:none;">Rejoindre Apex</a></p>',
    "<p>Créez votre compte avec l'adresse e-mail qui reçoit ce message, puis confirmez-la : " +
      "l'invitation vous attendra dans l'application, où vous pourrez l'accepter ou la refuser.</p>",
    '<p style="font-size:13px;color:#6b7280;">Si le bouton ne fonctionne pas, copiez ce lien dans ' +
      `votre navigateur : ${link}<br>Si vous n'attendiez pas cette invitation, ignorez simplement ` +
      'cet e-mail.</p>',
    '</body>',
    '</html>',
  ].join('\n');

  return { subject: `${singleLine(name)} vous invite à collaborer sur Apex`, text, html };
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/** Un sujet ne contient ni saut de ligne ni autre caractère de contrôle. */
function singleLine(value: string): string {
  // eslint-disable-next-line no-control-regex
  return value.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
}
