import { Logger } from '@nestjs/common';
import { seedObjective } from '@org/objective/testing';
import type { TestApp } from '../support/test-app';
import { createTestApp } from '../support/test-app';

/**
 * Alice supprime un objectif partagé (étape 15b). La réponse n'attend ni OpenFGA ni Firestore : la tâche de fond
 * efface ensuite ce qui y vit. `cleanUp` en lance un passage.
 */
describe('v2 — nettoyer les objectifs supprimés en arrière-plan (e2e)', () => {
  let t: TestApp;
  let alice: ReturnType<TestApp['signIn']>;
  let logged: ReturnType<typeof vi.spyOn>;

  const resource = (id: string) => ({ type: 'objective', id });
  const relationsOn = async (id: string) => ({
    owner: await t.authorization.listUsers({ relation: 'owner', resource: resource(id) }),
    reader: await t.authorization.listUsers({ relation: 'reader', resource: resource(id) }),
  });
  const remove = async (id: string, who = alice) =>
    (await t.http().delete(`/v2/objectives/${id}`).set('Authorization', who.authorization)).status;
  const none = { owner: [], reader: [] };
  const shared = () => ({ owner: [alice.id], reader: ['bilal'] });

  beforeEach(async () => {
    t = await createTestApp();
    alice = t.signIn('alice@apex.test', ['premium']);
    logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    seedObjective(t.objectives.db, { id: 'o1', ownerId: alice.id });
    seedObjective(t.objectives.db, { id: 's1', ownerId: alice.id, parentId: 'o1' });
    seedObjective(t.objectives.db, { id: 'o2', ownerId: alice.id });
    for (const id of ['o1', 'o2']) {
      await t.authorization.writeRelationship({
        userId: alice.id,
        relation: 'owner',
        resource: resource(id),
      });
      await t.authorization.writeRelationship({
        userId: 'bilal',
        relation: 'reader',
        resource: resource(id),
      });
    }
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await t.close();
  });

  it("efface les relations de l'objectif supprimé, et de lui seul", async () => {
    expect(await remove('o1')).toBe(204);
    await t.cleanUp();

    await expect(relationsOn('o1')).resolves.toEqual(none);
    await expect(relationsOn('o2')).resolves.toEqual(shared());
    await expect(t.deletedObjectives.findAll()).resolves.toEqual([]);
  });

  it('ne nettoie rien pour une étape, ni quand un collaborateur tente la suppression', async () => {
    const bilal = t.signIn('bilal@apex.test');
    await t.authorization.writeRelationship({
      userId: bilal.id,
      relation: 'reader',
      resource: resource('o1'),
    });

    expect(await remove('s1')).toBe(204);
    expect(await remove('o1', bilal)).toBe(404);
    await expect(t.deletedObjectives.findAll()).resolves.toEqual([]);
    await t.cleanUp();

    await expect(relationsOn('o1')).resolves.toEqual({ owner: [alice.id], reader: ['bilal', bilal.id] });
  });

  it('OpenFGA en panne : la suppression réussit, et le nettoyage recommence au passage suivant', async () => {
    const cleanup = vi.spyOn(t.authorization, 'deleteRelationshipsOf');
    cleanup.mockRejectedValueOnce(new Error('OpenFGA injoignable'));

    expect(await remove('o1')).toBe(204);
    expect(await remove('o2')).toBe(204);
    await t.cleanUp();

    // La panne de l'un n'empêche pas de nettoyer l'autre.
    await expect(t.deletedObjectives.findAll()).resolves.toEqual(['o1']);
    await expect(relationsOn('o1')).resolves.toEqual(shared());
    await expect(relationsOn('o2')).resolves.toEqual(none);
    expect(logged).toHaveBeenCalledWith(
      expect.stringContaining('o1'),
      expect.stringContaining('OpenFGA injoignable'),
    );

    await t.cleanUp();
    await expect(relationsOn('o1')).resolves.toEqual(none);
    await expect(t.deletedObjectives.findAll()).resolves.toEqual([]);
  });

  it("garde l'objectif à nettoyer tant que l'état de l'assistant n'est pas effacé", async () => {
    vi.spyOn(t.workflowStates, 'delete').mockRejectedValueOnce(new Error('Firestore indisponible'));
    expect(await remove('o1')).toBe(204);

    await t.cleanUp();
    await expect(t.deletedObjectives.findAll()).resolves.toEqual(['o1']);

    await t.cleanUp();
    await expect(t.deletedObjectives.findAll()).resolves.toEqual([]);
  });

  it('une lecture en panne est journalisée, sans rien casser', async () => {
    vi.spyOn(t.deletedObjectives, 'findAll').mockRejectedValueOnce(new Error('base injoignable'));
    await expect(t.cleanUp()).resolves.toBeUndefined();
    expect(logged).toHaveBeenCalledTimes(1);
  });

  it('un seul passage à la fois', async () => {
    const cleanup = vi.spyOn(t.authorization, 'deleteRelationshipsOf');
    await remove('o1');

    await Promise.all([t.cleanUp(), t.cleanUp()]);

    expect(cleanup).toHaveBeenCalledTimes(1);
  });
});

describe('la tâche de fond, sans appel explicite', () => {
  afterEach(() => vi.useRealTimers());

  it("passe chaque minute, et s'arrête avec l'API", async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const t = await createTestApp();
    const read = vi.spyOn(t.deletedObjectives, 'findAll');
    seedObjective(t.objectives.db, { id: 'o1', ownerId: 'alice' });
    t.objectives.db.deleteObjective('o1');

    vi.advanceTimersByTime(60_000);
    await vi.waitFor(async () => expect(await t.deletedObjectives.findAll()).toEqual([]));

    await t.close();
    read.mockClear();
    vi.advanceTimersByTime(180_000);
    expect(read).not.toHaveBeenCalled();
  });
});
