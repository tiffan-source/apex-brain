import type { TestApp } from '../support/test-app';
import { createTestApp } from '../support/test-app';

/**
 * La route, sur l'autorisation en mémoire. Qui peut retirer, et ce que la personne retirée perd, se testent contre
 * un vrai OpenFGA dans `test/integration/objective-collaborator…`.
 */
describe('v2 — retirer un collaborateur (e2e)', () => {
  let t: TestApp;
  let alice: ReturnType<TestApp['signIn']>;
  let bilal: ReturnType<TestApp['signIn']>;
  let carole: ReturnType<TestApp['signIn']>;

  const o1 = { type: 'objective', id: 'o1' };
  const o2 = { type: 'objective', id: 'o2' };

  beforeEach(async () => {
    t = await createTestApp();
    alice = t.signIn('alice@apex.test');
    bilal = t.signIn('bilal@apex.test');
    carole = t.signIn('carole@apex.test');
    for (const resource of [o1, o2]) {
      t.authorization.grant({ userId: alice.id, relation: 'can_invite', resource });
      t.authorization.grant({ userId: bilal.id, relation: 'reader', resource });
    }
    t.authorization.grant({ userId: carole.id, relation: 'reader', resource: o1 });
  });

  afterEach(() => t.close());

  const remove = (who: { authorization: string }, collaboratorId: string) =>
    t
      .http()
      .delete(`/v2/objectives/o1/collaborators/${collaboratorId}`)
      .set('Authorization', who.authorization);
  const readers = (resource: typeof o1) => t.authorization.listUsers({ relation: 'reader', resource });

  it("met fin à cette collaboration et à aucune autre, même d'un compte standard (removeCollaborator)", async () => {
    const response = await remove(alice, bilal.id);

    expect(response.status).toBe(204);
    expect(response.body).toEqual({});
    expect(await readers(o1)).toEqual([carole.id]);
    expect(await readers(o2)).toEqual([bilal.id]);
  });

  it('répond 404 COLLABORATOR_NOT_FOUND pour qui ne collabore pas, ou plus, à cet objectif', async () => {
    await remove(alice, bilal.id);

    for (const absent of [bilal.id, alice.id, 'inconnu']) {
      const response = await remove(alice, absent);
      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe('COLLABORATOR_NOT_FOUND');
    }
    expect(await readers(o1)).toEqual([carole.id]);
  });

  it("répond 404 OBJECTIVE_NOT_FOUND à qui n'est pas propriétaire, collaborateur compris", async () => {
    const response = await remove(carole, bilal.id);

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('OBJECTIVE_NOT_FOUND');
    expect(await readers(o1)).toEqual([bilal.id, carole.id]);
  });

  it('demande une connexion (401 UNAUTHENTICATED)', async () => {
    const response = await t.http().delete(`/v2/objectives/o1/collaborators/${bilal.id}`);

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHENTICATED');
  });
});
