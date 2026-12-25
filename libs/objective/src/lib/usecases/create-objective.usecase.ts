import { Result, runWithResult } from '@org/chore';
import { Objective } from '../models/objective';
import { ObjectiveRepository } from '../protocols/objective.repository';
import { FailToSaveObjectiveError } from '../errors/fail-to-save-objective.error';
import { ObjectiveCommandOutput, toObjectiveCommandOutput } from '../mappers/command-output.mapper';

export interface CreateObjectiveInput {
  /** L'id du nouvel objectif, choisi par le serveur : sa propriété s'enregistre avant lui (ADR 0015). */
  id: string;
  title: string;
  description?: string;
  why?: string;
  dueDate?: Date;
  ownerId: string;
}

export type CreateObjectiveOutput = ObjectiveCommandOutput;

/** Définir un nouvel objectif principal. */
export class CreateObjectiveUsecase {
  constructor(private readonly repository: ObjectiveRepository) {}

  async execute(input: CreateObjectiveInput): Promise<Result<CreateObjectiveOutput>> {
    return runWithResult<CreateObjectiveOutput>(
      async () => {
        const newObjective = new Objective(input.id, input.title);

        if (input.description) {
          newObjective.setDescription(input.description);
        }

        if (input.why) {
          newObjective.setWhy(input.why);
        }

        if (input.dueDate) {
          newObjective.setDueDate(input.dueDate);
        }

        return toObjectiveCommandOutput(await this.repository.insert(newObjective, input.ownerId));
      },
      [FailToSaveObjectiveError],
      'Failed to create objective',
    );
  }
}
