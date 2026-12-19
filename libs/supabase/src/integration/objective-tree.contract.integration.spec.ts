import { describeGetObjectiveTreeQueryContract } from '@org/objective/testing';
import { SupabaseGetObjectiveTreeQuery } from '../lib/objectives/bff/get-objective-tree.query';
import { SupabaseObjectiveRepository } from '../lib/objectives/repositories/objective.repository';
import { SupabaseTaskRepository } from '../lib/objectives/repositories/task.repository';
import {
  createIntegrationAccess,
  createTestUser,
  integrationEnabled,
  testId,
} from './supabase-test-environment';

describe.skipIf(!integrationEnabled)('Supabase — arbre de la personne (intégration)', () => {
  describeGetObjectiveTreeQueryContract('Supabase', () => {
    const access = createIntegrationAccess();

    return {
      query: new SupabaseGetObjectiveTreeQuery(access),
      objectives: new SupabaseObjectiveRepository(access),
      tasks: new SupabaseTaskRepository(access),
      newId: testId,
      newPerson: async (label) => (await createTestUser(label)).id,
    };
  });
});
