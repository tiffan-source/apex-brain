import type { TestApp } from '../support/test-app';
import { createTestApp } from '../support/test-app';

describe('v2 — quitter un objectif (e2e)', () => {
  let t: TestApp;
  let alice: ReturnType<TestApp['signIn']>;
  let bilal: ReturnType<TestApp['signIn']>;
  let carole: ReturnType<TestApp['signIn']>;

  const o1 = { type: 'objective', id: 'o1' };
  const o2 = { type: 'objective', id: 'o2' };
  const path = '/v2/objectives/o1/leave';

  beforeEach(async () => {
    t = await createTestApp();
    alice = t.signIn('alice@apex.test');
    bilal = t.signIn('bilal@apex.test');
    carole = t.signIn('carole@apex.test');
    for (const userId of [alice.id, bilal.id, carole.id]) {
      t.authorization.grant({ userId, relation: 'can_view_participants', resource: o1 });
    }
    t.authorization.grant({ userId: alice.id, relation: 'owner', resource: o1 });
    t.authorization.grant({ userId: bilal.id, relation: 'reader', resource: o1 });
    t.authorization.grant({ userId: bilal.id, relation: 'reader', resource: o2 });
    t.authorization.grant({ userId: carole.id, relation: 'reader', resource: o1 });
  });

  afterEach(() => t.close());

  const leave = (who: { authorization: string }) =>
    t.http().post(path).set('Authorization', who.authorization);
  const readers = (resource: typeof o1) => t.authorization.listUsers({ relation: 'reader', resource });

  it('retire uniquement le droit du compte connecté sur cet objectif (leaveObjective)', async () => {
    const response = await leave(bilal).send({ userId: carole.id });
    expect(response.status).toBe(204);
    expect(response.body).toEqual({});
    expect(await readers(o1)).toEqual([carole.id]);
    expect(await readers(o2)).toEqual([bilal.id]);
  });

  it('refuse le départ de la propriétaire même si elle a aussi un droit de lecture', async () => {
    t.authorization.grant({ userId: alice.id, relation: 'reader', resource: o1 });
    const response = await leave(alice);
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('OWNER_CANNOT_LEAVE');
    expect(await t.authorization.listUsers({ relation: 'owner', resource: o1 })).toEqual([alice.id]);
    expect(await readers(o1)).toContain(alice.id);
  });

  it('masque l’objectif après le départ comme pour une personne étrangère', async () => {
    await leave(bilal);
    const again = await leave(bilal);
    const stranger = await leave(t.signIn('david@apex.test'));
    expect(again.status).toBe(404);
    expect(again.body.error.code).toBe('OBJECTIVE_NOT_FOUND');
    expect(stranger.status).toBe(404);
    expect(again.body).toEqual(stranger.body);
  });

  it('exige une connexion', async () => {
    expect((await t.http().post(path)).status).toBe(401);
    expect(await readers(o1)).toEqual([bilal.id, carole.id]);
  });
});
