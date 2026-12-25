import { Controller, Get, Module } from '@nestjs/common';
import { RequiresAccess } from '../src/authorization/authorization.guard';
import type { TestApp } from './support/test-app';
import { createTestApp } from './support/test-app';

/**
 * Une route qui n'existe que dans ce test, sur une autre ressource que l'objectif : la garde n'en connaît
 * aucune. L'exigence est posée sur le contrôleur ; la route des participants la pose sur sa méthode.
 */
@RequiresAccess({ resource: 'conversation', relation: 'can_read', idParam: 'conversationId' })
@Controller('access-probe/:conversationId')
class AccessProbeController {
  @Get()
  read() {
    return { opened: true };
  }
}

@Module({ controllers: [AccessProbeController] })
class AccessProbeModule {}

describe('Autorisation (e2e)', () => {
  let t: TestApp;

  afterEach(() => t.close());

  const start = async (environment: Record<string, string> = {}) => {
    t = await createTestApp(environment, { modules: [AccessProbeModule] });
  };

  const read = (id: string, who?: { authorization: string }) => {
    const call = t.http().get(`/v2/access-probe/${id}`);
    return who ? call.set('Authorization', who.authorization) : call;
  };

  const conversation = { type: 'conversation', id: 'c1' };

  it('ouvre la route à qui a cette permission sur cette ressource, et à personne d’autre', async () => {
    await start();
    const alice = t.signIn('alice@apex.test');
    const bilal = t.signIn('bilal@apex.test');
    t.authorization.grant({ userId: alice.id, relation: 'can_read', resource: conversation });
    // Ni une autre permission sur elle, ni la même permission sur un objectif du même id ne suffisent.
    t.authorization.grant({ userId: bilal.id, relation: 'can_delete', resource: conversation });
    t.authorization.grant({
      userId: bilal.id,
      relation: 'can_read',
      resource: { type: 'objective', id: 'c1' },
    });

    expect((await read('c1', alice)).status).toBe(200);

    for (const refused of [await read('c1', bilal), await read('c2', alice)]) {
      expect(refused.status).toBe(404);
      expect(refused.body).toEqual({
        error: { code: 'CONVERSATION_NOT_FOUND', message: expect.any(String) },
      });
    }
  });

  it('compte les refus dans la limite de débit', async () => {
    await start({ THROTTLE_DEFAULT_LIMIT: '2' });
    const bilal = t.signIn('bilal@apex.test');

    expect((await read('c1', bilal)).status).toBe(404);
    expect((await read('c2', bilal)).status).toBe(404);
    expect((await read('c3', bilal)).status).toBe(429);
  });

  it("n'ouvre rien quand le système d'autorisation est en panne : 500, même à qui a la permission", async () => {
    await start();
    const alice = t.signIn('alice@apex.test');
    t.authorization.grant({ userId: alice.id, relation: 'can_read', resource: conversation });
    vi.spyOn(t.authorization, 'check').mockRejectedValueOnce(new Error('OpenFGA ne répond pas'));

    const response = await read('c1', alice);

    expect(response.status).toBe(500);
    expect(response.body).toEqual({
      error: { code: 'UNKNOWN_ERROR', message: 'An unexpected error occurred' },
    });
  });

  it('exige une personne connectée', async () => {
    await start();

    const response = await read('c1');

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHENTICATED');
  });
});
