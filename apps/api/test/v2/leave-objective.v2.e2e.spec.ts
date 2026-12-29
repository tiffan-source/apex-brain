import type { TestApp } from '../support/test-app';
import { createTestApp } from '../support/test-app';

/**
 * La route, sur l'autorisation en mémoire : elle ne déduit rien, les relations y sont posées telles quelles. Ce que
 * la personne partie ne voit plus, et ce que les autres gardent, se testent contre un vrai OpenFGA dans
 * `test/integration/objective-collaboration…`.
 */
describe('v2 — quitter un objectif (e2e)', () => {
  let t: TestApp;
  let alice: ReturnType<TestApp['signIn']>;
  let bilal: ReturnType<TestApp['signIn']>;
  let carole: ReturnType<TestApp['signIn']>;

  const tournoi = { type: 'objective', id: 'tournoi' };
  const voyage = { type: 'objective', id: 'voyage' };

  beforeEach(async () => {
    t = await createTestApp();
    alice = t.signIn('alice@apex.test');
    bilal = t.signIn('bilal@apex.test');
    carole = t.signIn('carole@apex.test');
    for (const resource of [tournoi, voyage]) {
      t.authorization.grant({ userId: alice.id, relation: 'owner', resource });
      t.authorization.grant({ userId: bilal.id, relation: 'reader', resource });
    }
    t.authorization.grant({ userId: carole.id, relation: 'reader', resource: tournoi });
  });

  afterEach(() => t.close());

  const leave = (who: { authorization: string }) =>
    t.http().post('/v2/objectives/tournoi/leave').set('Authorization', who.authorization);
  const readers = (resource: typeof tournoi) => t.authorization.listUsers({ relation: 'reader', resource });
  const owners = (resource: typeof tournoi) => t.authorization.listUsers({ relation: 'owner', resource });

  it("met fin à la collaboration d'un compte standard sur cet objectif, et à aucune autre (leaveObjective)", async () => {
    const response = await leave(bilal);

    expect(response.status).toBe(204);
    expect(response.body).toEqual({});
    expect(await readers(tournoi)).toEqual([carole.id]);
    expect(await readers(voyage)).toEqual([bilal.id]);
    expect(await owners(tournoi)).toEqual([alice.id]);
  });

  it('répond 409 OWNER_CANNOT_LEAVE à la propriétaire, qui le reste', async () => {
    const response = await leave(alice);

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('OWNER_CANNOT_LEAVE');
    expect(await owners(tournoi)).toEqual([alice.id]);
    expect(await readers(tournoi)).toEqual([bilal.id, carole.id]);
  });

  it("répond 404 OBJECTIVE_NOT_FOUND à qui n'y collabore pas, et de la même façon à qui l'a déjà quitté", async () => {
    const david = t.signIn('david@apex.test');
    await leave(bilal);

    const again = await leave(bilal);
    const stranger = await leave(david);

    expect(stranger.status).toBe(404);
    expect(stranger.body).toEqual({ error: { code: 'OBJECTIVE_NOT_FOUND', message: expect.any(String) } });
    expect(again.status).toBe(404);
    expect(again.body).toEqual(stranger.body);
    expect(await readers(tournoi)).toEqual([carole.id]);
  });

  it("ne fait passer une panne de l'autorisation ni pour un départ, ni pour un objectif introuvable : 500", async () => {
    vi.spyOn(t.authorization, 'check').mockRejectedValue(new Error('OpenFGA ne répond pas'));

    const response = await leave(bilal);

    expect(response.status).toBe(500);
    expect(response.body).toEqual({
      error: { code: 'UNKNOWN_ERROR', message: 'An unexpected error occurred' },
    });
    expect(await readers(tournoi)).toEqual([bilal.id, carole.id]);
  });

  it('demande une connexion (401 UNAUTHENTICATED)', async () => {
    const response = await t.http().post('/v2/objectives/tournoi/leave');

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHENTICATED');
    expect(await readers(tournoi)).toEqual([bilal.id, carole.id]);
  });
});
