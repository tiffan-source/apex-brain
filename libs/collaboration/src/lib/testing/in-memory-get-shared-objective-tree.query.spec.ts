import { describeGetSharedObjectiveTreeQueryContract } from './get-shared-objective-tree.query.contract';
import { createInMemoryCollaborationInfrastructure } from './in-memory-collaboration.database';
import { StandaloneTables } from './seed';

describeGetSharedObjectiveTreeQueryContract('en mémoire', () => {
  const tables = new StandaloneTables();
  const infra = createInMemoryCollaborationInfrastructure({ tables, accounts: tables.accounts });
  let next = 0;
  const newId = (prefix: string) => `${prefix}-${++next}`;

  return {
    query: infra.getSharedObjectiveTreeQuery,

    async newPerson(label, options = {}) {
      const id = newId(label);
      const email = `${id}@apex.test`;
      tables.addAccount({ id, email, ...(options.displayName && { displayName: options.displayName }) });
      return { id, email };
    },

    async addObjective(ownerId, objective) {
      const id = newId(objective.parentId ? 's' : 'o');
      tables.addObjective({
        id,
        ownerId,
        title: objective.title,
        description: objective.description ?? null,
        why: objective.why ?? null,
        dueDate: objective.dueDate ?? null,
        done: objective.done ?? false,
        parentId: objective.parentId ?? null,
      });
      return id;
    },

    async addTask(_ownerId, task) {
      const id = newId('t');
      tables.addTask({ id, ...task, done: task.done ?? false });
      return id;
    },

    // Comme le font les commandes : le propriétaire invite l'adresse, la personne accepte.
    async share(objectiveId, ownerId, collaborator, right) {
      const invitation = await infra.repository.insertInvitation(
        { id: newId('i'), objectiveId, email: collaborator.email, right },
        ownerId,
      );
      if (!invitation) throw new Error(`Objective ${objectiveId} does not belong to ${ownerId}`);
      await infra.repository.acceptInvitation(invitation.id, collaborator);
    },
  };
});
