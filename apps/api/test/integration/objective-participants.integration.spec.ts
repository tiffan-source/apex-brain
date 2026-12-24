import { seedObjective } from '@org/objective/testing';
import { OpenFgaObjectiveAccess } from '@org/openfga';
import { objectiveParticipantsResponseSchema } from '../../src/objectives/bff/objective-participants.schemas';
import type { OpenFgaStore } from '../support/openfga-store';
import { createOpenFgaStore, openFgaTestUrl } from '../support/openfga-store';
import type { TestApp } from '../support/test-app';
import { createTestApp } from '../support/test-app';

/**
 * L'API contre un vrai OpenFGA, avec le modèle d'Apex ; les comptes et les objectifs sont en mémoire.
 * Rien n'écrit encore les relations dans OpenFGA : le test les prépare lui-même.
 */
describe.skipIf(!openFgaTestUrl)("Participants d'un objectif, contre OpenFGA (intégration)", () => {
  let openFga: OpenFgaStore;
  let t: TestApp;

  beforeEach(async () => {
    openFga = await createOpenFgaStore();
    t = await createTestApp({}, { objectiveAccess: new OpenFgaObjectiveAccess(openFga.config) });
  });

  afterEach(async () => {
    await t?.close();
    await openFga?.delete();
  });

  const consult = (who: { authorization: string }, objectiveId = 'o1') =>
    t
      .http()
      .get(`/v2/bff/objectives/${encodeURIComponent(objectiveId)}/participants`)
      .set('Authorization', who.authorization);

  it("Alice s'y voit seule, Bilal est refusé, et Alice aussi dès qu'OpenFGA ne la connaît plus comme propriétaire", async () => {
    const alice = t.signIn('alice@apex.test');
    const bilal = t.signIn('bilal@apex.test');
    const ownership = { user: `user:${alice.id}`, relation: 'owner', object: 'objective:o1' };
    seedObjective(t.objectives.db, { id: 'o1', ownerId: alice.id });
    await openFga.relations.writeTuples([ownership]);

    // Alice consulte les participants de son objectif : elle est seule parmi eux.
    const consulted = await consult(alice);
    expect(consulted.status).toBe(200);
    expect(objectiveParticipantsResponseSchema.parse(consulted.body)).toEqual({
      participants: [{ id: alice.id }],
    });

    // Bilal essaie de consulter ceux du même objectif : l'accès lui est refusé.
    const refused = await consult(bilal);
    expect(refused.status).toBe(404);
    expect(refused.body.error.code).toBe('OBJECTIVE_NOT_FOUND');

    // On retire la relation de propriété d'Alice, dans OpenFGA seulement : elle perd l'accès aussi.
    await openFga.relations.deleteTuples([ownership]);
    const lost = await consult(alice);
    expect(lost.status).toBe(404);
    expect(lost.body.error.code).toBe('OBJECTIVE_NOT_FOUND');

    // L'objectif est pourtant toujours le sien en base : c'est bien OpenFGA qui a décidé.
    const tree = await t.http().get('/v2/bff/objective-tree').set('Authorization', alice.authorization);
    expect(tree.body.objectives).toMatchObject([{ id: 'o1' }]);
  });

  it("un id qu'OpenFGA refuse de lire ne désigne aucun objectif : introuvable, et non une panne", async () => {
    const alice = t.signIn('alice@apex.test');

    for (const objectiveId of ['inconnu', 'a b', 'o1#owner', 'o1:o2', '*', 'x'.repeat(300)]) {
      const response = await consult(alice, objectiveId);
      expect([objectiveId, response.status, response.body.error.code]).toEqual([
        objectiveId,
        404,
        'OBJECTIVE_NOT_FOUND',
      ]);
    }
  });
});
