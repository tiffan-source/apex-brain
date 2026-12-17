import { Task, TaskChanges } from '@org/objective';
import { Database } from '../../database.types';

export type TaskRow = Omit<Database['public']['Tables']['tasks']['Row'], 'created_at'>;

export class TaskMapper {
  static toDomain(row: TaskRow): Task {
    const task = new Task(row.id, row.title, row.importance, row.urgency);

    if (row.description) task.setDescription(row.description);
    if (row.due_date) task.setDueDate(new Date(row.due_date));
    task.setObjectiveId(row.objective_id);
    task.setDone(row.done);

    return task;
  }

  /** Toutes les colonnes d'un pas, sauf son propriétaire et son porteur (enregistrement d'un arbre). */
  static toPersistence(task: Task): Omit<TaskRow, 'objective_id' | 'user_id'> {
    return {
      id: task.id,
      title: task.title,
      description: task.description ?? null,
      importance: task.importance,
      urgency: task.urgency,
      due_date: task.dueDate ? task.dueDate.toISOString() : null,
      done: task.done,
    };
  }

  /** Les colonnes nommées par le changement ; un champ absent (`undefined`) n'est pas envoyé. */
  static toColumns(
    changes: TaskChanges,
  ): Partial<Pick<TaskRow, 'title' | 'importance' | 'urgency' | 'done' | 'objective_id'>> {
    return {
      title: changes.title,
      importance: changes.importance,
      urgency: changes.urgency,
      done: changes.done,
      objective_id: changes.objectiveId,
    };
  }
}
