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
    define writer: [user]
    define can_read: reader
    define can_write: writer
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

  describe('remplacer une relation', () => {
    const c1 = { type: 'conversation', id: 'c1' };
    const canWrite = (userId: string) => authorization.check({ userId, relation: 'can_write', resource: c1 });
    const replace = (userId: string, relation: string, newRelation: string) =>
      authorization.replaceRelationship({ userId, relation, resource: c1 }, newRelation);

    it('échange la relation, et les permissions qui en découlent', async () => {
      await expect(replace('alice', 'reader', 'writer')).resolves.toBe(true);

      await expect(canWrite('alice')).resolves.toBe(true);
      await expect(canRead('alice', 'c1')).resolves.toBe(false);
    });

    it("rend false et n'écrit rien si la relation à remplacer n'existe pas", async () => {
      await expect(replace('bilal', 'reader', 'writer')).resolves.toBe(false);
      await expect(replace('a b', 'reader', 'writer')).resolves.toBe(false);

      await expect(canWrite('bilal')).resolves.toBe(false);
    });

    it('réussit si la nouvelle relation existe déjà', async () => {
      await authorization.writeRelationship({ userId: 'alice', relation: 'writer', resource: c1 });

      await expect(replace('alice', 'reader', 'writer')).resolves.toBe(true);

      await expect(canWrite('alice')).resolves.toBe(true);
      await expect(canRead('alice', 'c1')).resolves.toBe(false);
    });

    it("lance une erreur pour une relation que le modèle ne connaît pas : ce n'est pas une absence", async () => {
      await expect(replace('alice', 'reader', 'inconnue')).rejects.toThrow();
      await expect(canRead('alice', 'c1')).resolves.toBe(true);
    });

    it('efface plusieurs relations à la fois, même si certaines manquent', async () => {
      await authorization.deleteRelationships([
        { userId: 'alice', relation: 'reader', resource: c1 },
        { userId: 'alice', relation: 'writer', resource: c1 },
      ]);

      await expect(canRead('alice', 'c1')).resolves.toBe(false);
    });
  });

  it("refuse un id qu'OpenFGA ne sait pas lire, au lieu d'en faire une panne", async () => {
    for (const id of ['inconnu', 'a b', 'c1#reader', 'c1:c2', '*', '', 'x'.repeat(300)]) {
      expect([id, await canRead('alice', id)]).toEqual([id, false]);
      expect([id, await canRead(id, 'c1')]).toEqual([id, false]);
    }
  });
});
