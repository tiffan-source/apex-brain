import { FailToSaveTaskError } from '../errors/fail-to-save-task.error';
import { TaskNotFoundError } from '../errors/task-not-found.error';
import { TaskCommandOutput, toTaskCommandOutput } from '../mappers/command-output.mapper';
import { Task } from '../models/task';
import { TaskChanges, TaskRepository } from '../protocols/task.repository';

/** Les erreurs attendues d'une commande qui modifie un pas sans le déplacer. */
export const TASK_EDITION_ERRORS = [TaskNotFoundError, FailToSaveTaskError];

/**
 * Le geste commun aux commandes qui modifient un pas sans le déplacer : écrire, au nom de son
 * propriétaire, les seuls champs que le geste change, et rendre le pas tel qu'il est enregistré.
 */
export async function editTask(
  repository: TaskRepository,
  taskId: string,
  ownerId: string,
  changes: TaskChanges,
): Promise<TaskCommandOutput> {
  let task: Task | null;
  try {
    task = await repository.updateFields(taskId, changes, ownerId);
  } catch {
    throw new FailToSaveTaskError(taskId);
  }

  if (!task) {
    throw new TaskNotFoundError(taskId);
  }

  return toTaskCommandOutput(task);
}
