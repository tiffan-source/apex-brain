import { Result, runWithResult } from '@org/chore';
import { FailToSaveObjectiveError } from '../errors/fail-to-save-objective.error';
import { ObjectiveNotFoundError } from '../errors/objective-not-found.error';
import { TaskNotFoundError } from '../errors/task-not-found.error';
import { TaskCommandOutput, toTaskCommandOutput } from '../mappers/command-output.mapper';
import { Task } from '../models/task';
import { ObjectiveRepository } from '../protocols/objective.repository';
import { TaskRepository } from '../protocols/task.repository';

export interface MoveTaskInput {
  taskId: string;
  /** L'objectif ou l'étape de l'arbre du pas qui doit le porter. */
  objectiveId: string;
  ownerId: string;
}

/**
 * Déplacer un pas dans son arbre : vers l'objectif principal ou une de ses étapes, à n'importe quel
 * niveau. Vers l'élément qui le porte déjà, la commande réussit sans effet. Une destination hors de
 * l'arbre est introuvable (ADR 0011) : rien ne dit à la personne si elle existe ailleurs.
 * Seul le porteur est écrit.
 */
export class MoveTaskUsecase {
  constructor(
    private readonly objectives: ObjectiveRepository,
    private readonly tasks: TaskRepository,
  ) {}

  execute(input: MoveTaskInput): Promise<Result<TaskCommandOutput>> {
    return runWithResult<TaskCommandOutput>(
      async () => {
        const { taskId, objectiveId, ownerId } = input;

        const task = await this.tasks.findById(taskId, ownerId);
        if (!task) {
          throw new TaskNotFoundError(taskId);
        }

        if (task.objectiveId === objectiveId) {
          return toTaskCommandOutput(task);
        }

        const [sourceTree, targetTree, target] = await Promise.all([
          this.objectives.findMainObjectiveId(task.objectiveId as string, ownerId),
          this.objectives.findMainObjectiveId(objectiveId, ownerId),
          // L'arbre d'un pas est aussi celui de son id : il faut vérifier que la destination est un
          // objectif ou une étape.
          this.objectives.findById(objectiveId, ownerId),
        ]);
        if (!target || sourceTree !== targetTree) {
          throw new ObjectiveNotFoundError(objectiveId);
        }

        return toTaskCommandOutput(await this.changeHolder(taskId, objectiveId, ownerId));
      },
      [TaskNotFoundError, ObjectiveNotFoundError, FailToSaveObjectiveError],
      'Failed to move task',
    );
  }

  private async changeHolder(taskId: string, objectiveId: string, ownerId: string): Promise<Task> {
    let task: Task | null;
    try {
      task = await this.tasks.updateFields(taskId, { objectiveId }, ownerId);
    } catch (error) {
      // La destination peut avoir été effacée depuis la vérification.
      if (error instanceof ObjectiveNotFoundError) throw error;
      throw new FailToSaveObjectiveError(objectiveId);
    }

    if (!task) {
      throw new TaskNotFoundError(taskId);
    }
    return task;
  }
}
