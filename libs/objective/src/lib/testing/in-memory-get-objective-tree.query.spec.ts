import { describeGetObjectiveTreeQueryContract } from './get-objective-tree.query.contract';
import { createInMemoryObjectiveInfrastructure } from './in-memory-objective.database';

describeGetObjectiveTreeQueryContract('en mémoire', () => {
  const infra = createInMemoryObjectiveInfrastructure();
  let next = 0;
  const newId = (prefix: string) => `${prefix}-${++next}`;

  return {
    query: infra.getObjectiveTreeQuery,
    objectives: infra.objectiveRepository,
    tasks: infra.taskRepository,
    newId,
    newPerson: async (label) => newId(label),
  };
});
