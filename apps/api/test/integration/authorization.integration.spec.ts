import { OpenFgaAuthorization } from '@org/openfga';
import type { OpenFgaStore } from '../support/openfga-store';
import { createOpenFgaStore, openFgaTestUrl } from '../support/openfga-store';

/** Un modèle qui n'existe que dans ce test, sur une autre ressource que l'objectif. */
const CONVERSATIONS = `
model
  schema 1.1
type user
type conversation
  relations
    define reader: [user]
    define can_read: reader
`;

describe.skipIf(!openFgaTestUrl)('OpenFgaAuthorization, contre OpenFGA (intégration)', () => {
  let openFga: OpenFgaStore;
  let authorization: OpenFgaAuthorization;

  beforeEach(async () => {
    openFga = await createOpenFgaStore(CONVERSATIONS);
    authorization = new OpenFgaAuthorization(openFga.config);
    await openFga.relations.writeTuples([
      { user: 'user:alice', relation: 'reader', object: 'conversation:c1' },
    ]);
  });

  afterEach(() => openFga?.delete());

  const canRead = (userId: string, id: string) =>
    authorization.check({ userId, relation: 'can_read', resource: { type: 'conversation', id } });

  it('répond pour toute ressource du modèle, pas seulement un objectif', async () => {
    await expect(canRead('alice', 'c1')).resolves.toBe(true);
    await expect(canRead('bilal', 'c1')).resolves.toBe(false);
    await expect(
      authorization.listUsers({ relation: 'can_read', resource: { type: 'conversation', id: 'c1' } }),
    ).resolves.toEqual(['alice']);
  });

  it("enregistre une relation, dont OpenFGA déduit les permissions ; l'enregistrer deux fois ne change rien", async () => {
    const relationship = {
      userId: 'bilal',
      relation: 'reader',
      resource: { type: 'conversation', id: 'c1' },
    };

    await authorization.writeRelationship(relationship);
    await authorization.writeRelationship(relationship);

    await expect(canRead('bilal', 'c1')).resolves.toBe(true);
  });

  it("efface une relation, et elle seule, avec les permissions qui en découlent ; l'effacer deux fois ne change rien", async () => {
    await openFga.relations.writeTuples([
      { user: 'user:bilal', relation: 'reader', object: 'conversation:c1' },
      { user: 'user:alice', relation: 'reader', object: 'conversation:c2' },
    ]);
    const relationship = {
      userId: 'alice',
      relation: 'reader',
      resource: { type: 'conversation', id: 'c1' },
    };

    await authorization.deleteRelationship(relationship);
    await authorization.deleteRelationship(relationship);

    await expect(canRead('alice', 'c1')).resolves.toBe(false);
    await expect(canRead('bilal', 'c1')).resolves.toBe(true);
    await expect(canRead('alice', 'c2')).resolves.toBe(true);
  });

  it("refuse un id qu'OpenFGA ne sait pas lire, au lieu d'en faire une panne", async () => {
    for (const id of ['inconnu', 'a b', 'c1#reader', 'c1:c2', '*', '', 'x'.repeat(300)]) {
      expect([id, await canRead('alice', id)]).toEqual([id, false]);
      expect([id, await canRead(id, 'c1')]).toEqual([id, false]);
    }
  });
});
