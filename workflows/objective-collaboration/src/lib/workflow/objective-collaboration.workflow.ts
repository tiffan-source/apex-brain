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
  CollaborationRequest,
  getMachine,
  MachineDependencies,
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

/** La personne qui quitte, et l'objectif qu'elle quitte. */
export type LeaveInput = { userId: string; objectiveId: string };

/** Le stockage des états est commun à tous les workflows : chacun y préfixe ses clés. */
const keyOf = (requestId: string): string => `${OBJECTIVE_COLLABORATION_WORKFLOW}:${requestId}`;

/**
 * Le workflow de la collaboration à un objectif (docs/adr/0017) : ce qu'elle devient une fois l'invitation acceptée.
 * Deux gestes y mettent fin : le propriétaire retire le collaborateur, ou le collaborateur quitte.
 * Un troisième change son droit.
 *
 * Une instance par demande. Le geste prend la demande et rend son id, sans en attendre la fin : l'issue arrive par un
 * événement (`ObjectiveCollaborationEvent`). Que la personne ait le droit de faire le geste se vérifie avant, à
 * l'entrée de l'API ; qu'il y ait bien une collaboration à finir, ou à changer, est une étape de la machine.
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
  remove(input: Omit<CollaborationRequest, 'requestId'>): Promise<Result<{ requestId: string }>> {
    return this.take({ type: 'remove', request: input });
  }

  /** Prendre la demande de quitter un objectif : la personne met fin à sa propre collaboration, et à aucune autre. */
  leave({ userId, objectiveId }: LeaveInput): Promise<Result<{ requestId: string }>> {
    return this.take({ type: 'leave', request: { userId, objectiveId, collaboratorId: userId } });
  }

  /** Prendre la demande de changer le droit d'un collaborateur : la lecture ou l'écriture, à la place du sien. */
  changeRight(input: Omit<RightChangeRequest, 'requestId'>): Promise<Result<{ requestId: string }>> {
    return this.take({ type: 'changeRight', request: input });
  }

  private take(
    gesture:
      | { type: 'remove' | 'leave'; request: Omit<CollaborationRequest, 'requestId'> }
      | { type: 'changeRight'; request: Omit<RightChangeRequest, 'requestId'> },
  ): Promise<Result<{ requestId: string }>> {
    return runWithResult(
      async () => {
        const requestId = this.deps.idGenerator.generateId();
        const instance = await this.runtime.obtain(keyOf(requestId), { create: true });

        instance?.actor.send(
          gesture.type === 'changeRight'
            ? { type: gesture.type, request: { ...gesture.request, requestId } }
            : { type: gesture.type, request: { ...gesture.request, requestId } },
        );
        return { requestId };
      },
      [],
      `Failed to take the ${gesture.type} request`,
    );
  }

  private publishOutcome({ fact, snapshot }: WorkflowAnnouncement<CollaborationMachine>): Promise<void> {
    return this.deps.eventPublisher.publish(this.toEvent(fact, snapshot.context));
  }

  private toEvent(
    fact: CollaborationAnnouncement,
    { gesture, requestId, userId, objectiveId, collaboratorId, right }: CollaborationContext,
  ): ObjectiveCollaborationEvent {
    const id = this.deps.idGenerator.generateId();
    const {
      removeSucceeded,
      removeFailed,
      leaveSucceeded,
      leaveFailed,
      changeRightSucceeded,
      changeRightFailed,
    } = OBJECTIVE_COLLABORATION_EVENTS;

    if (gesture === 'leave') {
      const request = { requestId, userId, objectiveId };
      return fact.type === 'succeeded'
        ? { id, type: leaveSucceeded, payload: request }
        : { id, type: leaveFailed, payload: { ...request, code: fact.code, message: fact.message } };
    }

    if (gesture === 'changeRight') {
      const request = { requestId, userId, objectiveId, collaboratorId, right };
      return fact.type === 'succeeded'
        ? { id, type: changeRightSucceeded, payload: request }
        : { id, type: changeRightFailed, payload: { ...request, code: fact.code, message: fact.message } };
    }

    const request = { requestId, userId, objectiveId, collaboratorId };
    return fact.type === 'succeeded'
      ? { id, type: removeSucceeded, payload: request }
      : { id, type: removeFailed, payload: { ...request, code: fact.code, message: fact.message } };
  }
}
