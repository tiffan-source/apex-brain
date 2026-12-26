import { IdGenerator, Result, runWithResult } from '@org/chore';
import type { EventPublisher } from '@org/event-bus';
import type { WorkflowAnnouncement, WorkflowRuntimeOptions } from '@org/workflow-runtime';
import { ApplicationWorkflow, WorkflowRuntime, WorkflowStateStore } from '@org/workflow-runtime';
import {
  OBJECTIVE_INVITATION_EVENTS,
  OBJECTIVE_INVITATION_WORKFLOW,
  ObjectiveInvitationEvent,
} from '../events/objective-invitation-events';
import {
  getMachine,
  InvitationContext,
  InvitationMachine,
  InvitationRequest,
  MachineDependencies,
} from './machine';

/** Tout ce dont le workflow a besoin. De chaque service, il ne connaît que le protocole. */
export type InviteToObjectiveWorkflowDependencies = MachineDependencies & {
  /** Les ids de la demande, de l'invitation et de l'événement. */
  idGenerator: IdGenerator;
  /** Où l'état de chaque instance est gardé. */
  workflowStates: WorkflowStateStore<InvitationContext>;
  runtimeOptions?: WorkflowRuntimeOptions;
  /** Où il publie l'issue d'une demande. */
  eventPublisher: EventPublisher;
};

/**
 * Le workflow « inviter une personne sur un objectif » (docs/adr/0016) : il relie les domaines objectif, personne
 * et invitation, qui ne se connaissent pas, et porte les règles qui les traversent.
 *
 * `request` prend la demande et rend son id, sans en attendre la fin : l'issue arrive par un événement
 * (`ObjectiveInvitationEvent`). Que la personne ait le droit d'inviter se vérifie avant, à l'entrée de l'API.
 */
export class InviteToObjectiveWorkflow extends ApplicationWorkflow<
  InvitationMachine,
  InviteToObjectiveWorkflowDependencies
> {
  protected buildRuntime(): WorkflowRuntime<InvitationMachine> {
    const { objectiveService, userService, invitationService, workflowStates, runtimeOptions } = this.deps;

    return new WorkflowRuntime(
      {
        name: OBJECTIVE_INVITATION_WORKFLOW,
        machine: getMachine({ objectiveService, userService, invitationService }),
        onAnnouncement: (announcement) => this.deps.eventPublisher.publish(this.toEvent(announcement)),
      },
      workflowStates,
      runtimeOptions,
    );
  }

  /** Prendre une demande d'invitation : une nouvelle instance, sous l'id rendu. */
  request(input: Omit<InvitationRequest, 'invitationId'>): Promise<Result<{ requestId: string }>> {
    return runWithResult(
      async () => {
        const requestId = this.deps.idGenerator.generateId();
        const invitationId = this.deps.idGenerator.generateId();
        const instance = await this.runtime.obtain(requestId, { create: true });

        instance?.actor.send({ type: 'invitation.request', request: { ...input, invitationId } });
        return { requestId };
      },
      [],
      'Failed to take the invitation request',
    );
  }

  private toEvent({
    key,
    fact,
    snapshot,
  }: WorkflowAnnouncement<InvitationMachine>): ObjectiveInvitationEvent {
    const id = this.deps.idGenerator.generateId();
    const { userId, objectiveId } = snapshot.context;
    const request = { requestId: key, userId, objectiveId };

    switch (fact.type) {
      case 'succeeded':
        return {
          id,
          type: OBJECTIVE_INVITATION_EVENTS.succeeded,
          payload: { ...request, invitationId: fact.invitationId },
        };
      case 'failed':
        return {
          id,
          type: OBJECTIVE_INVITATION_EVENTS.failed,
          payload: { ...request, code: fact.code, message: fact.message },
        };
    }
  }
}
