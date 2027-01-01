import { MoveTaskUsecase, Objective, ObjectiveNotFoundError, RenameTaskUsecase, Task } from '@org/objective';
import { SupabaseEditTaskCommand } from '../lib/objectives/commands/edit-task.command';
import { SupabaseGetMainObjectiveIdQuery } from '../lib/objectives/queries/get-main-objective-id.query';
import { SupabaseIsMainObjectiveQuery } from '../lib/objectives/queries/is-main-objective.query';
import { SupabaseObjectiveRepository } from '../lib/objectives/repositories/objective.repository';
import { SupabaseTaskRepository } from '../lib/objectives/repositories/task.repository';
import { SupabaseGetObjectiveTreeQuery } from '../lib/objectives/bff/get-objective-tree.query';
import {
  createIntegrationAccess,
  createTestUser,
  integrationEnabled,
  testId,
} from './supabase-test-environment';

describe.skipIf(!integrationEnabled)('Supabase — objectifs et pas (intégration)', () => {
  let alice: string;
  let mallory: string;
  let objectives: SupabaseObjectiveRepository;
  let tasks: SupabaseTaskRepository;
  let tree: SupabaseGetObjectiveTreeQuery;

  beforeAll(async () => {
    const access = createIntegrationAccess();
    objectives = new SupabaseObjectiveRepository(access);
    tasks = new SupabaseTaskRepository(access);
    tree = new SupabaseGetObjectiveTreeQuery(access);
    alice = (await createTestUser('alice')).id;
    mallory = (await createTestUser('mallory')).id;
  });

  /**
   * Un objectif avec une étape et deux pas, dont un fait, insérés l'un après l'autre comme le font
   * les cas d'usage (une insertion par geste).
   */
  async function seedTree() {
    const root = new Objective(testId('o'), 'Courir un marathon');
    root.setWhy('Pour moi');
    await objectives.insert(root, alice);
    const stage = await insertStage(root.id, 'Préparer le corps');
    const done = new Task(testId('t'), 'Acheter des chaussures', 2, 4).setDone(true) as Task;
    done.setDescription('Chez le spécialiste');
    await tasks.insert(done, stage.id, alice);
    const todo = new Task(testId('t'), 'Courir 5 km', 4, 2);
    await tasks.insert(todo, stage.id, alice);

    return { root, stage, done, todo };
  }

  async function insertStage(parentId: string, title: string, ownerId = alice) {
    const stage = new Objective(testId('s'), title);
    stage.setParentId(parentId);
    return objectives.insert(stage, ownerId);
  }

  it("enregistre et recharge l'arbre complet, dans l'ordre de création", async () => {
    const { root, stage, done, todo } = await seedTree();

    const loaded = await objectives.findById(root.id, alice);

    expect(loaded?.why).toBe('Pour moi');
    expect(loaded?.subObjectives.map((objective) => objective.id)).toEqual([stage.id]);
    expect(loaded?.subObjectives[0].tasks.map((task) => [task.id, task.done, task.objectiveId])).toEqual([
      [done.id, true, stage.id],
      [todo.id, false, stage.id],
    ]);
  });

  it("ne rend rien à une autre personne et ne la laisse pas insérer sous l'objectif d'une autre", async () => {
    const { root } = await seedTree();

    await expect(objectives.findById(root.id, mallory)).resolves.toBeNull();

    await expect(insertStage(root.id, 'Volée', mallory)).rejects.toBeInstanceOf(ObjectiveNotFoundError);
    await expect(objectives.insert(new Objective(root.id, 'Volé'), mallory)).rejects.toThrow();
    await expect(objectives.findById(root.id, alice)).resolves.toMatchObject({
      title: 'Courir un marathon',
      subObjectives: [expect.objectContaining({ title: 'Préparer le corps' })],
    });
  });

  it('recharge le pas et ses voisins complets, et déplacer un pas ne remet pas ses voisins à « non faits »', async () => {
    const { root, stage, done, todo } = await seedTree();

    const holder = await objectives.findObjectiveWithASpecificTaskId(todo.id, alice);
    expect(holder?.id).toBe(stage.id);
    expect(holder?.getTaskById(done.id)).toMatchObject({ done: true, description: 'Chez le spécialiste' });
    await expect(objectives.findObjectiveWithASpecificTaskId(todo.id, mallory)).resolves.toBeNull();

    const result = await new MoveTaskUsecase(objectives, tasks).execute({
      taskId: todo.id,
      objectiveId: root.id,
      ownerId: alice,
    });

    expect(result.success).toBe(true);
    await expect(tasks.findById(done.id, alice)).resolves.toMatchObject({
      done: true,
      description: 'Chez le spécialiste',
    });
    await expect(tasks.findById(todo.id, alice)).resolves.toMatchObject({
      title: 'Courir 5 km',
      objectiveId: root.id,
    });
  });

  it("retrouve l'objectif principal d'un objectif, d'une étape profonde et d'un pas, pour sa propriétaire seulement", async () => {
    const { root, stage, todo } = await seedTree();
    const deep = await insertStage(stage.id, 'Sous-étape');

    for (const elementId of [root.id, deep.id, todo.id]) {
      await expect(objectives.findMainObjectiveId(elementId, alice)).resolves.toBe(root.id);
      await expect(objectives.findMainObjectiveId(elementId, mallory)).resolves.toBeNull();
    }
    await expect(objectives.findMainObjectiveId('inconnu', alice)).resolves.toBeNull();
  });

  it('reconnaît un objectif principal, pas une étape ni un inconnu', async () => {
    const isMainObjective = new SupabaseIsMainObjectiveQuery(createIntegrationAccess());
    const { root } = await seedTree();
    const stage = new Objective(testId('s'), 'Étape');
    stage.setParentId(root.id);
    await objectives.insert(stage, alice);
    const ask = (objectiveId: string) => isMainObjective.execute({ objectiveId });

    await expect(ask(root.id)).resolves.toBe(true);
    await expect(ask(stage.id)).resolves.toBe(false);
    await expect(ask('inconnu')).resolves.toBe(false);
  });

  it("retrouve l'objectif principal d'un élément sans demander à qui il est, chaque arbre à part", async () => {
    const mainObjectiveId = new SupabaseGetMainObjectiveIdQuery(createIntegrationAccess());
    const { root, stage, todo } = await seedTree();
    const deep = await insertStage(stage.id, 'Le souffle');
    const other = await seedTree();

    for (const element of [
      { type: 'objective', id: root.id },
      { type: 'objective', id: deep.id },
      { type: 'task', id: todo.id },
    ] as const) {
      await expect(mainObjectiveId.execute(element)).resolves.toBe(root.id);
    }
    await expect(mainObjectiveId.execute({ type: 'task', id: other.todo.id })).resolves.toBe(other.root.id);

    // Un inconnu, et un id qui n'est pas du type annoncé.
    for (const id of ['inconnu', root.id]) {
      await expect(mainObjectiveId.execute({ type: 'task', id })).resolves.toBeNull();
    }
    await expect(mainObjectiveId.execute({ type: 'objective', id: todo.id })).resolves.toBeNull();
  });

  it('change un pas derrière la garde : ce pas seul, ses champs nommés seuls, toujours à sa propriétaire', async () => {
    const editTask = new SupabaseEditTaskCommand(createIntegrationAccess());
    const { done, todo } = await seedTree();
    const [neighbour, before] = [await tasks.findById(done.id, alice), await tasks.findById(todo.id, alice)];

    const edited = await editTask.execute({ taskId: todo.id, changes: { done: true } });

    expect(edited).toEqual(before?.setDone(true));
    await expect(tasks.findById(todo.id, alice)).resolves.toEqual(edited);
    await expect(tasks.findById(todo.id, mallory)).resolves.toBeNull();
    await expect(tasks.findById(done.id, alice)).resolves.toEqual(neighbour);
    await expect(editTask.execute({ taskId: 'inconnu', changes: { done: true } })).resolves.toBeNull();
  });

  it('filtre les pas par propriétaire', async () => {
    const { done } = await seedTree();

    await expect(tasks.findById(done.id, mallory)).resolves.toBeNull();
    await expect(tasks.findById('inconnu', alice)).resolves.toBeNull();
  });

  it("n'écrit rien sur le pas d'une autre personne ni sur un pas absent, et répond « introuvable »", async () => {
    const { done } = await seedTree();
    const before = await tasks.findById(done.id, alice);

    await expect(tasks.updateFields(done.id, { title: 'Volé', done: false }, mallory)).resolves.toBeNull();
    await expect(tasks.findById(done.id, alice)).resolves.toEqual(before);

    const unknown = testId('t');
    await expect(tasks.updateFields(unknown, { title: 'Revenu' }, alice)).resolves.toBeNull();
    await expect(tasks.findById(unknown, alice)).resolves.toBeNull();
  });

  it('garde deux écritures parallèles sur des champs différents du même pas', async () => {
    const { todo } = await seedTree();

    await Promise.all([
      tasks.updateFields(todo.id, { title: 'Courir 10 km' }, alice),
      tasks.updateFields(todo.id, { done: true }, alice),
    ]);

    await expect(tasks.findById(todo.id, alice)).resolves.toMatchObject({
      title: 'Courir 10 km',
      done: true,
    });
  });

  it('change seulement les champs nommés d’un pas, et rend le pas enregistré', async () => {
    const { stage, done, todo } = await seedTree();
    const neighbour = await tasks.findById(todo.id, alice);

    const saved = await tasks.updateFields(done.id, { title: 'Acheter des pointes' }, alice);

    expect(saved).toMatchObject({
      id: done.id,
      title: 'Acheter des pointes',
      description: 'Chez le spécialiste',
      importance: 2,
      urgency: 4,
      done: true,
      objectiveId: stage.id,
    });
    await expect(tasks.findById(done.id, alice)).resolves.toEqual(saved);
    await expect(tasks.findById(todo.id, alice)).resolves.toEqual(neighbour);
  });

  describe('changer des champs', () => {
    const dueDate = new Date('2027-04-01T00:00:00.000Z');

    it('ne touche que les colonnes nommées et laisse les étapes et les pas', async () => {
      const { root } = await seedTree();
      const before = (await objectives.findById(root.id, alice)) as Objective;

      const updated = await objectives.updateFields(root.id, { title: 'Courir un semi', dueDate }, alice);

      expect(updated).toMatchObject({ id: root.id, title: 'Courir un semi', why: 'Pour moi', dueDate });
      expect(updated?.tasks).toEqual([]);
      expect(updated?.subObjectives).toEqual([]);
      before.setTitle('Courir un semi');
      before.setDueDate(dueDate);
      await expect(objectives.findById(root.id, alice)).resolves.toEqual(before);

      await objectives.updateFields(root.id, { dueDate: null }, alice);
      expect((await objectives.findById(root.id, alice))?.dueDate).toBeUndefined();
      await expect(objectives.updateFields(root.id, {}, alice)).resolves.toMatchObject({ id: root.id });
    });

    it('ne change rien au nom d’une autre personne, et ne crée rien', async () => {
      const { root } = await seedTree();
      const absent = testId('o');

      await expect(objectives.updateFields(root.id, { title: 'Volé' }, mallory)).resolves.toBeNull();
      await expect(objectives.updateFields(root.id, {}, mallory)).resolves.toBeNull();
      await expect(objectives.updateFields(absent, { title: 'Créé' }, alice)).resolves.toBeNull();

      await expect(objectives.findById(root.id, alice)).resolves.toMatchObject({
        title: 'Courir un marathon',
      });
      await expect(objectives.findById(absent, alice)).resolves.toBeNull();
    });

    it('garde deux écritures parallèles sur des champs différents', async () => {
      const { root } = await seedTree();

      await Promise.all([
        objectives.updateFields(root.id, { description: 'Sur route' }, alice),
        objectives.updateFields(root.id, { dueDate }, alice),
      ]);

      await expect(objectives.findById(root.id, alice)).resolves.toMatchObject({
        description: 'Sur route',
        dueDate,
      });
    });

    it('ne fait revenir ni un pas ni une étape effacés', async () => {
      const { root, stage, done } = await seedTree();
      const direct = await tasks.insert(new Task(testId('t'), 'Sur l’objectif', 1, 1), root.id, alice);
      await tasks.delete(direct.id, alice);
      await objectives.delete(stage.id, alice);

      await objectives.updateFields(root.id, { title: 'Courir un semi' }, alice);

      await expect(tasks.findById(direct.id, alice)).resolves.toBeNull();
      await expect(tasks.findById(done.id, alice)).resolves.toBeNull();
      await expect(objectives.findById(stage.id, alice)).resolves.toBeNull();
    });

    it('ne fait revenir ni un pas ni une étape effacés après un ajout ou un déplacement', async () => {
      const { root, stage, done, todo } = await seedTree();
      const other = await insertStage(root.id, 'Autre étape');
      await tasks.delete(todo.id, alice);
      await objectives.delete(stage.id, alice);

      const added = await tasks.insert(new Task(testId('t'), 'Nouveau', 1, 1), root.id, alice);
      await insertStage(root.id, 'Encore une');
      const moved = await tasks.insert(new Task(testId('t'), 'À déplacer', 1, 1), other.id, alice);
      await tasks.updateFields(moved.id, { objectiveId: root.id }, alice);

      await expect(tasks.findById(todo.id, alice)).resolves.toBeNull();
      await expect(tasks.findById(done.id, alice)).resolves.toBeNull();
      await expect(objectives.findById(stage.id, alice)).resolves.toBeNull();
      await expect(tasks.findById(added.id, alice)).resolves.not.toBeNull();
    });
  });

  it("ne change que le porteur d'un pas déplacé, et laisse ses voisins intacts", async () => {
    const { root, stage, done, todo } = await seedTree();
    const before = await tasks.findById(done.id, alice);
    const neighbour = await tasks.findById(todo.id, alice);

    const saved = await tasks.updateFields(done.id, { objectiveId: root.id }, alice);

    before?.setObjectiveId(root.id);
    expect(saved).toEqual(before);
    await expect(tasks.findById(done.id, alice)).resolves.toEqual(saved);
    await expect(tasks.findById(todo.id, alice)).resolves.toEqual(neighbour);
    expect(neighbour?.objectiveId).toBe(stage.id);
  });

  it("refuse pour porteur l'objectif d'une autre personne ou un objectif absent, sans rien écrire", async () => {
    const { done } = await seedTree();
    const before = await tasks.findById(done.id, alice);
    const foreign = await objectives.insert(new Objective(testId('o'), 'À Mallory'), mallory);

    for (const objectiveId of [foreign.id, testId('o')]) {
      await expect(tasks.updateFields(done.id, { objectiveId }, alice)).rejects.toBeInstanceOf(
        ObjectiveNotFoundError,
      );
    }
    await expect(tasks.findById(done.id, alice)).resolves.toEqual(before);
  });

  it('garde un déplacement et un renommage du même pas lancés en parallèle', async () => {
    const { root, todo } = await seedTree();

    const [moved, renamed] = await Promise.all([
      new MoveTaskUsecase(objectives, tasks).execute({
        taskId: todo.id,
        objectiveId: root.id,
        ownerId: alice,
      }),
      new RenameTaskUsecase(tasks).execute({ taskId: todo.id, title: 'Courir 10 km', ownerId: alice }),
    ]);

    expect([moved.success, renamed.success]).toEqual([true, true]);
    await expect(tasks.findById(todo.id, alice)).resolves.toMatchObject({
      title: 'Courir 10 km',
      objectiveId: root.id,
    });
  });

  it("ne déplace rien au nom d'une autre personne, ni vers son objectif", async () => {
    const { root, todo } = await seedTree();
    const foreign = await objectives.insert(new Objective(testId('o'), 'À Mallory'), mallory);
    const before = await tasks.findById(todo.id, alice);
    const move = new MoveTaskUsecase(objectives, tasks);

    expect(await move.execute({ taskId: todo.id, objectiveId: root.id, ownerId: mallory })).toMatchObject({
      success: false,
      error: { code: 'TASK_NOT_FOUND' },
    });
    expect(await move.execute({ taskId: todo.id, objectiveId: foreign.id, ownerId: alice })).toMatchObject({
      success: false,
      error: { code: 'OBJECTIVE_NOT_FOUND' },
    });
    await expect(tasks.findById(todo.id, alice)).resolves.toEqual(before);
  });

  it('supprime un objectif avec son sous-arbre, au nom de sa propriétaire seulement', async () => {
    const { root, stage, done, todo } = await seedTree();
    const subStage = await insertStage(stage.id, 'Sous-étape');
    const deepTask = await tasks.insert(new Task(testId('t'), 'Au fond', 1, 1), subStage.id, alice);

    await expect(objectives.delete(root.id, mallory)).resolves.toBe(false);
    await expect(objectives.delete(stage.id, mallory)).resolves.toBe(false);
    await expect(objectives.findById(root.id, alice)).resolves.toMatchObject({ id: root.id });

    await expect(objectives.delete(root.id, alice)).resolves.toBe(true);

    await expect(objectives.findById(root.id, alice)).resolves.toBeNull();
    await expect(objectives.findById(stage.id, alice)).resolves.toBeNull();
    await expect(objectives.findById(subStage.id, alice)).resolves.toBeNull();
    await expect(tasks.findById(done.id, alice)).resolves.toBeNull();
    await expect(tasks.findById(todo.id, alice)).resolves.toBeNull();
    await expect(tasks.findById(deepTask.id, alice)).resolves.toBeNull();
    await expect(objectives.delete(root.id, alice)).resolves.toBe(false);
  });

  it('supprime une étape sans toucher à son objectif', async () => {
    const { root, stage, done } = await seedTree();
    const direct = await tasks.insert(new Task(testId('t'), 'Sur l’objectif', 1, 1), root.id, alice);

    await expect(objectives.delete(stage.id, alice)).resolves.toBe(true);

    const remaining = await objectives.findById(root.id, alice);
    expect(remaining?.subObjectives).toEqual([]);
    expect(remaining?.tasks.map((task) => task.id)).toEqual([direct.id]);
    await expect(tasks.findById(done.id, alice)).resolves.toBeNull();
  });

  it('supprime un pas au nom de sa propriétaire seulement, sans toucher à ses voisins', async () => {
    const { stage, done, todo } = await seedTree();

    await expect(tasks.delete(todo.id, mallory)).resolves.toBe(false);
    await expect(tasks.findById(todo.id, alice)).resolves.not.toBeNull();

    await expect(tasks.delete(todo.id, alice)).resolves.toBe(true);

    await expect(tasks.findById(todo.id, alice)).resolves.toBeNull();
    await expect(tasks.findById(done.id, alice)).resolves.not.toBeNull();
    await expect(objectives.findById(stage.id, alice)).resolves.not.toBeNull();
    await expect(tasks.delete(todo.id, alice)).resolves.toBe(false);
  });

  it('BFF : rend les pas dans un ordre stable, que les cocher ne change pas', async () => {
    const { stage, done, todo } = await seedTree();
    const stageTasks = async () => {
      const { objectives: roots } = await tree.execute({ ownerId: alice });
      const node = roots.flatMap((objective) => objective.subObjectives).find((sub) => sub.id === stage.id);
      return node?.tasks.map((task) => task.id);
    };

    expect(await stageTasks()).toEqual([done.id, todo.id]);

    // Cocher un pas ne change pas l'ordre de lecture (dans Apex, la ligne passait en fin de liste).
    await tasks.updateFields(done.id, { done: false }, alice);
    expect(await stageTasks()).toEqual([done.id, todo.id]);

    const allTasks = await tasks.getAllUserTasks(alice);
    expect(allTasks.find((task) => task.id === todo.id)?.objectiveId).toBe(stage.id);
  });

  it("BFF : rend l'arbre de la personne, et seulement le sien, avec `done` tel qu'il est en base", async () => {
    const { root, stage, done, todo } = await seedTree();
    const malloryObjective = new Objective(testId('o'), 'Objectif de Mallory');
    await objectives.insert(malloryObjective, mallory);
    await tasks.insert(new Task(testId('t'), 'Pas de Mallory', 3, 3), malloryObjective.id, mallory);

    const aliceTree = await tree.execute({ ownerId: alice });
    const node = aliceTree.objectives.find((objective) => objective.id === root.id);

    expect(aliceTree.objectives.map((objective) => objective.id)).not.toContain(malloryObjective.id);
    expect(aliceTree.objectives.map((objective) => objective.id)).not.toContain(stage.id);
    expect(node).toMatchObject({
      title: 'Courir un marathon',
      why: 'Pour moi',
      description: '',
      done: false,
    });
    expect(node?.subObjectives.map((objective) => objective.id)).toEqual([stage.id]);
    expect(node?.subObjectives[0].tasks).toEqual([
      { id: done.id, title: 'Acheter des chaussures', importance: 2, urgency: 4, done: true },
      { id: todo.id, title: 'Courir 5 km', importance: 4, urgency: 2, done: false },
    ]);

    const malloryTree = await tree.execute({ ownerId: mallory });
    expect(malloryTree.objectives.map((objective) => objective.id)).toContain(malloryObjective.id);
    expect(malloryTree.objectives.map((objective) => objective.id)).not.toContain(root.id);
  });
});
