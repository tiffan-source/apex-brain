import { seedObjective, seedTask } from '@org/objective/testing';
import { OpenFgaAuthorization } from '@org/openfga';
import type { OpenFgaStore } from '../support/openfga-store';
import { createOpenFgaStore, openFgaTestUrl } from '../support/openfga-store';
import type { TestApp } from '../support/test-app';
import { createTestApp } from '../support/test-app';

/**
 * Cocher un pas d'un arbre partagé, contre un vrai OpenFGA avec le modèle d'Apex ; les comptes et les objectifs sont
 * en mémoire. Le test enregistre lui-même le droit de chacun.
 */
describe.skipIf(!openFgaTestUrl)('Cocher un pas partagé, contre OpenFGA (intégration)', () => {
  let openFga: OpenFgaStore;
  let authorization: OpenFgaAuthorization;
  let t: TestApp;
  let alice: Person;
  let bilal: Person;
  let carole: Person;
  let david: Person;

  type Person = ReturnType<TestApp['signIn']>;
  const tournoi = { type: 'objective', id: 'tournoi' };

  /** Alice a deux objectifs. Bilal écrit dans le tournoi, Carole le lit, David n'y est pas. */
  beforeEach(async () => {
    openFga = await createOpenFgaStore();
    authorization = new OpenFgaAuthorization(openFga.config);
    t = await createTestApp({}, { authorization });
    [alice, bilal, carole, david] = ['alice', 'bilal', 'carole', 'david'].map((name) =>
      t.signIn(`${name}@apex.test`),
    );

    const { db } = t.objectives;
    seedObjective(db, { id: 'tournoi', ownerId: alice.id });
    seedObjective(db, { id: 'etape', ownerId: alice.id, parentId: 'tournoi' });
    seedObjective(db, { id: 'sous-etape', ownerId: alice.id, parentId: 'etape' });
    seedObjective(db, { id: 'prive', ownerId: alice.id });
    seedTask(db, { id: 'salle', ownerId: alice.id, objectiveId: 'sous-etape' });
    seedTask(db, { id: 'arbitre', ownerId: alice.id, objectiveId: 'sous-etape' });
    seedTask(db, { id: 'secret', ownerId: alice.id, objectiveId: 'prive' });

    await Promise.all([
      authorization.writeRelationship({ userId: alice.id, relation: 'owner', resource: tournoi }),
      authorization.writeRelationship({
        userId: alice.id,
        relation: 'owner',
        resource: { type: 'objective', id: 'prive' },
      }),
      authorization.writeRelationship({ userId: bilal.id, relation: 'writer', resource: tournoi }),
      authorization.writeRelationship({ userId: carole.id, relation: 'reader', resource: tournoi }),
    ]);
  });

  afterEach(async () => {
    await t?.close();
    await openFga?.delete();
  });

  const complete = (who: Person, taskId: string) =>
    t.http().patch(`/v2/tasks/${taskId}/complete`).set('Authorization', who.authorization);

  const tasks = () => structuredClone(t.objectives.db.tasks);

  it("Bilal coche un pas d'une étape imbriquée : seul ce pas change, et il reste à Alice", async () => {
    const before = tasks();

    const response = await complete(bilal, 'salle');

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ id: 'salle', done: true, objectiveId: 'sous-etape' });
    expect(tasks()).toEqual(before.set('salle', { ...before.get('salle')!, done: true }));
    expect(t.objectives.db.tasks.get('salle')?.ownerId).toBe(alice.id);
  });

  it('Alice coche dans chacun de ses objectifs', async () => {
    expect((await complete(alice, 'salle')).status).toBe(200);
    expect((await complete(alice, 'secret')).status).toBe(200);
  });

  it('refuse sans rien changer : Carole qui lit (403), David et l’objectif privé d’Alice (404)', async () => {
    const before = tasks();

    const reader = await complete(carole, 'salle');
    expect(reader.status).toBe(403);
    expect(reader.body.error.code).toBe('WRITE_RIGHT_REQUIRED');

    // Rien ne distingue un pas qu'on n'a pas le droit de voir d'un pas qui n'existe pas.
    for (const [who, taskId] of [
      [david, 'salle'],
      [bilal, 'secret'],
      [bilal, 'inconnu'],
    ] as const) {
      const refused = await complete(who, taskId);
      expect(refused.status).toBe(404);
      expect(refused.body).toEqual({
        error: { code: 'TASK_NOT_FOUND', message: `No task found with ID ${taskId}` },
      });
    }

    expect(tasks()).toEqual(before);
  });

  it('un droit changé compte dès la requête suivante, puis un retrait ferme tout', async () => {
    const { id: userId } = bilal;
    await authorization.deleteRelationship({ userId, relation: 'writer', resource: tournoi });
    await authorization.writeRelationship({ userId, relation: 'reader', resource: tournoi });
    expect((await complete(bilal, 'salle')).status).toBe(403);

    await authorization.deleteRelationship({ userId, relation: 'reader', resource: tournoi });
    await authorization.writeRelationship({ userId, relation: 'writer', resource: tournoi });
    expect((await complete(bilal, 'salle')).status).toBe(200);

    await t
      .http()
      .delete(`/v2/objectives/tournoi/collaborators/${userId}`)
      .set('Authorization', alice.authorization)
      .expect(202);
    await vi.waitFor(async () => expect((await complete(bilal, 'arbitre')).status).toBe(404));
    expect(t.objectives.db.tasks.get('arbitre')?.done).toBe(false);
  });

  it('écrire dans le tournoi n’ouvre que cocher : les autres commandes restent fermées à Bilal', async () => {
    const before = tasks();
    const as = { Authorization: bilal.authorization };

    for (const response of [
      await t.http().patch('/v2/tasks/salle/rename').set(as).send({ title: 'Pris' }),
      await t.http().patch('/v2/tasks/salle/reopen').set(as),
      await t.http().delete('/v2/tasks/salle').set(as),
      await t.http().patch('/v2/objectives/tournoi/rename').set(as).send({ title: 'Pris' }),
    ]) {
      expect(response.status).toBe(404);
    }
    expect(tasks()).toEqual(before);
  });
});
