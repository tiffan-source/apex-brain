import { IdGenerator, Result, runWithResult } from '@org/chore';
import { TaskRepository } from '../protocols/task.repository';
import { Task } from '../models/task';
import { ObjectiveNotFoundError } from '../errors/objective-not-found.error';
import { FailToSaveObjectiveError } from '../errors/fail-to-save-objective.error';
import { TaskCommandOutput, toTaskCommandOutput } from '../mappers/command-output.mapper';

export interface AddTaskToObjectiveInput {
  /** L'objectif ou l'étape qui reçoit le pas. */
  objectiveId: string;
  title: string;
  importance: number;
  urgency: number;
  ownerId: string;
}

export type AddTaskToObjectiveOutput = TaskCommandOutput;

/** Ajouter un pas à un objectif ou à une étape. */
export class AddTaskToObjectiveUsecase {
  constructor(
    private readonly repository: TaskRepository,
    private readonly idGenerator: IdGenerator,
  ) {}

  async execute(input: AddTaskToObjectiveInput): Promise<Result<AddTaskToObjectiveOutput>> {
    return runWithResult<AddTaskToObjectiveOutput>(
      async () => {
        const newTask = new Task(this.idGenerator.generateId(), input.title, input.importance, input.urgency);

        return toTaskCommandOutput(await this.repository.insert(newTask, input.objectiveId, input.ownerId));
      },
      [ObjectiveNotFoundError, FailToSaveObjectiveError],
      'Failed to add task to objective',
    );
  }
}
