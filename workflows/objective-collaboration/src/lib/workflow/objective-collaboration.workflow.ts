import { IdGenerator, Result, runWithResult } from '@org/chore';
import type { EventPublisher } from '@org/event-bus';
import type { WorkflowAnnouncement, WorkflowRuntimeOptions } from '@org/workflow-runtime';
import { ApplicationWorkflow, WorkflowRuntime, WorkflowStateStore } from '@org/workflow-runtime';
import {
  OBJECTIVE_COLLABORATION_EVENTS,
  OBJECTIVE_COLLABORATION_WORKFLOW,
  ObjectiveCollaborationEvent,
} from '../events/objective-collaboration-events';
import {
  CollaborationAnnouncement,
  CollaborationContext,
  CollaborationMachine,
  getMachine,
  MachineDependencies,
  RemovalRequest,
  RightChangeRequest,
} from './machine';

/** Tout ce dont le workflow a besoin. De chaque service, il ne connaît que le protocole. */
export type ObjectiveCollaborationWorkflowDependencies = MachineDependencies & {
  /** Les ids de la demande et de l'événement. */
  idGenerator: IdGenerator;
  /** Où l'état de chaque instance est gardé. */
  workflowStates: WorkflowStateStore<CollaborationContext>;
  runtimeOptions?: WorkflowRuntimeOptions;
  /** Où il publie l'issue d'une demande. */
  eventPublisher: EventPublisher;
};

/** Le stockage des états est commun à tous les workflows : chacun y préfixe ses clés. */
const keyOf = (requestId: string): string => `${OBJECTIVE_COLLABORATION_WORKFLOW}:${requestId}`;

/**
 * Le workflow de la collaboration à un objectif (docs/adr/0017) : ce qu'elle devient une fois l'invitation acceptée.
 * Pour l'instant, le propriétaire y met fin en retirant le collaborateur, ou change son droit.
 *
 * Une instance par demande. Le geste prend la demande et rend son id, sans en attendre la fin : l'issue arrive par un
 * événement (`ObjectiveCollaborationEvent`). Que la personne ait le droit de faire ce geste se vérifie avant, à
 * l'entrée de l'API ; que l'autre soit bien collaborateur est une étape de la machine.
 */
export class ObjectiveCollaborationWorkflow extends ApplicationWorkflow<
  CollaborationMachine,
  ObjectiveCollaborationWorkflowDependencies
> {
  protected buildRuntime(): WorkflowRuntime<CollaborationMachine> {
    const { collaborationService, workflowStates, runtimeOptions } = this.deps;

    return new WorkflowRuntime(
      {
        name: OBJECTIVE_COLLABORATION_WORKFLOW,
        machine: getMachine({ collaborationService }),
        onAnnouncement: (announcement) => this.publishOutcome(announcement),
      },
      workflowStates,
      runtimeOptions,
    );
  }

  /** Prendre la demande de retirer un collaborateur, qui perdra tout droit sur l'objectif. */
  remove(input: Omit<RemovalRequest, 'requestId'>): Promise<Result<{ requestId: string }>> {
    return runWithResult(
      async () => {
        const requestId = this.deps.idGenerator.generateId();
        const instance = await this.runtime.obtain(keyOf(requestId), { create: true });

        instance?.actor.send({ type: 'removal.request', request: { ...input, requestId } });
        return { requestId };
      },
      [],
      'Failed to take the removal request',
    );
  }

  /** Prendre la demande de changer le droit d'un collaborateur : la lecture ou l'écriture, à la place du sien. */
  changeRight(input: Omit<RightChangeRequest, 'requestId'>): Promise<Result<{ requestId: string }>> {
    return runWithResult(
      async () => {
        const requestId = this.deps.idGenerator.generateId();
        const instance = await this.runtime.obtain(keyOf(requestId), { create: true });

        instance?.actor.send({ type: 'rightChange.request', request: { ...input, requestId } });
        return { requestId };
      },
      [],
      'Failed to take the right change request',
    );
  }

  private publishOutcome({ fact, snapshot }: WorkflowAnnouncement<CollaborationMachine>): Promise<void> {
    return this.deps.eventPublisher.publish(this.toEvent(fact, snapshot.context));
  }

  private toEvent(
    fact: CollaborationAnnouncement,
    { requestId, userId, objectiveId, collaboratorId, right }: CollaborationContext,
  ): ObjectiveCollaborationEvent {
    const id = this.deps.idGenerator.generateId();
    const request = { requestId, userId, objectiveId, collaboratorId };

    switch (fact.type) {
      case 'remove.succeeded':
        return { id, type: OBJECTIVE_COLLABORATION_EVENTS.removeSucceeded, payload: request };
      case 'remove.failed':
        return {
          id,
          type: OBJECTIVE_COLLABORATION_EVENTS.removeFailed,
          payload: { ...request, code: fact.code, message: fact.message },
        };
      case 'changeRight.succeeded':
        return {
          id,
          type: OBJECTIVE_COLLABORATION_EVENTS.changeRightSucceeded,
          payload: { ...request, right },
        };
      case 'changeRight.failed':
        return {
          id,
          type: OBJECTIVE_COLLABORATION_EVENTS.changeRightFailed,
          payload: { ...request, right, code: fact.code, message: fact.message },
        };
    }
  }
}
