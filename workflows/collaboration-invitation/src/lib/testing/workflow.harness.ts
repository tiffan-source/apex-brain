import { SequentialIdGenerator } from '@org/chore/testing';
import { createInMemoryCollaborationInfrastructure, seedCollaboration } from '@org/collaboration/testing';
import { createInMemoryObjectiveInfrastructure, seedObjective, seedTask } from '@org/objective/testing';
import { InMemoryWorkflowStateStore, WorkflowLogger } from '@org/workflow-runtime';
import { InvitationContext, InviteCollaboratorInput } from '../model/invitation.model';
import {
  InviteCollaboratorWorkflow,
  InviteCollaboratorWorkflowDependencies,
} from '../workflow/invite-collaborator.workflow';
import { createInMemoryInvitationInfrastructure } from './in-memory-invitation.infrastructure';

export const silentLogger: WorkflowLogger & { errors: unknown[] } = {
  errors: [],
  error(_message, error) {
    this.errors.push(error);
  },
  warn() {
    /* rien */
  },
};

type Account = { id: string; email: string; displayName?: string };

/**
 * Un workflow complet branché sur des doublures en mémoire, construit comme dans l'API : il reçoit ses
 * dépendances, et bâtit lui-même sa machine et son runtime.
 *
 * Alice possède l'objectif `o1` (« Courir un marathon »), son étape `s1` et le pas `t1` ; Carol y collabore
 * déjà, en lecture. Mallory possède `m1`. Bob a un compte, `nouveau@apex.test` n'en a pas.
 */
export function createWorkflowHarness() {
  const objectives = createInMemoryObjectiveInfrastructure();
  seedObjective(objectives.db, { id: 'o1', ownerId: 'alice', title: 'Courir un marathon' });
  seedObjective(objectives.db, { id: 's1', ownerId: 'alice', parentId: 'o1', title: 'Préparer le corps' });
  seedTask(objectives.db, { id: 't1', ownerId: 'alice', objectiveId: 's1' });
  seedObjective(objectives.db, { id: 'm1', ownerId: 'mallory' });

  const accounts = new Map<string, Account>(
    [
      { id: 'alice', email: 'alice@apex.test', displayName: 'Alice Martin' },
      { id: 'bob', email: 'bob@apex.test' },
      { id: 'carol', email: 'carol@apex.test', displayName: 'Carol' },
      { id: 'mallory', email: 'mallory@apex.test' },
    ].map((account) => [account.id, account]),
  );

  // La collaboration lit les tables des objectifs, comme son adaptateur Supabase.
  const collaboration = createInMemoryCollaborationInfrastructure({ tables: objectives.db, accounts });
  seedCollaboration(collaboration.db, { objectiveId: 'o1', collaboratorId: 'carol', right: 'read' });

  const invitation = createInMemoryInvitationInfrastructure({ accounts });
  const workflowStates = new InMemoryWorkflowStateStore<InvitationContext>();

  const deps: InviteCollaboratorWorkflowDependencies = {
    objectives: objectives.objectiveRepository,
    collaborations: collaboration.repository,
    accounts: invitation.accountLookup,
    emailComposer: invitation.emailComposer,
    emailSender: invitation.emailSender,
    idGenerator: new SequentialIdGenerator('invitation'),
    workflowStates,
    runtimeOptions: { logger: silentLogger },
  };
  const workflow = new InviteCollaboratorWorkflow(deps);

  return {
    workflow,
    deps,
    objectives,
    collaboration,
    /** Les invitations et les collaborations, telles que la base les tient. */
    db: collaboration.db,
    emailComposer: invitation.emailComposer,
    emailSender: invitation.emailSender,
    workflowStates,
    /** Comme l'API : le propriétaire est la personne connectée, avec son nom et son adresse. */
    invite: (input: Omit<InviteCollaboratorInput, 'invitedBy'>) => {
      const owner = accounts.get(input.ownerId);
      if (!owner) throw new Error(`No account ${input.ownerId}`);
      return workflow.invite({
        ...input,
        invitedBy: { name: owner.displayName ?? owner.email, email: owner.email },
      });
    },
  };
}
