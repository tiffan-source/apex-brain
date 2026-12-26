import { IsMainObjectiveQuery } from '@org/objective';
import { IObjectiveActor } from '../workflow/actors.protocols';

/** L'acteur objectif du workflow, branché sur `@org/objective`. */
export class ObjectiveService implements IObjectiveActor {
  constructor(private readonly isMainObjectiveQuery: IsMainObjectiveQuery) {}

  isMainObjective(objectiveId: string, ownerId: string): Promise<boolean> {
    return this.isMainObjectiveQuery.execute({ objectiveId, ownerId });
  }
}
