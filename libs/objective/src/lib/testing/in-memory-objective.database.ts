import { buildObjectiveTree } from '../bff/build-objective-tree';
import {
  GetObjectiveTreeInput,
  GetObjectiveTreeOutput,
  GetObjectiveTreeQuery,
} from '../bff/get-objective-tree.query';
import { EditTaskCommand, EditTaskCommandInput } from '../commands/edit-task.command';
import { FailToSaveObjectiveError } from '../errors/fail-to-save-objective.error';
import { ObjectiveNotFoundError } from '../errors/objective-not-found.error';
import { Objective } from '../models/objective';
import { Task } from '../models/task';
import {
  GetMainObjectiveIdQuery,
  GetMainObjectiveIdQueryInput,
} from '../queries/get-main-objective-id.query';
import { IsMainObjectiveQuery, IsMainObjectiveQueryInput } from '../queries/is-main-objective.query';
import { ObjectiveChanges, ObjectiveRepository } from '../protocols/objective.repository';
import { TaskChanges, TaskRepository } from '../protocols/task.repository';

export type ObjectiveRow = {
  id: string;
  ownerId: string;
  title: string;
  description: string | null;
  why: string | null;
  dueDate: Date | null;
  done: boolean;
  parentId: string | null;
  createdAt: number;
};

export type TaskRow = {
  id: string;
  ownerId: string;
  title: string;
  description: string | null;
  dueDate: Date | null;
  done: boolean;
  importance: number;
  urgency: number;
  objectiveId: string;
  createdAt: number;
};

/**
 * Une base en mémoire qui se comporte comme les adaptateurs Supabase : lignes à plat,
 * filtre par propriétaire, upsert qui refuse d'écraser la ligne de quelqu'un d'autre,
 * lecture dans l'ordre de création.
 */
export class InMemoryObjectiveDatabase {
  readonly objectives = new Map<string, ObjectiveRow>();
  readonly tasks = new Map<string, TaskRow>();

  /** Fait échouer les prochaines écritures (le `save` rend `false`, le `delete` lève une erreur). */
  failWrites = false;

  private clock = 0;
  private readonly objectiveCreatedListeners: Array<(row: ObjectiveRow) => void> = [];
  private readonly objectiveDeletedListeners: Array<(row: ObjectiveRow) => void> = [];

  /** Être prévenu à la création d'un objectif (comme le trigger qui crée sa conversation). */
  onObjectiveCreated(listener: (row: ObjectiveRow) => void): void {
    this.objectiveCreatedListeners.push(listener);
  }

  /** Être prévenu de la suppression d'un objectif (comme la cascade qui emporte sa conversation). */
  onObjectiveDeleted(listener: (row: ObjectiveRow) => void): void {
    this.objectiveDeletedListeners.push(listener);
  }

  tick(): number {
    this.clock += 1;
    return this.clock;
  }

  upsertObjective(row: Omit<ObjectiveRow, 'createdAt'>): void {
    const existing = this.objectives.get(row.id);
    this.objectives.set(row.id, { ...row, createdAt: existing?.createdAt ?? this.tick() });
    if (!existing) {
      const created = this.objectives.get(row.id) as ObjectiveRow;
      this.objectiveCreatedListeners.forEach((listener) => listener(created));
    }
  }

  upsertTask(row: Omit<TaskRow, 'createdAt'>): void {
    const existing = this.tasks.get(row.id);
    this.tasks.set(row.id, { ...row, createdAt: existing?.createdAt ?? this.tick() });
  }

  /** Comme `ON DELETE CASCADE` : les étapes de l'objectif et tous leurs pas le suivent. */
  deleteObjective(id: string): void {
    const subtree = collectSubtree(id, [...this.objectives.values()]);

    for (const task of [...this.tasks.values()]) {
      if (subtree.has(task.objectiveId)) this.tasks.delete(task.id);
    }
    for (const objectiveId of subtree) {
      const row = this.objectives.get(objectiveId) as ObjectiveRow;
      this.objectives.delete(objectiveId);
      this.objectiveDeletedListeners.forEach((listener) => listener(row));
    }
  }

