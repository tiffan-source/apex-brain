import { InvitationEmail, InvitationMailer } from '@org/collaboration';
import { renderInvitationEmail } from './invitation-email';

export type ResendConfig = {
  /** La clé de l'API Resend. Elle ne part que dans l'en-tête `Authorization`, jamais dans un journal. */
  apiKey: string;
  /** L'adresse d'expédition, sur un domaine vérifié chez Resend : `Apex <invitations@exemple.fr>`. */
  from: string;
  /** L'adresse publique du client web : le lien par lequel l'e-mail propose de rejoindre Apex. */
  webClientUrl: string;
};

export type ResendOptions = {
  /** Une autre adresse que celle de Resend : un faux serveur HTTP dans les tests. */
  baseUrl?: string;
  /** Le délai au-delà duquel l'envoi est abandonné : le geste du propriétaire n'attend pas sans fin. */
  timeoutMs?: number;
};

const RESEND_API_URL = 'https://api.resend.com';
const DEFAULT_TIMEOUT_MS = 10_000;
const MAX_DETAIL_LENGTH = 300;

/**
 * L'e-mail d'invitation, envoyé par Resend (API REST, `POST /emails`) derrière le port
 * `InvitationMailer`. Aucun SDK : un seul appel HTTP, avec le `fetch` de la plateforme.
 *
 * Un envoi qui échoue lève une erreur, et la collaboration défait alors l'invitation. La cause
 * (refus de Resend, panne du réseau, délai dépassé) est journalisée ici : le cas d'usage ne rend au
 * propriétaire qu'un code, `FAIL_TO_SEND_INVITATION`.
 */
export class ResendInvitationMailer extends InvitationMailer {
  constructor(
    private readonly config: ResendConfig,
    private readonly options: ResendOptions = {},
  ) {
    super();
  }

  async send(email: InvitationEmail): Promise<void> {
    try {
      await this.post(email);
    } catch (error) {
      const failure = error instanceof Error ? error : new Error(String(error));
      console.error(failure.message);
      throw failure;
    }
  }

  private async post(email: InvitationEmail): Promise<void> {
    const { subject, text, html } = renderInvitationEmail(email, this.config.webClientUrl);

    let response: Response;
    try {
      response = await fetch(`${this.options.baseUrl ?? RESEND_API_URL}/emails`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.config.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ from: this.config.from, to: [email.to], subject, text, html }),
        signal: AbortSignal.timeout(this.options.timeoutMs ?? DEFAULT_TIMEOUT_MS),
      });
    } catch (error) {
      throw new Error(
        `Resend could not be reached for the invitation e-mail: ${describeNetworkFailure(error)}`,
      );
    }

    if (!response.ok) {
      throw new Error(await describeRefusal(response));
    }
  }
}

/** Ce que Resend dit d'un refus : `{ statusCode, name, message }`, ou à défaut le corps brut, tronqué. */
async function describeRefusal(response: Response): Promise<string> {
  const body = (await response.text().catch(() => '')).replace(/\s+/g, ' ').trim();
  const { name, message } = parseResendError(body);

  const qualifiers = [`HTTP ${response.status}`, name].filter(Boolean).join(', ');
  const detail = message ?? (body === '' ? 'empty response body' : body);

  return `Resend refused the invitation e-mail (${qualifiers}): ${truncate(detail)}`;
}

function parseResendError(body: string): { name?: string; message?: string } {
  try {
    const parsed: unknown = JSON.parse(body);
    if (typeof parsed !== 'object' || parsed === null) return {};

    const { name, message } = parsed as Record<string, unknown>;
    return {
      name: typeof name === 'string' && name !== '' ? name : undefined,
      message: typeof message === 'string' && message !== '' ? message : undefined,
    };
  } catch {
    return {};
  }
}

/** `fetch` ne dit que « fetch failed » : la vraie raison (connexion refusée, DNS…) est dans sa cause. */
function describeNetworkFailure(error: unknown): string {
  if (!(error instanceof Error)) return String(error);

  const { cause } = error;
  return cause instanceof Error ? `${error.message} (${cause.message})` : error.message;
}

function truncate(text: string): string {
  return text.length > MAX_DETAIL_LENGTH ? `${text.slice(0, MAX_DETAIL_LENGTH)}…` : text;
}
