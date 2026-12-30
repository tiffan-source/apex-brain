import type { TestApp } from '../support/test-app';
import { createTestApp } from '../support/test-app';

/**
 * La route, sur l'autorisation en mémoire : elle ne déduit rien, les relations et les permissions y sont posées
 * telles quelles. Les règles du modèle (qui peut demander à quitter, ce que la personne partie ne voit plus) se
 * testent contre un vrai OpenFGA dans `test/integration/objective-collaboration…`.
 */
describe('v2 — quitter un objectif (e2e)', () => {
  let t: TestApp;
  let alice: ReturnType<TestApp['signIn']>;
  let bilal: ReturnType<TestApp['signIn']>;
  let carole: ReturnType<TestApp['signIn']>;

  const tournoi = { type: 'objective', id: 'tournoi' };
  const voyage = { type: 'objective', id: 'voyage' };

  /** Comme le modèle le déduit : qui participe peut demander à quitter. */
  const participate = (who: { id: string }, relation: 'owner' | 'reader', resource: typeof tournoi) => {
    t.authorization.grant({ userId: who.id, relation, resource });
    t.authorization.grant({ userId: who.id, relation: 'can_leave', resource });
  };

  beforeEach(async () => {
    t = await createTestApp();
    alice = t.signIn('alice@apex.test');
    bilal = t.signIn('bilal@apex.test');
    carole = t.signIn('carole@apex.test');
    for (const resource of [tournoi, voyage]) {
      participate(alice, 'owner', resource);
      participate(bilal, 'reader', resource);
    }
    participate(carole, 'reader', tournoi);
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
    expect(response.body).toEqual({
      error: { code: 'OWNER_CANNOT_LEAVE', message: 'The owner cannot leave objective tournoi' },
    });
    expect(await owners(tournoi)).toEqual([alice.id]);
    expect(await readers(tournoi)).toEqual([bilal.id, carole.id]);
  });

  it("répond 404 OBJECTIVE_NOT_FOUND à qui ne participe pas à l'objectif, sans rien effacer", async () => {
    const response = await leave(t.signIn('david@apex.test'));

    expect(response.status).toBe(404);
    expect(response.body).toEqual({ error: { code: 'OBJECTIVE_NOT_FOUND', message: expect.any(String) } });
    expect(await readers(tournoi)).toEqual([bilal.id, carole.id]);
  });

  // Ici la permission reste après le départ, faute de modèle pour la déduire : c'est ce que voit une seconde demande
  // arrivée en même temps que la première, passée par la garde avant que la collaboration prenne fin.
  it('répond 404 COLLABORATION_NOT_FOUND quand la collaboration a pris fin entre la garde et le geste', async () => {
    await leave(bilal);

    const response = await leave(bilal);

    expect(response.status).toBe(404);
    expect(response.body).toEqual({
      error: {
        code: 'COLLABORATION_NOT_FOUND',
        message: `No collaboration of ${bilal.id} on objective tournoi`,
      },
    });
    expect(await readers(tournoi)).toEqual([carole.id]);
    expect(await readers(voyage)).toEqual([bilal.id]);
  });

  it.each(['check', 'deleteRelationship'] as const)(
    "ne fait passer une panne de l'autorisation (%s) ni pour un départ, ni pour un refus : 500",
    async (failing) => {
      vi.spyOn(t.authorization, failing).mockRejectedValue(new Error('OpenFGA ne répond pas'));

      const response = await leave(bilal);

      expect(response.status).toBe(500);
      expect(response.body).toEqual({
        error: { code: 'UNKNOWN_ERROR', message: 'An unexpected error occurred' },
      });
      expect(await readers(tournoi)).toEqual([bilal.id, carole.id]);
    },
  );

  it('demande une connexion (401 UNAUTHENTICATED)', async () => {
    const response = await t.http().post('/v2/objectives/tournoi/leave');

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHENTICATED');
    expect(await readers(tournoi)).toEqual([bilal.id, carole.id]);
  });
});
