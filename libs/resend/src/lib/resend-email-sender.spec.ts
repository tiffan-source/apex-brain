import { createServer, IncomingHttpHeaders, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { ResendEmailSender } from './resend-email-sender';

/** Le vrai adaptateur face à un faux serveur Resend : aucun e-mail ne part. */
describe('ResendEmailSender (serveur simulé)', () => {
  let server: Server;
  let baseUrl: string;
  let received: { method?: string; url?: string; headers: IncomingHttpHeaders; body: unknown }[];
  /** `null` : le serveur ne répond jamais. */
  let reply: { status: number; body: string } | null;

  beforeEach(async () => {
    received = [];
    reply = { status: 200, body: '{"id":"49a3999c"}' };
    server = createServer((request, response) => {
      let raw = '';
      request.on('data', (chunk) => (raw += chunk));
      request.on('end', () => {
        const { method, url, headers } = request;
        received.push({ method, url, headers, body: JSON.parse(raw) });
        if (reply) response.writeHead(reply.status, { 'content-type': 'application/json' }).end(reply.body);
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(() => {
    server.closeAllConnections();
    return new Promise<void>((resolve) => server.close(() => resolve()));
  });

  const send = (timeoutMs?: number) =>
    new ResendEmailSender({ apiKey: 're_test', from: 'Apex <apex@apex.test>', baseUrl, timeoutMs }).send({
      to: 'chloe@apex.test',
      subject: 'Bonjour',
      text: 'Bonjour Chloé',
      html: '<p>Bonjour Chloé</p>',
      idempotencyKey: 'objective-invitation/i1',
    });

  it("confie l'e-mail à Resend, avec la clé et la clé d'idempotence", async () => {
    await send();

    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({
      method: 'POST',
      url: '/emails',
      headers: {
        authorization: 'Bearer re_test',
        'idempotency-key': 'objective-invitation/i1',
        'user-agent': 'apex-brain',
      },
    });
    expect(received[0].body).toEqual({
      from: 'Apex <apex@apex.test>',
      to: ['chloe@apex.test'],
      subject: 'Bonjour',
      text: 'Bonjour Chloé',
      html: '<p>Bonjour Chloé</p>',
    });
  });

  it("lève une erreur quand Resend refuse, sans l'adresse que son message peut citer", async () => {
    reply = {
      status: 403,
      body: JSON.stringify({ name: 'validation_error', message: 'Cannot send to chloe@apex.test' }),
    };

    await expect(send()).rejects.toThrow(/^Resend refused the email: 403 validation_error$/);
  });

  it("lève une erreur même quand le refus n'est pas du JSON", async () => {
    reply = { status: 502, body: '<html>Bad gateway</html>' };

    await expect(send()).rejects.toThrow('502 unknown_error');
  });

  it("n'attend pas indéfiniment une réponse qui ne vient pas", async () => {
    reply = null;

    await expect(send(50)).rejects.toThrow(/timeout/i);
  });
});
