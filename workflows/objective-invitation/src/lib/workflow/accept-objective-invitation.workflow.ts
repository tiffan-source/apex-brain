import { IdGenerator, Result, runWithResult } from '@org/chore';
import type { EventPublisher } from '@org/event-bus';
import type { WorkflowAnnouncement, WorkflowRuntimeOptions } from '@org/workflow-runtime';
import { ApplicationWorkflow, WorkflowRuntime, WorkflowStateStore } from '@org/workflow-runtime';
import {
  OBJECTIVE_INVITATION_ACCEPTANCE_EVENTS,
  OBJECTIVE_INVITATION_ACCEPTANCE_WORKFLOW,
  ObjectiveInvitationAcceptanceEvent,
} from '../events/objective-invitation-acceptance-events';
import {
  AcceptanceContext,
  AcceptanceMachine,
  AcceptanceMachineDependencies,
  AcceptanceRequest,
  getAcceptanceMachine,
} from './accept-objective-invitation.machine';

/** Tout ce dont le workflow a besoin. De chaque service, il ne connaît que le protocole. */
export type AcceptObjectiveInvitationWorkflowDependencies = AcceptanceMachineDependencies & {
  /** Les ids de la demande et de l'événement. */
  idGenerator: IdGenerator;
  /** Où l'état de chaque instance est gardé. */
  workflowStates: WorkflowStateStore<AcceptanceContext>;
  runtimeOptions?: WorkflowRuntimeOptions;
  /** Où il publie l'issue d'une demande. */
  eventPublisher: EventPublisher;
};

/**
 * Le workflow « accepter une invitation sur un objectif » (docs/adr/0016) : l'invité devient collaborateur avec le
 * droit proposé, et l'invitation disparaît.
 *
 * `request` prend la demande et rend son id, sans en attendre la fin : l'issue arrive par un événement
 * (`ObjectiveInvitationAcceptanceEvent`). Que l'invitation soit adressée à la personne est une de ses étapes :
 * l'entrée de l'API ne peut pas le savoir, OpenFGA ne connaissant pas les invitations.
 */
export class AcceptObjectiveInvitationWorkflow extends ApplicationWorkflow<
  AcceptanceMachine,
  AcceptObjectiveInvitationWorkflowDependencies
> {
  protected buildRuntime(): WorkflowRuntime<AcceptanceMachine> {
    const {
      invitationService,
      userService,
      objectiveService,
      collaborationService,
      workflowStates,
      runtimeOptions,
    } = this.deps;

    return new WorkflowRuntime(
      {
        name: OBJECTIVE_INVITATION_ACCEPTANCE_WORKFLOW,
        machine: getAcceptanceMachine({
          invitationService,
          userService,
          objectiveService,
          collaborationService,
        }),
        onAnnouncement: (announcement) => this.deps.eventPublisher.publish(this.toEvent(announcement)),
      },
      workflowStates,
      runtimeOptions,
    );
  }

  /** Prendre une demande d'acceptation : une nouvelle instance, sous l'id rendu. */
  request(request: AcceptanceRequest): Promise<Result<{ requestId: string }>> {
    return runWithResult(
      async () => {
        const requestId = this.deps.idGenerator.generateId();
        const instance = await this.runtime.obtain(requestId, { create: true });

        instance?.actor.send({ type: 'acceptance.request', request });
        return { requestId };
      },
      [],
      'Failed to take the acceptance request',
    );
  }

  private toEvent({
    key,
    fact,
    snapshot,
  }: WorkflowAnnouncement<AcceptanceMachine>): ObjectiveInvitationAcceptanceEvent {
    const id = this.deps.idGenerator.generateId();
    const { userId, invitationId } = snapshot.context;
    const request = { requestId: key, userId, invitationId };

    switch (fact.type) {
      case 'succeeded':
        return {
          id,
          type: OBJECTIVE_INVITATION_ACCEPTANCE_EVENTS.succeeded,
          payload: { ...request, objectiveId: fact.objectiveId },
        };
      case 'failed':
        return {
          id,
          type: OBJECTIVE_INVITATION_ACCEPTANCE_EVENTS.failed,
          payload: { ...request, code: fact.code, message: fact.message },
        };
    }
  }
}
