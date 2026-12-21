import { SequentialIdGenerator } from '@org/chore/testing';
import { createInMemoryCollaborationInfrastructure, seedCollaboration } from '@org/collaboration/testing';
import { EventPublisher } from '@org/event-bus';
import { createInMemoryObjectiveInfrastructure, seedObjective, seedTask } from '@org/objective/testing';
import { InMemoryWorkflowStateStore, WorkflowLogger } from '@org/workflow-runtime';
import { InvitationOutcomeEvent } from '../events/invitation-events';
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

/** Relire jusqu'à obtenir une valeur, comme un consommateur qui attend un événement (en accéléré). */
async function eventually<T>(read: () => T | undefined, what: string, timeoutMs = 2000): Promise<T> {
  const deadline = Date.now() + timeoutMs;

  for (;;) {
    const value = read();
    if (value !== undefined) return value;
    if (Date.now() > deadline) throw new Error(`Jamais arrivé : ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
}

/**
 * Un workflow complet branché sur des doublures en mémoire, construit comme dans l'API : il reçoit ses
 * dépendances, et bâtit lui-même sa machine et son runtime.
 *
 * Alice possède l'objectif `o1` (« Courir un marathon »), son étape `s1` et le pas `t1` ; Carol y collabore
 * déjà, en lecture. Mallory possède `m1`. Bob a un compte, `nouveau@apex.test` n'en a pas.
 *
 * Les demandes s'appellent `request-1`, `request-2`… et les événements `event-1`, `event-2`…, dans l'ordre.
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
  /** Tout ce que le workflow a publié, dans l'ordre. */
  const events: InvitationOutcomeEvent[] = [];
  /** Où le workflow publie : une doublure qui garde ce qu'elle reçoit (un test peut l'espionner). */
  const eventPublisher: EventPublisher = {
    publish: async (event) => void events.push(event as InvitationOutcomeEvent),
  };

  let requests = 0;
  let published = 0;

  /** Les dépendances du workflow. Un test peut en changer une (la clé de la prochaine demande…). */
  const deps: InviteCollaboratorWorkflowDependencies = {
    objectives: objectives.objectiveRepository,
    collaborations: collaboration.repository,
    accounts: invitation.accountLookup,
    emailComposer: invitation.emailComposer,
    emailSender: invitation.emailSender,
    idGenerator: new SequentialIdGenerator('invitation'),
    workflowStates,
    eventPublisher,
    runtimeOptions: { logger: silentLogger },
    newRequestId: () => `request-${(requests += 1)}`,
    newEventId: () => `event-${(published += 1)}`,
  };
  const build = () => new InviteCollaboratorWorkflow(deps);
  const workflow = build();

  /**
   * Demander une invitation, comme l'API : la personne connectée est celle qui demande, avec son nom et son
   * adresse. Rend ce que rend le geste : la demande prise en compte, pas son issue.
   */
  const request = (input: Omit<InviteCollaboratorInput, 'invitedBy'>) => {
    const owner = accounts.get(input.ownerId);
    if (!owner) throw new Error(`No account ${input.ownerId}`);
    return workflow.invite({
      ...input,
      invitedBy: { name: owner.displayName ?? owner.email, email: owner.email },
    });
  };

  /** L'événement qui dit l'issue de cette demande, dès qu'il est publié. */
  const outcomeOf = (requestId: string) =>
    eventually(
      () => events.find((event) => event.payload.requestId === requestId),
      `l'issue de la demande ${requestId}`,
    );

  /**
   * Demander une invitation, puis attendre son issue comme le fait le reste de l'application : par
   * l'événement que le workflow publie. L'instance a alors quitté la mémoire.
   */
  const invite = async (input: Omit<InviteCollaboratorInput, 'invitedBy'>) => {
    const accepted = await request(input);
    if (!accepted.success) {
      throw new Error(`La demande n'a pas été prise en compte : ${accepted.error.message}`);
    }

    const outcome = await outcomeOf(accepted.data.requestId);
    await workflow.idle();
    return outcome;
  };

  return {
    workflow,
    /** Un autre processus sur le même stockage (un redémarrage du serveur). */
    restart: build,
    deps,
    objectives,
    collaboration,
    /** Les invitations et les collaborations, telles que la base les tient. */
    db: collaboration.db,
    emailComposer: invitation.emailComposer,
    emailSender: invitation.emailSender,
    workflowStates,
    eventPublisher,
    events,
    request,
    outcomeOf,
    invite,
  };
}