  objectivesOf(ownerId: string): ObjectiveRow[] {
    return [...this.objectives.values()].filter((row) => row.ownerId === ownerId).sort(byCreation);
  }

  tasksOf(ownerId: string): TaskRow[] {
    return [...this.tasks.values()].filter((row) => row.ownerId === ownerId).sort(byCreation);
  }

  toObjective(row: ObjectiveRow): Objective {
    const objective = new Objective(row.id, row.title);
    if (row.description) objective.setDescription(row.description);
    if (row.why) objective.setWhy(row.why);
    if (row.dueDate) objective.setDueDate(row.dueDate);
    if (row.parentId) objective.setParentId(row.parentId);
    objective.setDone(row.done);
    return objective;
  }

  toTask(row: TaskRow): Task {
    const task = new Task(row.id, row.title, row.importance, row.urgency);
    if (row.description) task.setDescription(row.description);
    if (row.dueDate) task.setDueDate(row.dueDate);
    task.setObjectiveId(row.objectiveId);
    task.setDone(row.done);
    return task;
  }
}

const byCreation = (a: { createdAt: number; id: string }, b: { createdAt: number; id: string }) =>
  a.createdAt - b.createdAt || a.id.localeCompare(b.id);

export class InMemoryObjectiveRepository extends ObjectiveRepository {
  constructor(private readonly db: InMemoryObjectiveDatabase) {
    super();
  }

  async insert(objective: Objective, ownerId: string): Promise<Objective> {
    const parentId = objective.parentId ?? null;
    if (parentId && this.db.objectives.get(parentId)?.ownerId !== ownerId) {
      throw new ObjectiveNotFoundError(parentId);
    }
    if (this.db.failWrites || this.db.objectives.has(objective.id)) {
      throw new FailToSaveObjectiveError(objective.id);
    }

    this.db.upsertObjective(toObjectiveRow(objective, ownerId));
    return this.db.toObjective(this.db.objectives.get(objective.id) as ObjectiveRow);
  }

  async updateFields(id: string, changes: ObjectiveChanges, ownerId: string): Promise<Objective | null> {
    if (this.db.failWrites) throw new Error(`Failed to update objective ${id}`);

    const row = this.db.objectives.get(id);
    if (!row || row.ownerId !== ownerId) return null;

    const updated: ObjectiveRow = {
      ...row,
      ...(changes.title !== undefined && { title: changes.title }),
      ...(changes.description !== undefined && { description: changes.description }),
      ...(changes.why !== undefined && { why: changes.why }),
      ...(changes.dueDate !== undefined && { dueDate: changes.dueDate }),
    };
    this.db.upsertObjective(updated);
    return this.db.toObjective(updated);
  }

  async findById(id: string, ownerId: string): Promise<Objective | null> {
    const rows = this.db.objectivesOf(ownerId);
    if (!rows.some((row) => row.id === id)) return null;

    const objectives = new Map(rows.map((row) => [row.id, this.db.toObjective(row)]));
    const subtree = collectSubtree(id, rows);

    for (const row of this.db.tasksOf(ownerId)) {
      if (subtree.has(row.objectiveId)) objectives.get(row.objectiveId)?.addTask(this.db.toTask(row));
    }
    for (const row of rows) {
      if (subtree.has(row.id) && row.id !== id && row.parentId) {
        objectives.get(row.parentId)?.addSubObjective(objectives.get(row.id) as Objective);
      }
    }
    return objectives.get(id) ?? null;
  }

