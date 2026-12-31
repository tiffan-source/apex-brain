import { EditTaskCommand, EditTaskCommandInput } from '../commands/edit-task.command';
import { FailToSaveTaskError } from '../errors/fail-to-save-task.error';
import { TaskNotFoundError } from '../errors/task-not-found.error';
import { TaskCommandOutput, toTaskCommandOutput } from '../mappers/command-output.mapper';
import { Task } from '../models/task';
import { TaskChanges, TaskRepository } from '../protocols/task.repository';

/** Les erreurs attendues d'une commande qui modifie un pas sans le déplacer. */
export const TASK_EDITION_ERRORS = [TaskNotFoundError, FailToSaveTaskError];

/**
 * Le geste commun aux commandes qui modifient un pas sans le déplacer : écrire les seuls champs que le geste
 * change, et rendre le pas tel qu'il est enregistré. L'accès à l'arbre du pas est déjà vérifié.
 */
export function editSharedTask(
  command: EditTaskCommand,
  taskId: string,
  changes: EditTaskCommandInput['changes'],
): Promise<TaskCommandOutput> {
  return savedTask(taskId, () => command.execute({ taskId, changes }));
}

/** Le même geste au nom de son propriétaire, pour les commandes que la garde d'autorisation ne couvre pas encore. */
export function editTask(
  repository: TaskRepository,
  taskId: string,
  ownerId: string,
  changes: TaskChanges,
): Promise<TaskCommandOutput> {
  return savedTask(taskId, () => repository.updateFields(taskId, changes, ownerId));
}

async function savedTask(taskId: string, save: () => Promise<Task | null>): Promise<TaskCommandOutput> {
  let task: Task | null;
  try {
    task = await save();
  } catch {
    throw new FailToSaveTaskError(taskId);
  }

  if (!task) {
    throw new TaskNotFoundError(taskId);
  }

  return toTaskCommandOutput(task);
}
