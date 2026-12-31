import { Result, runWithResult } from '@org/chore';
import { EditTaskCommand } from '../commands/edit-task.command';
import { TaskCommandOutput } from '../mappers/command-output.mapper';
import { editSharedTask, TASK_EDITION_ERRORS } from './edit-task';

export interface CompleteTaskInput {
  taskId: string;
}

/**
 * Marquer un pas comme fait. Déjà fait, la commande réussit sans effet. Que la personne puisse écrire dans l'arbre
 * du pas est vérifié avant, à l'entrée de l'API (ADR 0015) : le geste ne sait pas qui le fait.
 */
export class CompleteTaskUsecase {
  constructor(private readonly editTask: EditTaskCommand) {}

  execute({ taskId }: CompleteTaskInput): Promise<Result<TaskCommandOutput>> {
    return runWithResult<TaskCommandOutput>(
      () => editSharedTask(this.editTask, taskId, { done: true }),
      TASK_EDITION_ERRORS,
      'Failed to complete task',
    );
  }
}