  async findObjectiveWithASpecificTaskId(taskId: string, ownerId: string): Promise<Objective | null> {
    const task = this.db.tasks.get(taskId);
    if (!task || task.ownerId !== ownerId) return null;

    const row = this.db.objectives.get(task.objectiveId);
    if (!row || row.ownerId !== ownerId) return null;

    const objective = this.db.toObjective(row);
    for (const taskRow of this.db.tasksOf(ownerId)) {
      if (taskRow.objectiveId === row.id) objective.addTask(this.db.toTask(taskRow));
    }
    return objective;
  }

  async findMainObjectiveId(elementId: string, ownerId: string): Promise<string | null> {
    const rows = new Map(this.db.objectivesOf(ownerId).map((row) => [row.id, row]));
    const task = this.db.tasks.get(elementId);

    let row = rows.get(task?.ownerId === ownerId ? task.objectiveId : elementId);
    while (row?.parentId) row = rows.get(row.parentId);
    return row?.id ?? null;
  }

  async delete(id: string, ownerId: string): Promise<boolean> {
    if (this.db.failWrites) throw new Error(`Failed to delete objective ${id}`);

    const row = this.db.objectives.get(id);
    if (!row || row.ownerId !== ownerId) return false;

    this.db.deleteObjective(id);
    return true;
  }
}

export class InMemoryTaskRepository extends TaskRepository {
  constructor(private readonly db: InMemoryObjectiveDatabase) {
    super();
  }

  async insert(task: Task, objectiveId: string, ownerId: string): Promise<Task> {
    if (this.db.objectives.get(objectiveId)?.ownerId !== ownerId) {
      throw new ObjectiveNotFoundError(objectiveId);
    }
    if (this.db.failWrites || this.db.tasks.has(task.id)) {
      throw new FailToSaveObjectiveError(objectiveId);
    }

    this.db.upsertTask(toTaskRow(task, objectiveId, ownerId));
    return this.db.toTask(this.db.tasks.get(task.id) as TaskRow);
  }

  async findById(taskId: string, ownerId: string): Promise<Task | null> {
    const row = this.db.tasks.get(taskId);
    return row && row.ownerId === ownerId ? this.db.toTask(row) : null;
  }

  async updateFields(taskId: string, changes: TaskChanges, ownerId: string): Promise<Task | null> {
    if (this.db.failWrites) throw new Error(`Failed to update task ${taskId}`);

    const row = this.db.tasks.get(taskId);
    if (!row || row.ownerId !== ownerId) return null;

    const { objectiveId } = changes;
    if (objectiveId !== undefined && this.db.objectives.get(objectiveId)?.ownerId !== ownerId) {
      throw new ObjectiveNotFoundError(objectiveId);
    }

    const saved: TaskRow = {
      ...row,
      title: changes.title ?? row.title,
      importance: changes.importance ?? row.importance,
      urgency: changes.urgency ?? row.urgency,
      done: changes.done ?? row.done,
      objectiveId: objectiveId ?? row.objectiveId,
    };
    this.db.upsertTask(saved);
    return this.db.toTask(saved);
  }

  async delete(taskId: string, ownerId: string): Promise<boolean> {
    if (this.db.failWrites) throw new Error(`Failed to delete task ${taskId}`);

    const row = this.db.tasks.get(taskId);
    if (!row || row.ownerId !== ownerId) return false;

    return this.db.tasks.delete(taskId);
  }

  async getAllUserTasks(userId: string): Promise<Task[]> {
    return this.db.tasksOf(userId).map((row) => this.db.toTask(row));
  }
}

/** Comme l'adaptateur Supabase du BFF : l'arbre de la personne, `done` tel qu'il est en base. */
export class InMemoryGetObjectiveTreeQuery extends GetObjectiveTreeQuery {
  constructor(private readonly db: InMemoryObjectiveDatabase) {
    super();
  }

