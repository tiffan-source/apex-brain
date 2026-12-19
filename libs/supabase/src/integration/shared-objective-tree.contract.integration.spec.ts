import { describeGetSharedObjectiveTreeQueryContract } from '@org/collaboration/testing';
import { Objective, Task } from '@org/objective';
import { SupabaseGetSharedObjectiveTreeQuery } from '../lib/collaboration/bff/get-shared-objective-tree.query';
import { SupabaseCollaborationRepository } from '../lib/collaboration/collaboration.repository';
import { SupabaseObjectiveRepository } from '../lib/objectives/repositories/objective.repository';
import { SupabaseTaskRepository } from '../lib/objectives/repositories/task.repository';
import {
  createIntegrationAccess,
  createTestUser,
  integrationEnabled,
  testId,
} from './supabase-test-environment';

describe.skipIf(!integrationEnabled)('Supabase — arbres partagés (intégration)', () => {
  describeGetSharedObjectiveTreeQueryContract('Supabase', () => {
    const access = createIntegrationAccess();
    const objectives = new SupabaseObjectiveRepository(access);
    const tasks = new SupabaseTaskRepository(access);
    const collaborations = new SupabaseCollaborationRepository(access);

    return {
      query: new SupabaseGetSharedObjectiveTreeQuery(access),

      async newPerson(label, options = {}) {
        const { id, email } = await createTestUser(label, options);
        return { id, email };
      },

      async addObjective(ownerId, row) {
        const objective = new Objective(testId(row.parentId ? 's' : 'o'), row.title);
        if (row.parentId) objective.setParentId(row.parentId);
        if (row.description) objective.setDescription(row.description);
        if (row.why) objective.setWhy(row.why);
        if (row.dueDate) objective.setDueDate(row.dueDate);
        objective.setDone(row.done ?? false);
        return (await objectives.insert(objective, ownerId)).id;
      },

      async addTask(ownerId, row) {
        const task = new Task(testId('t'), row.title, row.importance, row.urgency);
        task.setDone(row.done ?? false);
        return (await tasks.insert(task, row.objectiveId, ownerId)).id;
      },

      // Comme le font les commandes : le propriétaire invite l'adresse, la personne accepte.
      async share(objectiveId, ownerId, collaborator, right) {
        const invitation = await collaborations.insertInvitation(
          { id: testId('i'), objectiveId, email: collaborator.email, right },
          ownerId,
        );
        if (!invitation) throw new Error(`Objective ${objectiveId} does not belong to ${ownerId}`);
        await collaborations.acceptInvitation(invitation.id, collaborator);
      },
    };
  });
});
