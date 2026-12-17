import { Objective, Task } from '@org/objective';
import { SupabaseObjectiveRepository } from '../lib/objectives/repositories/objective.repository';
import { SupabaseTaskRepository } from '../lib/objectives/repositories/task.repository';
import {
  createIntegrationAccess,
  createTestUser,
  integrationEnabled,
  testId,
} from './supabase-test-environment';

describe.skipIf(!integrationEnabled)('Supabase — insertion d’une ligne (intégration)', () => {
  let alice: string;
  let mallory: string;
  let objectives: SupabaseObjectiveRepository;
  let tasks: SupabaseTaskRepository;

  beforeAll(async () => {
    const access = createIntegrationAccess();
    objectives = new SupabaseObjectiveRepository(access);
    tasks = new SupabaseTaskRepository(access);
    alice = (await createTestUser('alice')).id;
    mallory = (await createTestUser('mallory')).id;
  });

  const stage = (parentId: string, title = 'Étape') => {
    const objective = new Objective(testId('s'), title);
    objective.setParentId(parentId);
    return objective;
  };
  const task = (title = 'Courir 5 km') => new Task(testId('t'), title, 4, 2);

  /** Un objectif principal, une étape et un pas fait. */
  async function insertTree() {
    const root = new Objective(testId('o'), 'Courir un marathon');
    root.setWhy('Pour moi');
    root.setDueDate(new Date('2027-04-01T00:00:00.000Z'));
    await objectives.insert(root, alice);
    const child = await objectives.insert(stage(root.id, 'Préparer'), alice);
    const done = await tasks.insert(task('Chaussures').setDone(true) as Task, child.id, alice);
    return { root, child, done };
  }

  it("rend l'élément tel qu'il est enregistré", async () => {
    const root = new Objective(testId('o'), 'Courir');
    root.setDueDate(new Date('2027-04-01T00:00:00.000Z'));

    const inserted = await objectives.insert(root, alice);
    const insertedTask = await tasks.insert(task(), inserted.id, alice);

    expect(inserted).toMatchObject({ id: root.id, title: 'Courir', done: false });
    expect(inserted.dueDate).toEqual(new Date('2027-04-01T00:00:00.000Z'));
    expect(inserted.parentId).toBeUndefined();
    expect(insertedTask).toMatchObject({ title: 'Courir 5 km', objectiveId: root.id, done: false });
  });

  it("refuse d'insérer sous le porteur d'une autre personne, sans rien créer", async () => {
    const { root, child } = await insertTree();
    const intrudingStage = stage(root.id);
    const intrudingTask = task();

    await expect(objectives.insert(intrudingStage, mallory)).rejects.toMatchObject({
      code: 'OBJECTIVE_NOT_FOUND',
    });
    await expect(tasks.insert(intrudingTask, child.id, mallory)).rejects.toMatchObject({
      code: 'OBJECTIVE_NOT_FOUND',
    });

    await expect(objectives.findById(intrudingStage.id, mallory)).resolves.toBeNull();
    await expect(tasks.findById(intrudingTask.id, mallory)).resolves.toBeNull();
  });

  it('répond « introuvable » sous un porteur qui n’existe plus', async () => {
    const { child } = await insertTree();
    await objectives.delete(child.id, alice);

    await expect(objectives.insert(stage(child.id), alice)).rejects.toMatchObject({
      code: 'OBJECTIVE_NOT_FOUND',
    });
    await expect(tasks.insert(task(), child.id, alice)).rejects.toMatchObject({
      code: 'OBJECTIVE_NOT_FOUND',
    });
  });

  it('ne touche que sa ligne, et refuse un id déjà pris', async () => {
    const { root, child, done } = await insertTree();
    const before = await objectives.findById(root.id, alice);

    const newStage = await objectives.insert(stage(child.id), alice);
    const newTask = await tasks.insert(task(), child.id, alice);
    await expect(objectives.insert(new Objective(root.id, 'Volé'), alice)).rejects.toMatchObject({
      code: 'FAIL_TO_SAVE_OBJECTIVE',
    });
    await expect(tasks.insert(new Task(done.id, 'Volé', 1, 1), child.id, alice)).rejects.toMatchObject({
      code: 'FAIL_TO_SAVE_OBJECTIVE',
    });

    await objectives.delete(newStage.id, alice);
    await tasks.delete(newTask.id, alice);
    await expect(objectives.findById(root.id, alice)).resolves.toEqual(before);
  });
});