  async execute(input: GetObjectiveTreeInput): Promise<GetObjectiveTreeOutput> {
    return buildObjectiveTree(
      this.db.objectivesOf(input.ownerId).map((row) => ({
        id: row.id,
        title: row.title,
        description: row.description ?? '',
        why: row.why ?? '',
        dueDate: row.dueDate,
        done: row.done,
        parentId: row.parentId,
      })),
      this.db.tasksOf(input.ownerId).map((row) => ({
        id: row.id,
        title: row.title,
        importance: row.importance,
        urgency: row.urgency,
        done: row.done,
        objectiveId: row.objectiveId,
      })),
    );
  }
}

export class InMemoryIsMainObjectiveQuery extends IsMainObjectiveQuery {
  constructor(private readonly db: InMemoryObjectiveDatabase) {
    super();
  }

  async execute({ objectiveId }: IsMainObjectiveQueryInput): Promise<boolean> {
    const row = this.db.objectives.get(objectiveId);
    return row !== undefined && !row.parentId;
  }
}

export class InMemoryGetMainObjectiveIdQuery extends GetMainObjectiveIdQuery {
  constructor(private readonly db: InMemoryObjectiveDatabase) {
    super();
  }

  async execute({ type, id }: GetMainObjectiveIdQueryInput): Promise<string | null> {
    const objectiveId = type === 'task' ? this.db.tasks.get(id)?.objectiveId : id;

    let row = this.db.objectives.get(objectiveId ?? '');
    while (row?.parentId) row = this.db.objectives.get(row.parentId);
    return row?.id ?? null;
  }
}

/** Comme l'adaptateur Supabase : aucun filtre sur le propriétaire, qui ne change pas. */
export class InMemoryEditTaskCommand extends EditTaskCommand {
  constructor(private readonly db: InMemoryObjectiveDatabase) {
    super();
  }

  async execute({ taskId, changes }: EditTaskCommandInput): Promise<Task | null> {
    if (this.db.failWrites) throw new Error(`Failed to update task ${taskId}`);

    const row = this.db.tasks.get(taskId);
    if (!row) return null;

    const saved: TaskRow = {
      ...row,
      title: changes.title ?? row.title,
      importance: changes.importance ?? row.importance,
      urgency: changes.urgency ?? row.urgency,
      done: changes.done ?? row.done,
    };
    this.db.upsertTask(saved);
    return this.db.toTask(saved);
  }
}

/** Tout le nécessaire pour un test : la base et les adaptateurs qui la partagent. */
export function createInMemoryObjectiveInfrastructure() {
  const db = new InMemoryObjectiveDatabase();
  return {
    db,
    objectiveRepository: new InMemoryObjectiveRepository(db),
    taskRepository: new InMemoryTaskRepository(db),
    editTaskCommand: new InMemoryEditTaskCommand(db),
    getMainObjectiveIdQuery: new InMemoryGetMainObjectiveIdQuery(db),
    isMainObjectiveQuery: new InMemoryIsMainObjectiveQuery(db),
    getObjectiveTreeQuery: new InMemoryGetObjectiveTreeQuery(db),
  };
}

function toObjectiveRow(objective: Objective, ownerId: string): Omit<ObjectiveRow, 'createdAt'> {
  return {
    id: objective.id,
    ownerId,
    title: objective.title,
    description: objective.description ?? null,
    why: objective.why ?? null,
    dueDate: objective.dueDate ?? null,
    done: objective.done,
    parentId: objective.parentId ?? null,
  };
}

function toTaskRow(task: Task, objectiveId: string, ownerId: string): Omit<TaskRow, 'createdAt'> {
  return {
    id: task.id,
    ownerId,
    title: task.title,
    description: task.description ?? null,
    dueDate: task.dueDate ?? null,
    done: task.done,
    importance: task.importance,
    urgency: task.urgency,
    objectiveId,
  };
}

function collectSubtree(rootId: string, rows: ObjectiveRow[]): Set<string> {
  const subtree = new Set([rootId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const row of rows) {
      if (row.parentId && subtree.has(row.parentId) && !subtree.has(row.id)) {
        subtree.add(row.id);
        grew = true;
      }
    }
  }
  return subtree;
}
