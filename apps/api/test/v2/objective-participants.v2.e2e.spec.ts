import { objectiveParticipantsResponseSchema } from '../../src/objectives/bff/objective-participants.schemas';
import type { TestApp } from '../support/test-app';
import { createTestApp } from '../support/test-app';

/**
 * Ce qui vit dans l'API : la route et sa garde, sur la doublure de l'accès aux objectifs. Que ce soit bien
 * OpenFGA qui décide se vérifie contre un vrai serveur (`test/integration/objective-participants…`).
 */
describe("v2 — BFF : participants d'un objectif (e2e)", () => {
  let t: TestApp;

  afterEach(() => t.close());

  const consult = (who?: { authorization: string }) => {
    const call = t.http().get('/v2/bff/objectives/o1/participants');
    return who ? call.set('Authorization', who.authorization) : call;
  };

  it('rend la propriétaire, seule participante (getObjectiveParticipants)', async () => {
    t = await createTestApp();
    const alice = t.signIn('alice@apex.test');
    t.objectiveAccess.setOwner('o1', alice.id);

    const response = await consult(alice);

    expect(response.status).toBe(200);
    expect(objectiveParticipantsResponseSchema.parse(response.body)).toEqual({
      participants: [{ id: alice.id }],
    });
  });

  it('répond 404 OBJECTIVE_NOT_FOUND à une autre personne, et compte ses essais dans la limite de débit', async () => {
    t = await createTestApp({ THROTTLE_DEFAULT_LIMIT: '2' });
    const alice = t.signIn('alice@apex.test');
    const bilal = t.signIn('bilal@apex.test');
    t.objectiveAccess.setOwner('o1', alice.id);

    const refused = await consult(bilal);

    expect(refused.status).toBe(404);
    expect(refused.body).toEqual({ error: { code: 'OBJECTIVE_NOT_FOUND', message: expect.any(String) } });
    expect((await consult(bilal)).status).toBe(404);
    expect((await consult(bilal)).status).toBe(429);
  });

  it("n'ouvre pas l'accès quand le système d'autorisation est en panne : 500, même à la propriétaire", async () => {
    t = await createTestApp();
    const alice = t.signIn('alice@apex.test');
    t.objectiveAccess.setOwner('o1', alice.id);
    vi.spyOn(t.objectiveAccess, 'allows').mockRejectedValueOnce(new Error('OpenFGA ne répond pas'));

    const response = await consult(alice);

    expect(response.status).toBe(500);
    expect(response.body).toEqual({
      error: { code: 'UNKNOWN_ERROR', message: 'An unexpected error occurred' },
    });
  });

  it('exige une personne connectée', async () => {
    t = await createTestApp();

    const response = await consult();

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHENTICATED');
  });
});
