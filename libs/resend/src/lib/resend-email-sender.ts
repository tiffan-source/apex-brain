import { Email, EmailSender } from '@org/email';

export type ResendConfig = {
  apiKey: string;
  /** L'expéditeur, à une adresse d'un domaine vérifié chez Resend : `Apex <invitations@exemple.com>`. */
  from: string;
  /** Un faux serveur, dans les tests. */
  baseUrl?: string;
  timeoutMs?: number;
};

/** L'envoi d'e-mails par l'API HTTP de Resend (https://resend.com/docs/api-reference/introduction). */
export class ResendEmailSender extends EmailSender {
  constructor(private readonly config: ResendConfig) {
    super();
  }

  async send({ to, subject, text, html, idempotencyKey }: Email): Promise<void> {
    const { apiKey, from, baseUrl = 'https://api.resend.com', timeoutMs = 10_000 } = this.config;
    const response = await fetch(`${baseUrl}/emails`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': idempotencyKey,
        // Resend refuse une requête sans cet en-tête.
        'User-Agent': 'apex-brain',
      },
      body: JSON.stringify({ from, to: [to], subject, text, html }),
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!response.ok) {
      throw new Error(`Resend refused the email: ${response.status} ${await errorTypeOf(response)}`);
    }
  }
}

/** Le type de l'erreur, jamais son message : il peut citer une adresse, et finirait dans les journaux. */
const errorTypeOf = async (response: Response): Promise<string> => {
  const body: unknown = await response.json().catch(() => null);
  const name = body && typeof body === 'object' && 'name' in body ? body.name : undefined;
  return typeof name === 'string' ? name : 'unknown_error';
};
