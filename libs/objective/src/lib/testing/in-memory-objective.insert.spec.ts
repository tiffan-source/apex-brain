import { Objective } from '../models/objective';
import { Task } from '../models/task';
import { createInMemoryObjectiveInfrastructure } from './in-memory-objective.database';
import { seedObjective, seedTask } from './seed';

const setup = () => {
  const infra = createInMemoryObjectiveInfrastructure();
  seedObjective(infra.db, { id: 'o1', ownerId: 'alice', title: 'Courir', done: true });
  seedTask(infra.db, { id: 't1', ownerId: 'alice', objectiveId: 'o1', done: true });
  return infra;
};

const rows = (db: ReturnType<typeof setup>['db']) =>
  structuredClone({ objectives: [...db.objectives.values()], tasks: [...db.tasks.values()] });

const stage = (parentId: string, id = 's1') => {
  const objective = new Objective(id, 'Préparer');
  objective.setParentId(parentId);
  return objective;
};

describe('InMemoryObjectiveRepository.insert', () => {
  it("insère une seule ligne et rend l'élément enregistré, sans ses enfants", async () => {
    const { db, objectiveRepository } = setup();
    const before = rows(db);
    const objective = stage('o1');
    objective.setWhy('Pour tenir');

    const inserted = await objectiveRepository.insert(objective, 'alice');

    expect(inserted).toMatchObject({ id: 's1', title: 'Préparer', why: 'Pour tenir', parentId: 'o1' });
    expect(inserted.tasks).toEqual([]);
    expect(db.objectives.get('s1')).toMatchObject({ ownerId: 'alice', parentId: 'o1' });
    expect(db.objectives.size).toBe(2);
    expect(db.objectives.get('o1')).toEqual(before.objectives[0]);
    expect(rows(db).tasks).toEqual(before.tasks);
  });

  it.each([
    ["d'une autre personne", 'o1', 'mallory'],
    ['absent', 'absent', 'alice'],
  ])('répond « introuvable » sous un porteur %s, sans rien créer', async (_, parentId, ownerId) => {
    const { db, objectiveRepository } = setup();
    const before = rows(db);

    await expect(objectiveRepository.insert(stage(parentId), ownerId)).rejects.toMatchObject({
      code: 'OBJECTIVE_NOT_FOUND',
    });
    expect(rows(db)).toEqual(before);
  });

  it('refuse un id déjà pris, comme Postgres, sans écraser la ligne', async () => {
    const { db, objectiveRepository } = setup();
    const before = rows(db);

    await expect(objectiveRepository.insert(new Objective('o1', 'Volé'), 'alice')).rejects.toMatchObject({
      code: 'FAIL_TO_SAVE_OBJECTIVE',
    });
    expect(rows(db)).toEqual(before);
  });

  it("signale FAIL_TO_SAVE_OBJECTIVE quand l'écriture n'aboutit pas", async () => {
    const { db, objectiveRepository } = setup();
    db.failWrites = true;

    await expect(objectiveRepository.insert(new Objective('o2', 'Lire'), 'alice')).rejects.toMatchObject({
      code: 'FAIL_TO_SAVE_OBJECTIVE',
    });
  });
});

describe('InMemoryTaskRepository.insert', () => {
  const task = (id = 't2') => new Task(id, 'Courir 5 km', 4, 2);

  it('insère une seule ligne sous le porteur et rend le pas enregistré', async () => {
    const { db, taskRepository } = setup();
    const before = rows(db);

    const inserted = await taskRepository.insert(task(), 'o1', 'alice');

    expect(inserted).toMatchObject({ id: 't2', title: 'Courir 5 km', objectiveId: 'o1', done: false });
    expect(db.tasks.get('t2')).toMatchObject({ ownerId: 'alice', objectiveId: 'o1' });
    expect(db.tasks.size).toBe(2);
    expect(db.tasks.get('t1')).toEqual(before.tasks[0]);
    expect(rows(db).objectives).toEqual(before.objectives);
  });

  it.each([
    ["d'une autre personne", 'o1', 'mallory'],
    ['absent', 'absent', 'alice'],
  ])('répond « introuvable » sous un porteur %s, sans rien créer', async (_, holderId, ownerId) => {
    const { db, taskRepository } = setup();
    const before = rows(db);

    await expect(taskRepository.insert(task(), holderId, ownerId)).rejects.toMatchObject({
      code: 'OBJECTIVE_NOT_FOUND',
    });
    expect(rows(db)).toEqual(before);
  });

  it.each([
    ['refuse un id déjà pris, comme Postgres', 't1', false],
    ["signale une écriture qui n'aboutit pas", 't2', true],
  ])('%s', async (_, id, failWrites) => {
    const { db, taskRepository } = setup();
    const before = rows(db);
    db.failWrites = failWrites;

    await expect(taskRepository.insert(task(id), 'o1', 'alice')).rejects.toMatchObject({
      code: 'FAIL_TO_SAVE_OBJECTIVE',
    });
    expect(rows(db)).toEqual(before);
  });
});
