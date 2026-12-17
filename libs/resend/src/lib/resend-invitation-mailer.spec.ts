import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { ResendInvitationMailer } from './resend-invitation-mailer';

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
  invitedBy: { name: 'Alice Martin', email: 'alice@apex.test' },
  objectiveTitle: 'Courir un marathon',
};

/**
 * Le vrai adaptateur face à un faux serveur Resend : ce qui part sur le réseau (adresse, en-tête de
 * la clé, corps) et la lecture de vraies réponses HTTP, succès comme refus. Seule la réponse est
 * simulée : aucun e-mail ne part.
 */
describe("E-mail d'invitation par Resend (serveur simulé)", () => {
  let server: Server;
  let baseUrl: string;
  const received: ReceivedRequest[] = [];
  let reply: PreparedReply = { status: 200, body: '{}' };

  const mailer = (options: { timeoutMs?: number } = {}) =>
    new ResendInvitationMailer(
      {
        apiKey: 're_cle_de_test',
        from: 'Apex <invitations@apex.test>',
        webClientUrl: 'https://apex.test/app',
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
    await expect(mailer().send(invitation)).resolves.toBeUndefined();

    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({
      method: 'POST',
      url: '/emails',
      authorization: 'Bearer re_cle_de_test',
      contentType: 'application/json',
      body: { from: 'Apex <invitations@apex.test>', to: ['nouveau@apex.test'] },
    });
  });

  it('dit qui invite et sur quel objectif, et invite à rejoindre Apex par le lien du client web', async () => {
    await mailer().send(invitation);

    const { subject, text, html } = received[0].body;
    expect(subject).toBe('Alice Martin vous invite à collaborer sur Apex');
    for (const body of [text, html]) {
      expect(body).toContain('Alice Martin');
      expect(body).toContain('alice@apex.test');
      expect(body).toContain('Courir un marathon');
      expect(body).toContain('https://apex.test/app');
    }
    expect(html).toContain('<a href="https://apex.test/app"');
  });

  it("ne répète pas l'adresse du propriétaire qui n'a pas donné de nom", async () => {
    await mailer().send({ ...invitation, invitedBy: { name: 'alice@apex.test', email: 'alice@apex.test' } });

    const { subject, text } = received[0].body;
    expect(subject).toBe('alice@apex.test vous invite à collaborer sur Apex');
    expect(text.match(/alice@apex\.test/g)).toHaveLength(1);
  });

  it("neutralise le HTML d'un titre ou d'un nom, et garde le sujet sur une ligne", async () => {
    await mailer().send({
      to: 'nouveau@apex.test',
      invitedBy: { name: 'Mallory <b>&\r\nBcc: tout@le.monde', email: 'mallory@apex.test' },
      objectiveTitle: '<script>alert("x")</script> & <img src=x onerror=1>',
    });

    const { subject, text, html } = received[0].body;
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<b>');
    expect(html).toContain(
      '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &lt;img src=x onerror=1&gt;',
    );
    // Le texte brut, lui, dit le titre tel quel.
    expect(text).toContain('<script>alert("x")</script> & <img src=x onerror=1>');
    expect(subject).toBe('Mallory <b>& Bcc: tout@le.monde vous invite à collaborer sur Apex');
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

    const failure = await mailer()
      .send(invitation)
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toBe(
      'Resend refused the invitation e-mail (HTTP 403, validation_error): ' +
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

    const failure = (await mailer()
      .send(invitation)
      .catch((error: unknown) => error)) as Error;

    expect(failure.message).toMatch(
      /^Resend refused the invitation e-mail \(HTTP 502\): <html><title>502 Bad Gateway/,
    );
    expect(failure.message.length).toBeLessThan(450);
  });

  it('échoue quand Resend ne répond pas à temps, sans attendre indéfiniment', async () => {
    reply = { status: 200, body: '{}', delayMs: 400 };

    await expect(mailer({ timeoutMs: 50 }).send(invitation)).rejects.toThrow(
      /^Resend could not be reached for the invitation e-mail/,
    );
  });

  it('échoue quand Resend est injoignable', async () => {
    const unreachable = new ResendInvitationMailer(
      { apiKey: 're_cle_de_test', from: 'Apex <invitations@apex.test>', webClientUrl: 'https://apex.test' },
      { baseUrl: 'http://127.0.0.1:1' },
    );

    await expect(unreachable.send(invitation)).rejects.toThrow(
      /^Resend could not be reached for the invitation e-mail/,
    );
  });
});
