import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { ResendEmailSender } from './resend-email-sender';

type ReceivedRequest = {
  method?: string;
  url?: string;
  authorization?: string;
  contentType?: string;
  body: { from: string; to: string[]; subject: string; text: string; html: string };
};

type PreparedReply = { status: number; contentType?: string; body: string; delayMs?: number };

const invitation = {
  to: 'nouveau@apex.test',
  subject: 'Alice Martin vous invite à collaborer sur Apex',
  text: 'Alice Martin vous invite à collaborer à son objectif « Courir un marathon ».',
  html: '<p>Alice Martin vous invite à collaborer à son objectif « Courir un marathon ».</p>',
};

/**
 * Le vrai adaptateur face à un faux serveur Resend : ce qui part sur le réseau (adresse, en-tête de
 * la clé, corps) et la lecture de vraies réponses HTTP, succès comme refus. Seule la réponse est
 * simulée : aucun e-mail ne part.
 */
describe("Envoi d'un e-mail par Resend (serveur simulé)", () => {
  let server: Server;
  let baseUrl: string;
  const received: ReceivedRequest[] = [];
  let reply: PreparedReply = { status: 200, body: '{}' };

  const sender = (options: { timeoutMs?: number } = {}) =>
    new ResendEmailSender(
      {
        apiKey: 're_cle_de_test',
        from: 'Apex <invitations@apex.test>',
      },
      { baseUrl, ...options },
    );

  beforeAll(async () => {
    server = createServer((request, response) => {
      let raw = '';
      request.on('data', (chunk) => (raw += chunk));
      request.on('end', () => {
        received.push({
          method: request.method,
          url: request.url,
          authorization: request.headers.authorization,
          contentType: request.headers['content-type'],
          body: raw ? JSON.parse(raw) : undefined,
        });
        const { status, contentType, body, delayMs } = reply;
        setTimeout(() => {
          response.writeHead(status, { 'content-type': contentType ?? 'application/json' });
          response.end(body);
        }, delayMs ?? 0);
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  beforeEach(() => {
    received.length = 0;
    reply = { status: 200, body: JSON.stringify({ id: '49a3999c-0ce1-4ea6-ab68-afcd6dc2e794' }) };
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => vi.restoreAllMocks());

  it("envoie l'e-mail à l'adresse invitée, avec la clé en Bearer et l'expéditeur configuré", async () => {
    await expect(sender().send(invitation)).resolves.toBeUndefined();

    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({
      method: 'POST',
      url: '/emails',
      authorization: 'Bearer re_cle_de_test',
      contentType: 'application/json',
      body: { from: 'Apex <invitations@apex.test>', to: ['nouveau@apex.test'] },
    });
  });

  it("envoie l'e-mail tel qu'il a été rédigé, sans rien y changer", async () => {
    await sender().send(invitation);

    expect(received[0].body).toEqual({
      from: 'Apex <invitations@apex.test>',
      to: ['nouveau@apex.test'],
      subject: invitation.subject,
      text: invitation.text,
      html: invitation.html,
    });
  });

  it("échoue quand Resend refuse l'envoi : le statut, le code et le message de Resend, jamais la clé", async () => {
    reply = {
      status: 403,
      body: JSON.stringify({
        statusCode: 403,
        name: 'validation_error',
        message: 'The apex.test domain is not verified. Please, add and verify your domain.',
      }),
    };

    const failure = await sender()
      .send(invitation)
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toBe(
      'Resend refused the e-mail (HTTP 403, validation_error): ' +
        'The apex.test domain is not verified. Please, add and verify your domain.',
    );
    expect((failure as Error).message).not.toContain('re_cle_de_test');
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('HTTP 403, validation_error'));
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain('re_cle_de_test');
  });

  it("cite le corps d'une réponse qui n'a pas la forme attendue, tronqué", async () => {
    reply = {
      status: 502,
      contentType: 'text/html',
      body: `<html><title>502 Bad Gateway</title>${'x'.repeat(1000)}</html>`,
    };

    const failure = (await sender()
      .send(invitation)
      .catch((error: unknown) => error)) as Error;

    expect(failure.message).toMatch(
      /^Resend refused the e-mail \(HTTP 502\): <html><title>502 Bad Gateway/,
    );
    expect(failure.message.length).toBeLessThan(450);
  });

  it('échoue quand Resend ne répond pas à temps, sans attendre indéfiniment', async () => {
    reply = { status: 200, body: '{}', delayMs: 400 };

    await expect(sender({ timeoutMs: 50 }).send(invitation)).rejects.toThrow(
      /^Resend could not be reached for the e-mail/,
    );
  });

  it('échoue quand Resend est injoignable', async () => {
    const unreachable = new ResendEmailSender(
      { apiKey: 're_cle_de_test', from: 'Apex <invitations@apex.test>' },
      { baseUrl: 'http://127.0.0.1:1' },
    );

    await expect(unreachable.send(invitation)).rejects.toThrow(
      /^Resend could not be reached for the e-mail/,
    );
  });
});
