import { IdGenerator, Result, runWithResult } from '@org/chore';
import { ObjectiveRepository } from '../protocols/objective.repository';
import { Objective } from '../models/objective';
import { ObjectiveNotFoundError } from '../errors/objective-not-found.error';
import { FailToSaveObjectiveError } from '../errors/fail-to-save-objective.error';
import { ObjectiveCommandOutput, toObjectiveCommandOutput } from '../mappers/command-output.mapper';

export interface AddSubObjectiveInput {
  parentObjectiveId: string;
  title: string;
  ownerId: string;
}

export type AddSubObjectiveOutput = ObjectiveCommandOutput;

/** Ajouter une étape sous un objectif ou une étape. */
export class AddSubObjectiveUsecase {
  constructor(
    private readonly objectiveRepository: ObjectiveRepository,
    private readonly idGenerator: IdGenerator,
  ) {}

  async execute(input: AddSubObjectiveInput): Promise<Result<AddSubObjectiveOutput>> {
    return runWithResult<AddSubObjectiveOutput>(
      async () => {
        const subObjective = new Objective(this.idGenerator.generateId(), input.title);
        subObjective.setParentId(input.parentObjectiveId);

        return toObjectiveCommandOutput(await this.objectiveRepository.insert(subObjective, input.ownerId));
      },
      [ObjectiveNotFoundError, FailToSaveObjectiveError],
      'Failed to add sub-objective',
    );
  }
}
