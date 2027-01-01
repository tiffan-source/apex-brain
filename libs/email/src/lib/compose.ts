/** Le contenu d'un e-mail, où `{{nom}}` marque la place d'une variable. */
export interface EmailTemplate {
  subject: string;
  text: string;
  html: string;
}

/** Ce qui remplit un template. Le dictionnaire est libre : le composeur n'attend aucune clé en particulier. */
export type EmailVariables = Record<string, string | number>;

export type EmailContent = { subject: string; text: string; html: string };

const PLACEHOLDER = /\{\{\s*([^{}]+?)\s*\}\}/g;

/**
 * Remplir un template. Le composeur ne connaît ni les templates, ni leurs variables : qui écrit un e-mail apporte les deux.
 *
 * Une variable du template sans valeur lève une erreur, plutôt que de laisser partir `{{nom}}` ; une valeur que le
 * template n'utilise pas est ignorée. Dans le HTML, les valeurs sont échappées : elles y restent du texte.
 */
export const compose = (template: EmailTemplate, variables: EmailVariables = {}): EmailContent => {
  const { subject, text, html } = template;
  const missing = [subject, text, html]
    .flatMap((part) => [...part.matchAll(PLACEHOLDER)].map(([, name]) => name))
    .filter((name) => !Object.hasOwn(variables, name) || variables[name] === undefined);

  if (missing.length > 0) {
    throw new Error(`Missing email variables: ${[...new Set(missing)].join(', ')}`);
  }

  const fill = (part: string, format: (value: string) => string = (value) => value) =>
    part.replace(PLACEHOLDER, (_, name: string) => format(String(variables[name])));

  return { subject: fill(subject), text: fill(text), html: fill(html, escapeHtml) };
};

const HTML_ENTITIES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (character) => HTML_ENTITIES[character]);
